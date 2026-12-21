// Every stage-1 tool against the real API in-process (docs/MCP_PLAN.md §9): reads (masking, settings, lists), create / clone / edit / move / duplicate / delete of templates with dry_run (no byte changes), rev conflicts and stale, confirm, validation (blocking vs warnings), the authorizer refusing when enforcement is on, and a refused user.
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class TemplateToolTests
    {
        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        /// <summary>A two-stage template: plan (owner text, approval by qa+dev all) and build (table, heading, a select depending on the text).</summary>
        public static JsObject SampleRequest()
        {
            JsObject branch = Js.Obj(("key", "branch"), ("type", "text"), ("label", "ענף"), ("requirement", "block"), ("performers", Js.StringArray(new[] { "dev" })), ("config", Js.Obj(("pattern", "^release/[0-9]+$"))));
            JsObject ok = Js.Obj(("key", "ok"), ("type", "approval"), ("label", "אישור"), ("approvalMode", "all"), ("performers", Js.StringArray(new[] { "qa", "dev" })), ("dependsOn", Arr(Js.Obj(("field", "branch"), ("mode", "block")))));
            JsObject head = Js.Obj(("key", "head"), ("type", "heading"), ("config", Js.Obj(("text", "שלב הבנייה"))));
            JsObject envConfig = Js.Obj(("options", Arr(Js.Obj(("label", "בדיקות")), Js.Obj(("label", "ייצור")))), ("doneOptions", Js.StringArray(new[] { "ייצור" })));
            JsObject env = Js.Obj(("key", "env"), ("type", "select"), ("label", "סביבה"), ("performers", "all"), ("config", envConfig), ("dependsOn", Arr(Js.Obj(("field", "branch"), ("mode", "warn")))));
            JsObject steps = Js.Obj(("key", "steps"), ("type", "list_table"), ("label", "צעדים"), ("performers", Js.StringArray(new[] { "qa" })), ("config", Js.Obj(("minRows", 1), ("columns", Arr(Js.Obj(("label", "צעד"), ("kind", "text")))))));
            JsObject plan = Js.Obj(("key", "plan"), ("title", "תכנון"), ("fields", Arr(branch, ok)));
            JsObject build = Js.Obj(("key", "build"), ("title", "בנייה"), ("dependsOn", Arr(Js.Obj(("stage", "plan"), ("mode", "warn")))), ("fields", Arr(head, env, steps)));
            JsObject risk = Js.Obj(("blocked", true), ("soonRules", Arr(Js.Obj(("stage", "last"), ("days", 5)), Js.Obj(("stage", "plan"), ("days", 3)))));
            return Js.Obj(("name", "שחרור רגיל"), ("description", "תבנית לדוגמה"), ("rules", Js.Obj(("releaseGate", "enforce"))), ("riskRule", risk), ("stages", Arr(plan, build)));
        }

        private static async Task<(string Id, JsObject Keys)> CreateSampleAsync(McpHost h)
        {
            JsObject r = await h.OkAsync("create_template", SampleRequest(), "created");
            return (Js.AsString(r.Get("templateId"))!, (JsObject)r.Get("keys")!);
        }

        private static async Task<JsObject> TemplateAsync(McpHost h, string id) => (JsObject)(await h.OkAsync("get_template", Js.Obj(("templateId", id)))).Get("template")!;

        [Fact]
        public async Task ReadsShowTheUserSettingsAndMaskedUsers()
        {
            await using McpHost h = await McpHost.StartAsync();
            JsObject me = await h.OkAsync("whoami");
            Assert.Equal("usr_dana0001", Js.AsString(At(me, "user", "id")));
            Assert.Equal("off", Js.AsString(me.Get("enforcement")));
            Assert.Equal("missing", Js.AsString(me.Get("permissionsFile")));
            Assert.Equal("prd_aaaa0001", Js.AsString(At(me, "ownedSystems", "0", "id")));
            JsObject settings = await h.OkAsync("get_settings");
            Assert.Equal(3, ((JsArray)settings.Get("positions")!).Count);
            Assert.Equal("usr_dana0001", Js.AsString(At(settings, "systems", "0", "owners", "0")));
            JsObject users = await h.OkAsync("list_users");
            Assert.Equal(2, ((JsArray)users.Get("users")!).Count);
            Assert.Equal("******782", Js.AsString(At(users, "users", "0", "nationalId")));
            Assert.DoesNotContain("123456782", JsonWriter.Stringify(users));
            Assert.Equal(3, ((JsArray)(await h.OkAsync("list_users", Js.Obj(("includeHidden", true)))).Get("users")!).Count);
            Assert.Empty(((JsArray)(await h.OkAsync("list_templates")).Get("templates")!).Items);
        }

        [Fact]
        public async Task CreateTemplateBuildsAValidFileFromKeys()
        {
            await using McpHost h = await McpHost.StartAsync();
            (string id, JsObject keys) = await CreateSampleAsync(h);
            Assert.True(h.Exists("templates/" + id + ".json"));
            JsObject doc = h.ReadFile("templates/" + id + ".json");
            Assert.Equal(3, Js.ToNumber(doc.Get("schemaVersion")));
            string branch = Js.AsString(At(keys, "fields", "branch"))!;
            string plan = Js.AsString(At(keys, "stages", "plan"))!;
            JsObject t = await TemplateAsync(h, id);
            Assert.Equal("enforce", Js.AsString(At(t, "rules", "value", "releaseGate")));
            Assert.Equal(plan, Js.AsString(At(t, "riskRule", "value", "soonRules", "1", "stage")));
            Assert.Equal(branch, Js.AsString(At(t, "stages", "0", "fields", "1", "dependsOn", "0", "itemId")));
            Assert.Equal("all", Js.AsString(At(t, "stages", "0", "fields", "1", "approvalMode")));
            Assert.Equal(plan, Js.AsString(At(t, "stages", "1", "dependsOn", "0", "stageId")));
            JsValue env = At(t, "stages", "1", "fields", "1")!;
            Assert.StartsWith("opt_", Js.AsString(At(env, "config", "options", "1", "id")));
            Assert.Equal(Js.AsString(At(env, "config", "options", "1", "id")), Js.AsString(At(env, "config", "doneOptions", "0")));
            Assert.StartsWith("col_", Js.AsString(At(t, "stages", "1", "fields", "2", "config", "columns", "0", "id")));
            Assert.False(Js.HasOwn(At(t, "stages", "1", "fields", "0"), "performers")); // heading
            Assert.Empty(((JsArray)(await h.OkAsync("get_template", Js.Obj(("templateId", id)))).Get("warnings")!).Items);
            JsObject list = await h.OkAsync("list_templates");
            Assert.Equal(2, Js.ToNumber(At(list, "templates", "0", "stages")));
            Assert.Equal(5, Js.ToNumber(At(list, "templates", "0", "fields")));
        }

        [Fact]
        public async Task CreateDryRunWritesNothingAndInvalidBlocks()
        {
            await using McpHost h = await McpHost.StartAsync();
            JsObject req = SampleRequest();
            req.Set("dry_run", true);
            JsObject dry = await h.OkAsync("create_template", req, "dry-run");
            Assert.Equal("שחרור רגיל", Js.AsString(At(dry, "template", "def", "name")));
            Assert.Empty(Directory.GetFiles(Path.Combine(h.Data, "templates")));

            JsObject bad = SampleRequest();
            JsObject field = (JsObject)At(bad, "stages", "0", "fields", "0")!;
            field.Set("performers", Js.StringArray(new[] { "ops" })); // hidden position
            JsObject second = (JsObject)At(bad, "stages", "1", "fields", "1")!;
            second.Remove("performers");
            await h.FailAsync("create_template", bad, "invalid"); // missing performers is refused before validation
            second.Set("performers", "all");
            JsObject r = await h.FailAsync("create_template", bad, "invalid");
            Assert.Equal("hidden-position", Js.AsString(At(r, "problems", "0", "code")));
            JsObject gonogo = SampleRequest();
            ((JsArray)At(gonogo, "stages", "0", "fields")!).Add(Js.Obj(("key", "go"), ("type", "gonogo"), ("label", "go"), ("performers", "all")));
            r = await h.FailAsync("create_template", gonogo, "invalid");
            Assert.Equal("performers", Js.AsString(At(r, "problems", "0", "code")));
            JsObject badKey = SampleRequest();
            ((JsObject)At(badKey, "stages", "0", "fields", "1")!).Set("dependsOn", Arr(Js.Obj(("field", "nope"), ("mode", "block"))));
            r = await h.FailAsync("create_template", badKey, "invalid");
            Assert.Contains("unknown field key: nope", Js.AsString(r.Get("message")));
            Assert.Empty(Directory.GetFiles(Path.Combine(h.Data, "templates")));
        }

        [Fact]
        public async Task EditsCheckRevsAndSave()
        {
            await using McpHost h = await McpHost.StartAsync();
            (string id, JsObject keys) = await CreateSampleAsync(h);
            JsObject t = await TemplateAsync(h, id);
            int defRev = (int)Js.ToNumber(At(t, "def", "rev"));

            JsObject r = await h.OkAsync("update_template", Js.Obj(("templateId", id), ("rev", defRev), ("name", "שחרור מהיר"), ("note", "שם קצר")), "saved");
            Assert.Equal(2, Js.ToNumber(r.Get("templateRev")));
            r = await h.FailAsync("update_template", Js.Obj(("templateId", id), ("rev", defRev), ("name", "אחר")), "conflict");
            Assert.Equal("שחרור מהיר", Js.AsString(At(r, "conflicts", "0", "current", "name")));
            await h.OkAsync("update_template", Js.Obj(("templateId", id), ("rev", defRev + 1), ("name", "שחרור מהיר")), "unchanged");

            string stageId = Js.AsString((await h.OkAsync("add_stage", Js.Obj(("templateId", id), ("title", "סגירה")), "saved")).Get("stageId"))!;
            string fieldId = Js.AsString((await h.OkAsync("add_field", Js.Obj(("templateId", id), ("stageId", stageId), ("type", "checklist"), ("label", "בדיקות"),
                ("performers", Js.StringArray(new[] { "qa" })), ("config", Js.Obj(("entries", Arr(Js.Obj(("label", "גיבוי")), Js.Obj(("label", "ניטור"))))))), "saved")).Get("fieldId"))!;
            t = await TemplateAsync(h, id);
            JsValue added = At(t, "stages", "2", "fields", "0")!;
            Assert.Equal(fieldId, Js.AsString(Js.Get(added, "id")));
            Assert.StartsWith("ent_", Js.AsString(At(added, "config", "entries", "0", "id")));

            await h.FailAsync("update_field", Js.Obj(("templateId", id), ("fieldId", fieldId), ("defRev", 1), ("performers", "all")), "invalid"); // accessRev missing
            await h.OkAsync("update_field", Js.Obj(("templateId", id), ("fieldId", fieldId), ("defRev", 1), ("accessRev", 1), ("performers", "all"), ("label", "בדיקות סגירה")), "saved");
            t = await TemplateAsync(h, id);
            Assert.Equal("all", Js.AsString(At(t, "stages", "2", "fields", "0", "performers")));
            Assert.Equal(2, Js.ToNumber(At(t, "stages", "2", "fields", "0", "defRev")));

            string okId = Js.AsString(At(keys, "fields", "ok"))!;
            r = await h.FailAsync("update_field", Js.Obj(("templateId", id), ("fieldId", okId), ("defRev", 1), ("accessRev", 1), ("performers", "all")), "invalid");
            Assert.Equal("item:" + okId + ".access", Js.AsString(At(r, "problems", "0", "at")));

            int templateRev = (int)Js.ToNumber(t.Get("templateRev"));
            await h.FailAsync("move_stage", Js.Obj(("templateId", id), ("templateRev", templateRev - 1), ("stageId", stageId), ("toIndex", 0)), "stale");
            await h.OkAsync("move_stage", Js.Obj(("templateId", id), ("templateRev", templateRev), ("stageId", stageId), ("toIndex", 0)), "saved");
            t = await TemplateAsync(h, id);
            Assert.Equal(stageId, Js.AsString(At(t, "stages", "0", "id")));

            string envId = Js.AsString(At(keys, "fields", "env"))!;
            string planId = Js.AsString(At(keys, "stages", "plan"))!;
            await h.OkAsync("move_field", Js.Obj(("templateId", id), ("templateRev", Js.ToNumber(t.Get("templateRev"))), ("fieldId", envId), ("toStageId", planId), ("toIndex", 0)), "saved");
            t = await TemplateAsync(h, id);
            Assert.Equal(envId, Js.AsString(At(t, "stages", "1", "fields", "0", "id")));

            string copy = Js.AsString((await h.OkAsync("duplicate_field", Js.Obj(("templateId", id), ("fieldId", okId)), "saved")).Get("fieldId"))!;
            string stageCopy = Js.AsString((await h.OkAsync("duplicate_stage", Js.Obj(("templateId", id), ("stageId", planId)), "saved")).Get("stageId"))!;
            t = await TemplateAsync(h, id);
            Assert.Contains(copy, JsonWriter.Stringify(t));
            Assert.Contains(stageCopy, JsonWriter.Stringify(t));

            JsValue planStage = ((JsArray)t.Get("stages")!).Items.Single(s => Js.IsString(Js.Get(s, "id"), planId));
            await h.OkAsync("set_stage_hidden", Js.Obj(("templateId", id), ("stageId", planId), ("rev", Js.ToNumber(Js.Get(planStage, "rev"))), ("hidden", true)), "saved");
            await h.OkAsync("set_template_rules", Js.Obj(("templateId", id), ("rev", 1), ("releaseGate", "off")), "saved");
            await h.FailAsync("set_template_rules", Js.Obj(("templateId", id), ("rev", 2), ("releaseGate", "never")), "invalid");
            await h.OkAsync("set_template_risk_rule", Js.Obj(("templateId", id), ("rev", 1), ("blocked", false), ("soonRules", new JsArray())), "saved");
            await h.FailAsync("set_template_risk_rule", Js.Obj(("templateId", id), ("blocked", false), ("soonRules", new JsArray())), "invalid");
            JsObject tdoc = h.ReadFile("templates/" + id + ".json");
            Assert.False(Js.Truthy(At(tdoc, "riskRule", "blocked")));
            Assert.Equal("off", Js.AsString(At(tdoc, "rules", "releaseGate")));
        }

        [Fact]
        public async Task DeletesNeedConfirmAndDropDependencies()
        {
            await using McpHost h = await McpHost.StartAsync();
            (string id, JsObject keys) = await CreateSampleAsync(h);
            string branch = Js.AsString(At(keys, "fields", "branch"))!;
            string path = "templates/" + id + ".json";
            JsObject args = Js.Obj(("templateId", id), ("templateRev", 1), ("fieldId", branch));
            JsObject r = await h.FailAsync("delete_template_field", args, "invalid");
            Assert.Contains("requires confirm: true", Js.AsString(r.Get("message")));

            string before = h.FileText(path);
            args.Set("dry_run", true);
            r = await h.OkAsync("delete_template_field", args, "dry-run");
            Assert.True(Js.Truthy(At(r, "dirty", "item:" + branch, "deleted")));
            Assert.Equal(before, h.FileText(path));

            args.Set("dry_run", false);
            args.Set("confirm", true);
            await h.OkAsync("delete_template_field", args, "saved");
            JsObject afterDelete = await TemplateAsync(h, id);
            Assert.DoesNotContain("\"id\":\"" + branch + "\"", JsonWriter.Stringify(afterDelete));
            Assert.DoesNotContain(branch, JsonWriter.Stringify(At(afterDelete, "stages"))); // the dependencies on it are gone too (history keeps the old content)

            string plan = Js.AsString(At(keys, "stages", "plan"))!;
            JsObject t = await TemplateAsync(h, id);
            await h.OkAsync("delete_template_stage", Js.Obj(("templateId", id), ("templateRev", Js.ToNumber(t.Get("templateRev"))), ("stageId", plan), ("confirm", true)), "saved");
            JsObject doc = h.ReadFile(path);
            Assert.Single(((JsArray)doc.Get("stages")!).Items);
            Assert.Empty(((JsArray)At(doc, "stages", "0", "def", "dependsOn")!).Items);
            // the risk rule no longer names the deleted stage (blocked stays, the 'last' rule stays) and the template reads clean
            Assert.DoesNotContain(plan, JsonWriter.Stringify(At(doc, "riskRule", "soonRules")));
            Assert.Equal("last", Js.AsString(At(doc, "riskRule", "soonRules", "0", "stage")));
            Assert.Equal(1, ((JsArray)At(doc, "riskRule", "soonRules")!).Count);
            Assert.Empty(((JsArray)(await h.OkAsync("get_template", Js.Obj(("templateId", id)))).Get("warnings")!).Items);
        }

        [Fact]
        public async Task CloneAndComponents()
        {
            await using McpHost h = await McpHost.StartAsync();
            (string id, _) = await CreateSampleAsync(h);
            JsObject cmp(string cid) => Js.Obj(("schemaVersion", 1), ("id", cid), ("rev", 1), ("def", ElementModel.NewElement(Js.Obj(("name", "רכיב " + cid), ("description", ""), ("hidden", false)), McpHost.Dana, McpHost.T0)), ("blocks", new JsObject()));
            h.WriteFile("components/cmp_form0001.json", cmp("cmp_form0001"));
            h.WriteFile("components/cmp_form0002.json", cmp("cmp_form0002"));
            h.WriteFile("components/cmp_plan0001.json", cmp("cmp_plan0001"));
            JsObject comps = await h.OkAsync("list_components");
            Assert.Equal(3, ((JsArray)comps.Get("components")!).Count);
            Assert.Equal("רכיב cmp_form0001", Js.AsString(At(await h.OkAsync("get_component", Js.Obj(("componentId", "cmp_form0001"))), "component", "def", "name")));

            await h.OkAsync("set_template_components", Js.Obj(("templateId", id), ("templateRev", 1), ("components", Js.StringArray(new[] { "cmp_plan0001", "cmp_form0001" }))), "saved");
            await h.OkAsync("set_template_components", Js.Obj(("templateId", id), ("templateRev", 2), ("components", Js.StringArray(new[] { "cmp_form0001" }))), "saved");
            JsObject t = await TemplateAsync(h, id);
            Assert.Equal(new[] { "cmp_form0001" }, ((JsArray)t.Get("visibleComponents")!).Items.Select(x => Js.AsString(x)));

            JsObject clone = await h.OkAsync("clone_template", Js.Obj(("templateId", id), ("name", "עותק שלי")), "created");
            string cloneId = Js.AsString(clone.Get("templateId"))!;
            Assert.NotEqual(id, cloneId);
            JsObject ct = await TemplateAsync(h, cloneId);
            Assert.Equal("עותק שלי", Js.AsString(At(ct, "def", "name")));
            // the risk rule follows the copy's own stage ids, not the source's
            JsObject cloneDoc = h.ReadFile("templates/" + cloneId + ".json");
            string cloneStageId = Js.AsString(At(cloneDoc, "stages", "0", "id"))!;
            Assert.NotEqual(Js.AsString(At(await TemplateAsync(h, id), "stages", "0", "id")), cloneStageId);
            Assert.Equal(cloneStageId, Js.AsString(At(cloneDoc, "riskRule", "soonRules", "1", "stage")));
            Assert.Equal("last", Js.AsString(At(cloneDoc, "riskRule", "soonRules", "0", "stage")));
            Assert.Empty(((JsArray)(await h.OkAsync("get_template", Js.Obj(("templateId", cloneId)))).Get("warnings")!).Items);
            Assert.Equal(new[] { "cmp_form0001" }, ((JsArray)ct.Get("visibleComponents")!).Items.Select(x => Js.AsString(x)));
        }

        [Fact]
        public async Task TheAuthorizerDecidesWhenEnforcementIsOn()
        {
            await using McpHost h = await McpHost.StartAsync();
            (string id, _) = await CreateSampleAsync(h);
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray())), McpHost.Dana, McpHost.T0)), ("positionRoles", new JsObject()), ("memberships", new JsObject())));
            Assert.Equal("on", Js.AsString((await h.OkAsync("whoami")).Get("enforcement")));
            JsObject req = SampleRequest();
            req.Set("dry_run", true);
            JsObject r = await h.FailAsync("create_template", req, "forbidden");
            Assert.Contains("template.create", Js.AsString(r.Get("message")));
            string before = h.FileText("templates/" + id + ".json");
            await h.FailAsync("update_template", Js.Obj(("templateId", id), ("rev", 1), ("name", "x")), "forbidden");
            Assert.Equal(before, h.FileText("templates/" + id + ".json"));
        }

        [Fact]
        public async Task ARefusedUserGetsNothing()
        {
            await using McpHost h = await McpHost.StartAsync(McpHost.Pending);
            JsObject r = await h.FailAsync("list_templates", null, "not-active");
            Assert.Equal("pending", Js.AsString(r.Get("userStatus")));
            await h.FailAsync("create_template", SampleRequest(), "not-active");
            Assert.Empty(Directory.GetFiles(Path.Combine(h.Data, "templates")));
            h.ActAs("usr_none0001");
            Assert.Equal("unknown", Js.AsString((await h.FailAsync("whoami", null, "not-active")).Get("userStatus")));
        }

        [Fact]
        public async Task BadArgumentsAreInvalid()
        {
            await using McpHost h = await McpHost.StartAsync();
            await h.FailAsync("get_template", Js.Obj(("templateId", "nope")), "invalid");
            await h.FailAsync("get_template", Js.Obj(("templateId", "tpl_none0001")), "not-found");
            (string id, _) = await CreateSampleAsync(h);
            await h.FailAsync("add_field", Js.Obj(("templateId", id), ("stageId", "stg_none0001"), ("type", "text"), ("label", "x"), ("performers", "all")), "invalid");
            await h.FailAsync("add_field", Js.Obj(("templateId", id), ("stageId", "stg_none0001"), ("type", "bogus"), ("label", "x")), "invalid");
            await h.FailAsync("update_template", Js.Obj(("templateId", id), ("rev", "1")), "invalid");
        }
    }
}
