// Shared setup of the stage-3 tests: a world with users (Dana qa and system owner, Eli dev, Noa qa+dev, a pending one), a template holding every kind of field the filling tools write (one field per single-value type, checklist, ordinary and all-positions approval, go/no-go, the list types, marks, dependencies), a version made from it with Dana on qa and Eli on dev, and small helpers to read a field and its revs through get_field.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Api;

namespace VersionTracker.Mcp.Tests
{
    /// <summary>The stage-3 fixture.</summary>
    public sealed class Stage3World
    {
        public const string Dana = "usr_dana0001";
        public const string Eli = "usr_eli00001";
        public const string Noa = "usr_noa00001";
        public const string Pend = "usr_pend0001";
        public const string Product = "prd_aaaa0001";

        public McpHost H { get; private init; } = null!;

        public string File { get; private set; } = "";

        public string TemplateId { get; private set; } = "";

        /// <summary>field key -> field id (from create_template).</summary>
        public JsObject Fields { get; private set; } = new JsObject();

        public string Id(string key) => Js.AsString(Fields.Get(key))!;

        private static JsObject El(JsObject content) => ElementModel.NewElement(content, McpHost.Dana, McpHost.T0);

        private static JsObject User(string name, string[] positions, string? status = null)
        {
            JsObject c = Js.Obj(("name", name), ("nationalId", "123456782"), ("roles", Js.StringArray(positions)), ("hidden", false));
            if (status is not null) c.Set("status", status);
            return El(c);
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static JsObject F(string key, string type, string label, JsValue performers, JsObject? config = null, bool allowNA = false, JsArray? dependsOn = null, string? requirement = null, string? approvalMode = null)
        {
            JsObject f = Js.Obj(("key", key), ("type", type), ("label", label), ("performers", performers), ("allowNA", allowNA));
            if (config is not null) f.Set("config", config);
            if (dependsOn is not null) f.Set("dependsOn", dependsOn);
            if (requirement is not null) f.Set("requirement", requirement);
            if (approvalMode is not null) f.Set("approvalMode", approvalMode);
            return f;
        }

        private static JsObject Opt(string label, bool hidden = false) => hidden ? Js.Obj(("label", label), ("hidden", true)) : Js.Obj(("label", label));

        /// <summary>The template request: every field belongs to dev (the position of the filler Eli) except the qa-only approval and the decisions of both positions.</summary>
        public static JsObject Request()
        {
            JsValue dev = Js.StringArray(new[] { "dev" });
            JsValue qa = Js.StringArray(new[] { "qa" });
            JsValue both = Js.StringArray(new[] { "qa", "dev" });
            JsObject[] fields =
            {
                F("task", "task", "קוד", dev, requirement: "block"),
                F("status", "status", "מצב", dev),
                F("text", "text", "ענף", dev, Js.Obj(("pattern", "^[A-Z]+$"))),
                F("textarea", "textarea", "תיאור", dev),
                F("number", "number", "כמות", dev, Js.Obj(("min", 1), ("max", 10), ("unit", "יח'"))),
                F("date", "date", "תאריך", dev),
                F("datetime", "datetime", "מועד", dev),
                F("select", "select", "סביבה", dev, Js.Obj(("options", Arr(Opt("בדיקות"), Opt("ייצור"), Opt("ישן", true))), ("doneOptions", Js.StringArray(new[] { "ייצור" })))),
                F("multiselect", "multiselect", "אזורים", dev, Js.Obj(("options", Arr(Opt("צפון"), Opt("מרכז"), Opt("דרום"))), ("min", 2))),
                F("person", "person", "אחראי", dev, Js.Obj(("role", "qa"))),
                F("link", "link", "קישור", dev),
                F("results", "testResults", "תוצאות", dev, Js.Obj(("maxFailed", 1))),
                F("check", "checklist", "בדיקות", dev, Js.Obj(("entries", Arr(Js.Obj(("label", "כניסה")), Js.Obj(("label", "לוגים")), Js.Obj(("label", "ישן"), ("hidden", true)))))),
                F("approve", "approval", "אישור QA", qa, Js.Obj(("requireCommentOnReject", true))),
                F("approveAll", "approval", "אישור כולם", both, Js.Obj(("requireCommentOnReject", true)), approvalMode: "all"),
                F("gonogo", "gonogo", "החלטה", both),
                F("na", "text", "לא תמיד רלוונטי", dev, allowNA: true),
                F("tasks", "list_tasks", "משימות", dev),
                F("table", "list_table", "טבלה", dev, Js.Obj(("minRows", 1), ("columns", Arr(Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "כמות"), ("kind", "number")), Js.Obj(("label", "שלב"), ("kind", "select"), ("options", Arr(Opt("א"), Opt("ב", true)))))))),
                F("runbook", "list_runbook", "פריסה", dev),
                F("kv", "list_kv", "הגדרות", dev, Js.Obj(("minRows", 1), ("allowNoContent", true))),
                F("links", "list_links", "קישורים", dev),
                F("gate", "text", "נעול עד קוד", dev, dependsOn: Arr(Js.Obj(("field", "task"), ("mode", "block")))),
                F("warned", "text", "אזהרה", dev, dependsOn: Arr(Js.Obj(("field", "task"), ("mode", "warn"))))
            };
            JsObject head = Js.Obj(("key", "head"), ("type", "heading"), ("config", Js.Obj(("text", "כותרת"))));
            JsObject hiddenField = F("hiddenText", "text", "מוסתר", dev);
            JsObject main = Js.Obj(("key", "main"), ("title", "מילוי"), ("fields", new JsArray(new JsValue[] { head }.Concat(fields).Concat(new JsValue[] { hiddenField }))));
            return Js.Obj(("name", "תבנית מילוי"), ("stages", Arr(main)));
        }

        /// <summary>Starts the host, writes the users, creates the template and a version (team dev: Eli, qa: Dana), hides one field, and acts as Eli.</summary>
        public static async Task<Stage3World> CreateAsync(string actAs = Eli)
        {
            McpHost h = await McpHost.StartAsync();
            h.WriteFile("config/users.json", Js.Obj(("schemaVersion", 1), ("users", Js.Obj(
                (Dana, User("דנה כהן", new[] { "qa" })), (Eli, User("אלי", new[] { "dev" })), (Noa, User("נועה", new[] { "qa", "dev" })), (Pend, User("ממתין", new[] { "dev" }, "pending"))))));
            JsObject made = await h.OkAsync("create_template", Request(), "created");
            var w = new Stage3World { H = h, TemplateId = Js.AsString(made.Get("templateId"))!, Fields = (JsObject)((JsObject)made.Get("keys")!).Get("fields")! };
            JsObject created = await h.OkAsync("create_version", Js.Obj(("productId", Product), ("templateId", w.TemplateId), ("name", "גבייה"), ("versionNumber", "9.0"),
                ("team", Js.Obj(("dev", Js.StringArray(new[] { Eli })), ("qa", Js.StringArray(new[] { Dana }))))), "created");
            w.File = Js.AsString(created.Get("file"))!;
            // hide one field in the version (the page does not show hidden fields)
            JsObject doc = h.ReadFile("versions/" + w.File);
            foreach (JsValue item in ((JsArray)((JsObject)((JsArray)doc.Get("stages")!)[0]).Get("items")!).Items)
            {
                if (Js.IsString(Js.Get(item, "id"), w.Id("hiddenText"))) ((JsObject)((JsObject)item).Get("def")!).Set("hidden", true);
            }
            h.WriteFile("versions/" + w.File, doc);
            h.ActAs(actAs);
            return w;
        }

        public JsObject Doc() => H.ReadFile("versions/" + File);

        public string Text() => H.FileText("versions/" + File);

        /// <summary>Releases the version as the page does (a save of meta.status): the MCP server has no release tool.</summary>
        public async Task<string> ReleaseInPageAsync(string user, string note = "")
        {
            using var page = new ApiClient(H.BaseUrl, user);
            JsObject dirty = Js.Obj(("meta.status", Js.Obj(("baseRev", At(Doc(), "meta", "status", "rev")), ("newContent", Js.Obj(("value", "released"))), ("note", note))));
            return Str(Js.Get(await page.CallAsync("save", Js.Obj(("path", "versions/" + File), ("dirty", dirty))), "status"));
        }

        /// <summary>get_field's field object.</summary>
        public async Task<JsObject> FieldAsync(string key, bool history = false) =>
            (JsObject)(await H.OkAsync("get_field", Js.Obj(("file", File), ("fieldId", Id(key)), ("history", history)))).Get("field")!;

        /// <summary>The rev of the field's value element.</summary>
        public async Task<JsValue> ValueRevAsync(string key) => Js.Get(Js.Get(await FieldAsync(key), "value"), "rev")!;

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        /// <summary>A value write with the current rev.</summary>
        public async Task<JsObject> SetAsync(string key, JsObject value, string status = "saved", JsObject? extra = null)
        {
            JsObject args = Js.Obj(("file", File), ("fieldId", Id(key)), ("rev", await ValueRevAsync(key)), ("value", value));
            if (extra is not null) foreach (string k in extra.Keys) args.Set(k, extra.Get(k));
            return status is "saved" or "dry-run" or "unchanged" ? await H.OkAsync("set_field_value", args, status) : await H.FailAsync("set_field_value", args, status);
        }

        /// <summary>The stored element of a field's value (from the file).</summary>
        public JsObject ValueEl(string key) => (JsObject)ItemOf(Doc(), Id(key)).Get("value")!;

        public static JsObject ItemOf(JsObject doc, string id)
        {
            foreach (JsValue stage in ((JsArray)doc.Get("stages")!).Items)
                foreach (JsValue item in ((JsArray)Js.Get(stage, "items")!).Items)
                    if (Js.IsString(Js.Get(item, "id"), id)) return (JsObject)item;
            throw new System.Exception("no item " + id);
        }

        /// <summary>The option id of a select-like field by its label.</summary>
        public async Task<string> OptionAsync(string key, string label)
        {
            JsObject f = await FieldAsync(key);
            return Js.AsString(Js.Get(JsProps.Items(At(f, "config", "options")).First(o => Js.IsString(Js.Get(o, "label"), label)), "id"))!;
        }

        public static string Str(JsValue? v) => Js.AsString(v) ?? "";
    }
}
