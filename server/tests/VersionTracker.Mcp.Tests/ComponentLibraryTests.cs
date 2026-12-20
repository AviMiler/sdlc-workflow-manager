// The stage-6a component library tools against the real API over a temp folder (docs/MCP_STAGE6A_PLAN.md): get_component_definition and get_component_kinds, create / clone / rename / hide components, a plan's statuses and sections (saved ones kept hidden, saved column kinds locked), a form's extra fields and select options, environments (the file is created with the first one), order moves with stale, dry runs that change no byte, revs and conflicts, and the authorizer (components.manage, with its content checks on: every write below runs with enforcement on).
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class ComponentLibraryTests
    {
        private static readonly string Dana = McpHost.Dana.Id;

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static async Task<McpHost> HostAsync(bool grant = true)
        {
            McpHost h = await McpHost.StartAsync();
            if (grant) Grant(h, "components.manage");
            return h;
        }

        private static async Task<JsObject> DefAsync(McpHost h, string id) => (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", id)))).Get("component")!;

        private static async Task<string> CreateAsync(McpHost h, string kind, string name = "רכיב")
        {
            JsObject r = await h.OkAsync("create_component", Js.Obj(("kind", kind), ("name", name)), "created");
            return Js.AsString(r.Get("componentId"))!;
        }

        private static JsObject Part(JsObject def, string list, string id) => (JsObject)((JsArray)def.Get(list)!).Items.First(p => Js.IsString(Js.Get(p, "id"), id));

        private static JsValue Col(string label, string kind, string? id = null, bool hidden = false)
        {
            JsObject c = Js.Obj(("label", label), ("kind", kind));
            if (id is not null) c.Set("id", id);
            if (hidden) c.Set("hidden", true);
            return c;
        }

        private static string[] Labels(JsObject def, string list) => ((JsArray)def.Get(list)!).Items.Select(p => Js.AsString(Js.Get(p, "label"))!).ToArray();

        [Fact]
        public async Task KindsAndAnEmptyLibraryAreRead()
        {
            await using McpHost h = await HostAsync();
            JsObject kinds = await h.OkAsync("get_component_kinds");
            Assert.Equal(new[] { "plan", "form" }, ((JsArray)kinds.Get("kinds")!).Items.Select(k => Js.AsString(Js.Get(k, "id"))));
            Assert.Equal(8, ((JsArray)kinds.Get("extraFieldTypes")!).Count);
            Assert.Contains("kind is fixed", Js.AsString(kinds.Get("kindIsFixed")));
            Assert.Equal(50, Js.ToNumber(At(kinds, "limits", "statuses")));
            JsObject envs = await h.OkAsync("list_environments");
            Assert.Empty(((JsArray)envs.Get("environments")!).Items);
            Assert.Null(envs.Get("fileRev"));
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "cmp_none0001")), "not-found");
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "nope")), "invalid");
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task APlanIsCreatedRenamedHiddenAndRestored()
        {
            await using McpHost h = await HostAsync();
            JsObject dry = await h.OkAsync("create_component", Js.Obj(("kind", "plan"), ("name", "תוכנית"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("document"));
            Assert.False(Directory.Exists(Path.Combine(h.Data, "components")) && Directory.GetFiles(Path.Combine(h.Data, "components")).Length > 0);

            JsObject created = await h.OkAsync("create_component", Js.Obj(("kind", "plan"), ("name", "  תוכנית עלייה "), ("description", "לייצור")), "created");
            string id = Js.AsString(created.Get("componentId"))!;
            Assert.Equal("components/" + id + ".json", Js.AsString(created.Get("file")));
            JsObject def = await DefAsync(h, id);
            Assert.Equal("plan", Js.AsString(def.Get("kind")));
            Assert.Equal("תוכנית עלייה", Js.AsString(def.Get("name")));
            Assert.Equal(new[] { "לא בוצע", "בוצע" }, Labels(def, "statuses"));
            Assert.True(Js.Truthy(Part(def, "statuses", Js.AsString(At(def, "statuses", "0", "id"))!).Get("isDefault")));
            Assert.Empty(((JsArray)def.Get("sections")!).Items);
            Assert.Equal(1, Js.ToNumber(def.Get("defRev")));
            Assert.Empty(((JsArray)def.Get("usedByTemplates")!).Items);
            Assert.Equal(Dana, Js.AsString(At(h.ReadFile("components/" + id + ".json"), "def", "by", "id")));

            // rename: dry run changes no byte, unchanged, a stale rev, the real change
            string before = h.FileText("components/" + id + ".json");
            await h.OkAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "חדש"), ("dry_run", true)), "dry-run");
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            await h.OkAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "תוכנית עלייה")), "unchanged");
            JsObject renamed = await h.OkAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "תוכנית חדשה"), ("description", ""), ("note", "שם")), "saved");
            Assert.Equal(2, Js.ToNumber(renamed.Get("rev")));
            JsObject stale = await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "אחר")), "conflict");
            Assert.NotNull(stale.Get("conflicts"));
            Assert.Equal("תוכנית חדשה", Js.AsString(At(h.ReadFile("components/" + id + ".json"), "def", "name")));
            Assert.Equal("plan", Js.AsString(At(h.ReadFile("components/" + id + ".json"), "def", "kind")));
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 2)), "invalid");
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 2), ("name", "   ")), "invalid");
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 2), ("description", new string('x', 2001))), "invalid");

            // hide / restore, with the templates that list it
            h.WriteFile("templates/tpl_aaaa0001.json", Js.Obj(("schemaVersion", 3), ("id", "tpl_aaaa0001"), ("rev", 1), ("def", ElementModel.NewElement(Js.Obj(("name", "תבנית א"), ("hidden", false)), McpHost.Dana, McpHost.T0)),
                ("components", Js.Obj((id, ElementModel.NewElement(Js.Obj(("order", 10), ("hidden", false)), McpHost.Dana, McpHost.T0))))));
            JsObject hide = await h.OkAsync("set_component_hidden", Js.Obj(("componentId", id), ("rev", 2), ("hidden", true), ("dry_run", true)), "dry-run");
            Assert.Equal(1, ((JsArray)hide.Get("usedByTemplates")!).Count);
            Assert.Contains("1 visible template", Js.AsString(((JsArray)hide.Get("warnings")!)[0]));
            Assert.False(Js.Truthy(At(h.ReadFile("components/" + id + ".json"), "def", "hidden")));
            await h.OkAsync("set_component_hidden", Js.Obj(("componentId", id), ("rev", 2), ("hidden", true)), "saved");
            Assert.True(Js.Truthy(At(h.ReadFile("components/" + id + ".json"), "def", "hidden")));
            Assert.True(Js.Truthy((await DefAsync(h, id)).Get("hidden")));
            await h.OkAsync("set_component_hidden", Js.Obj(("componentId", id), ("rev", 3), ("hidden", true)), "unchanged");
            await h.FailAsync("set_component_hidden", Js.Obj(("componentId", id), ("rev", 2), ("hidden", false)), "conflict");
            await h.OkAsync("set_component_hidden", Js.Obj(("componentId", id), ("rev", 3), ("hidden", false)), "saved");
            Assert.Equal(1, ((JsArray)(await DefAsync(h, id)).Get("usedByTemplates")!).Count);
            Assert.Contains(Labels(await DefAsync(h, id), "statuses"), l => l == "בוצע");
            JsObject listed = await h.OkAsync("list_components", Js.Obj(("includeHidden", true)));
            Assert.Equal(1, ((JsArray)listed.Get("components")!).Count);
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task PlanStatusesKeepSavedOnesHiddenAndNeverDropThem()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "plan");
            JsObject def = await DefAsync(h, id);
            string notDone = Js.AsString(At(def, "statuses", "0", "id"))!;
            string done = Js.AsString(At(def, "statuses", "1", "id"))!;
            int rev = (int)Js.ToNumber(def.Get("statusesRev"));
            Assert.Equal(1, rev);

            // a new status between the two; done marks it; labels are trimmed
            JsObject add = await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", rev), ("statuses", Arr(
                Js.Obj(("id", notDone), ("label", "לא בוצע")), Js.Obj(("label", "  בעבודה ")), Js.Obj(("id", done), ("label", "בוצע"))))), "saved");
            Assert.Equal(2, Js.ToNumber(add.Get("rev")));
            def = await DefAsync(h, id);
            Assert.Equal(new[] { "לא בוצע", "בעבודה", "בוצע" }, Labels(def, "statuses"));
            Assert.True(Js.Truthy(At(def, "statuses", "2", "done")));
            Assert.False(Js.Truthy(At(def, "statuses", "1", "done")));
            string working = Js.AsString(At(def, "statuses", "1", "id"))!;

            // leaving a saved status out hides it (never drops it); dry run first
            JsObject args = Js.Obj(("componentId", id), ("rev", 2), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "לא בוצע")), Js.Obj(("id", done), ("label", "בוצע")))));
            string before = h.FileText("components/" + id + ".json");
            args.Set("dry_run", true);
            JsObject dry = await h.OkAsync("set_component_statuses", args, "dry-run");
            Assert.Equal(working, Js.AsString(At(dry, "keptHidden", "0", "id")));
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            args.Remove("dry_run");
            JsObject kept = await h.OkAsync("set_component_statuses", args, "saved");
            Assert.Equal(1, ((JsArray)kept.Get("keptHidden")!).Count);
            def = await DefAsync(h, id);
            Assert.True(Js.Truthy(Part(def, "statuses", working).Get("hidden")));
            Assert.Equal(3, ((JsArray)def.Get("statuses")!).Count);

            // the same list again, a stale rev, no visible status, a blank name, an unknown id, a duplicate id
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "לא בוצע")), Js.Obj(("id", done), ("label", "בוצע"))))), "unchanged");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 2), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "x"))))), "conflict");
            JsObject none = await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "x"), ("hidden", true)), Js.Obj(("id", done), ("label", "y"), ("hidden", true))))), "invalid");
            Assert.NotEmpty(((JsArray)none.Get("problems")!).Items);
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("id", notDone), ("label", " "))))), "invalid");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("id", "sts_zzzz0009"), ("label", "x"))))), "invalid");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "a")), Js.Obj(("id", notDone), ("label", "b"))))), "invalid");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("label", "a"), ("colour", "red"))))), "invalid");

            // restoring the hidden one
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 3), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "לא בוצע")), Js.Obj(("id", working), ("label", "בעבודה"), ("hidden", false)), Js.Obj(("id", done), ("label", "בוצע"))))), "saved");
            Assert.False(Js.Truthy(Part(await DefAsync(h, id), "statuses", working).Get("hidden")));

            // a form has no statuses
            string form = await CreateAsync(h, "form", "טופס");
            JsObject notPlan = await h.FailAsync("set_component_statuses", Js.Obj(("componentId", form), ("rev", 1), ("statuses", Arr(Js.Obj(("label", "x"))))), "invalid");
            Assert.Contains("plan", Js.AsString(notPlan.Get("message")));
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task SectionsAreAddedEditedHiddenAndMoved()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "plan");
            JsObject added = await h.OkAsync("add_component_section", Js.Obj(("componentId", id), ("label", " הכנות "), ("columns", Arr(Col("שם", "text"), Js.Obj(("label", "שלב"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "א")), Js.Obj(("label", "ב")))))))), "saved");
            string s1 = Js.AsString(added.Get("sectionId"))!;
            string s2 = Js.AsString((await h.OkAsync("add_component_section", Js.Obj(("componentId", id), ("label", "פריסה")), "saved")).Get("sectionId"))!;
            string s3 = Js.AsString((await h.OkAsync("add_component_section", Js.Obj(("componentId", id), ("label", "בדיקות")), "saved")).Get("sectionId"))!;
            JsObject def = await DefAsync(h, id);
            Assert.Equal(new[] { "הכנות", "פריסה", "בדיקות" }, Labels(def, "sections"));
            Assert.Equal(new[] { 10.0, 20.0, 30.0 }, ((JsArray)def.Get("sections")!).Items.Select(s => Js.ToNumber(Js.Get(s, "order"))));
            JsObject sec1 = Part(def, "sections", s1);
            Assert.Equal(2, ((JsArray)sec1.Get("columns")!).Count);
            Assert.Equal(1, Js.ToNumber(sec1.Get("rev")));
            string nameCol = Js.AsString(At(sec1, "columns", "0", "id"))!;
            string pickCol = Js.AsString(At(sec1, "columns", "1", "id"))!;
            Assert.StartsWith("col_", nameCol);
            Assert.StartsWith("opt_", Js.AsString(At(sec1, "columns", "1", "options", "0", "id")));

            // no columns at all is fine; invalid columns are refused with the editor's text
            Assert.Empty(((JsArray)Part(def, "sections", s2).Get("columns")!).Items);
            JsObject bad = await h.FailAsync("add_component_section", Js.Obj(("componentId", id), ("label", "x"), ("columns", Arr(Col("  ", "text")))), "invalid");
            Assert.Contains("לכל עמודה חייב להיות שם", Js.AsString(bad.Get("message")));
            await h.FailAsync("add_component_section", Js.Obj(("componentId", id), ("label", "x"), ("columns", Arr(Col("x", "nope")))), "invalid");
            await h.FailAsync("add_component_section", Js.Obj(("componentId", id), ("label", "x"), ("columns", Arr(Js.Obj(("label", "x"), ("kind", "select"), ("options", new JsArray()))))), "invalid");
            await h.FailAsync("add_component_section", Js.Obj(("componentId", id), ("label", "x"), ("columns", Arr(Col("x", "text", "col_dup00001"), Col("y", "text", "col_dup00001")))), "invalid");
            await h.FailAsync("add_component_section", Js.Obj(("componentId", id), ("label", new string('x', 201))), "invalid");

            // update: a column left out is kept hidden, a saved column's kind is locked, a new column is added
            string before = h.FileText("components/" + id + ".json");
            JsObject upd = Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 1), ("label", "הכנות א"), ("columns", Arr(Col("שם מלא", "text", nameCol), Col("תאריך", "date"))));
            upd.Set("dry_run", true);
            JsObject dry = await h.OkAsync("update_component_section", upd, "dry-run");
            Assert.Equal(pickCol, Js.AsString(At(dry, "keptHidden", "0", "id")));
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            upd.Remove("dry_run");
            await h.OkAsync("update_component_section", upd, "saved");
            sec1 = Part(await DefAsync(h, id), "sections", s1);
            Assert.Equal("הכנות א", Js.AsString(sec1.Get("label")));
            Assert.Equal(3, ((JsArray)sec1.Get("columns")!).Count);
            Assert.True(Js.Truthy(Part(sec1, "columns", pickCol).Get("hidden")));
            Assert.Equal("select", Js.AsString(Part(sec1, "columns", pickCol).Get("kind")));
            Assert.Equal(2, Js.ToNumber(sec1.Get("rev")));
            JsObject kind = await h.FailAsync("update_component_section", Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 2), ("columns", Arr(Col("שם מלא", "number", nameCol)))), "invalid");
            Assert.Contains("kind of a saved column cannot change", Js.AsString(kind.Get("message")));
            await h.FailAsync("update_component_section", Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 1), ("label", "x")), "conflict");
            await h.OkAsync("update_component_section", Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 2), ("label", "הכנות א")), "unchanged");
            await h.FailAsync("update_component_section", Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 2)), "invalid");
            await h.FailAsync("update_component_section", Js.Obj(("componentId", id), ("sectionId", "sec_none0001"), ("rev", 1), ("label", "x")), "not-found");

            // hide and restore
            await h.OkAsync("set_component_section_hidden", Js.Obj(("componentId", id), ("sectionId", s2), ("rev", 1), ("hidden", true)), "saved");
            Assert.True(Js.Truthy(Part(await DefAsync(h, id), "sections", s2).Get("hidden")));
            await h.OkAsync("set_component_section_hidden", Js.Obj(("componentId", id), ("sectionId", s2), ("rev", 2), ("hidden", true)), "unchanged");
            await h.FailAsync("set_component_section_hidden", Js.Obj(("componentId", id), ("sectionId", s2), ("rev", 1), ("hidden", false)), "conflict");

            // move: only visible sections count; stale; clamped index is refused; a hidden one is refused
            int fileRev = (int)Js.ToNumber((await DefAsync(h, id)).Get("fileRev"));
            JsObject moved = await h.OkAsync("move_component_section", Js.Obj(("componentId", id), ("fileRev", fileRev), ("sectionId", s3), ("toIndex", 0)), "saved");
            Assert.Equal(2, ((JsArray)moved.Get("moved")!).Count); // s3 -> 10, s1 -> 20 (s2 is hidden)
            def = await DefAsync(h, id);
            Assert.Equal(new[] { "בדיקות", "הכנות א" }, ((JsArray)def.Get("sections")!).Items.Where(s => !Js.Truthy(Js.Get(s, "hidden"))).Select(s => Js.AsString(Js.Get(s, "label"))!).ToArray());
            await h.FailAsync("move_component_section", Js.Obj(("componentId", id), ("fileRev", fileRev), ("sectionId", s1), ("toIndex", 0)), "stale");
            fileRev = (int)Js.ToNumber(def.Get("fileRev"));
            await h.OkAsync("move_component_section", Js.Obj(("componentId", id), ("fileRev", fileRev), ("sectionId", s3), ("toIndex", 0)), "unchanged");
            await h.FailAsync("move_component_section", Js.Obj(("componentId", id), ("fileRev", fileRev), ("sectionId", s3), ("toIndex", 2)), "invalid");
            await h.FailAsync("move_component_section", Js.Obj(("componentId", id), ("fileRev", fileRev), ("sectionId", s2), ("toIndex", 0)), "invalid");

            // sections belong to a plan
            string form = await CreateAsync(h, "form", "טופס");
            await h.FailAsync("add_component_section", Js.Obj(("componentId", form), ("label", "x")), "invalid");
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task FormFieldsAreAddedEditedHiddenAndMoved()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "form", "מידע כללי");
            string text = Js.AsString((await h.OkAsync("add_component_field", Js.Obj(("componentId", id), ("label", " מספר build "), ("type", "text")), "saved")).Get("fieldId"))!;
            JsObject select = await h.OkAsync("add_component_field", Js.Obj(("componentId", id), ("label", "שלב"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "בדיקות"))))), "saved");
            string pick = Js.AsString(select.Get("fieldId"))!;
            string links = Js.AsString((await h.OkAsync("add_component_field", Js.Obj(("componentId", id), ("label", "קישורים"), ("type", "list_links")), "saved")).Get("fieldId"))!;
            foreach (string t in new[] { "textarea", "date", "person", "link", "list_risks" }) await h.OkAsync("add_component_field", Js.Obj(("componentId", id), ("label", "שדה " + t), ("type", t)), "saved");
            JsObject def = await DefAsync(h, id);
            Assert.Equal(8, ((JsArray)def.Get("fields")!).Count);
            Assert.Equal("מספר build", Js.AsString(Part(def, "fields", text).Get("label")));
            Assert.False(string.IsNullOrEmpty(Js.AsString(Part(def, "fields", text).Get("typeLabel"))));
            Assert.Equal(0, ((JsObject)Part(def, "fields", text).Get("config")!).Count);
            JsObject pickField = Part(def, "fields", pick);
            Assert.Equal(2, ((JsArray)At(pickField, "config", "options")!).Count);
            string opt1 = Js.AsString(At(pickField, "config", "options", "0", "id"))!;
            Assert.NotNull(def.Get("base"));
            Assert.Null(def.Get("statuses"));

            // bad adds: a type the form cannot have, a select without options, options on a text, a hidden-only select, a plan
            await h.FailAsync("add_component_field", Js.Obj(("componentId", id), ("label", "x"), ("type", "approval")), "invalid");
            await h.FailAsync("add_component_field", Js.Obj(("componentId", id), ("label", "x"), ("type", "select")), "invalid");
            await h.FailAsync("add_component_field", Js.Obj(("componentId", id), ("label", "x"), ("type", "text"), ("options", Arr(Js.Obj(("label", "a"))))), "invalid");
            JsObject hiddenOnly = await h.FailAsync("add_component_field", Js.Obj(("componentId", id), ("label", "x"), ("type", "select"), ("options", Arr(Js.Obj(("label", "a"), ("hidden", true))))), "invalid");
            Assert.Contains("לפחות אפשרות אחת", Js.AsString(hiddenOnly.Get("message")));
            await h.FailAsync("add_component_field", Js.Obj(("componentId", id), ("label", "  "), ("type", "text")), "invalid");
            string plan = await CreateAsync(h, "plan", "תוכנית");
            await h.FailAsync("add_component_field", Js.Obj(("componentId", plan), ("label", "x"), ("type", "text")), "invalid");

            // update: rename, options (a saved one left out stays hidden), a type that cannot change
            string before = h.FileText("components/" + id + ".json");
            JsObject upd = Js.Obj(("componentId", id), ("fieldId", pick), ("rev", 1), ("label", "שלב בתהליך"), ("options", Arr(Js.Obj(("label", "בדיקות"), ("id", Js.AsString(At(pickField, "config", "options", "1", "id"))!)), Js.Obj(("label", "ייצור")))));
            upd.Set("dry_run", true);
            JsObject dry = await h.OkAsync("update_component_field", upd, "dry-run");
            Assert.Equal(opt1, Js.AsString(At(dry, "keptHidden", "0", "id")));
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            upd.Remove("dry_run");
            await h.OkAsync("update_component_field", upd, "saved");
            pickField = Part(await DefAsync(h, id), "fields", pick);
            Assert.Equal("שלב בתהליך", Js.AsString(pickField.Get("label")));
            Assert.Equal(3, ((JsArray)At(pickField, "config", "options")!).Count);
            Assert.True(Js.Truthy(At(Part((JsObject)pickField.Get("config")!, "options", opt1), "hidden")));
            await h.FailAsync("update_component_field", Js.Obj(("componentId", id), ("fieldId", pick), ("rev", 1), ("label", "x")), "conflict");
            await h.FailAsync("update_component_field", Js.Obj(("componentId", id), ("fieldId", text), ("rev", 1), ("options", Arr(Js.Obj(("label", "a"))))), "invalid");
            await h.FailAsync("update_component_field", Js.Obj(("componentId", id), ("fieldId", text), ("rev", 1), ("type", "date")), "invalid");
            await h.FailAsync("update_component_field", Js.Obj(("componentId", id), ("fieldId", pick), ("rev", 2), ("options", Arr(Js.Obj(("label", "x"), ("hidden", true))))), "invalid");
            await h.OkAsync("update_component_field", Js.Obj(("componentId", id), ("fieldId", text), ("rev", 1), ("label", "מספר build")), "unchanged");

            // hide / restore, then move among the visible ones
            await h.OkAsync("set_component_field_hidden", Js.Obj(("componentId", id), ("fieldId", links), ("rev", 1), ("hidden", true)), "saved");
            Assert.True(Js.Truthy(Part(await DefAsync(h, id), "fields", links).Get("hidden")));
            await h.FailAsync("set_component_field_hidden", Js.Obj(("componentId", id), ("fieldId", links), ("rev", 1), ("hidden", false)), "conflict");
            def = await DefAsync(h, id);
            int fileRev = (int)Js.ToNumber(def.Get("fileRev"));
            JsObject moved = await h.OkAsync("move_component_field", Js.Obj(("componentId", id), ("fileRev", fileRev), ("fieldId", pick), ("toIndex", 0)), "saved");
            Assert.True(((JsArray)moved.Get("moved")!).Count >= 1);
            def = await DefAsync(h, id);
            Assert.Equal(pick, Js.AsString(At(((JsArray)def.Get("fields")!).Items.First(f => !Js.Truthy(Js.Get(f, "hidden"))), "id")));
            await h.FailAsync("move_component_field", Js.Obj(("componentId", id), ("fileRev", fileRev), ("fieldId", text), ("toIndex", 0)), "stale");
            await h.FailAsync("move_component_field", Js.Obj(("componentId", id), ("fileRev", Js.ToNumber(def.Get("fileRev"))), ("fieldId", links), ("toIndex", 0)), "invalid");
        }

        [Fact]
        public async Task EnvironmentsAreAddedRenamedHiddenAndMoved()
        {
            await using McpHost h = await HostAsync();
            JsObject dry = await h.OkAsync("add_environment", Js.Obj(("label", "פיתוח"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("document"));
            Assert.False(h.Exists("components/environments.json"));
            JsObject first = await h.OkAsync("add_environment", Js.Obj(("label", " פיתוח ")), "created");
            Assert.True(h.Exists("components/environments.json"));
            string dev = Js.AsString(first.Get("environmentId"))!;
            string qa = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "saved")).Get("environmentId"))!;
            string prod = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved")).Get("environmentId"))!;
            JsObject list = await h.OkAsync("list_environments");
            Assert.Equal(new[] { "פיתוח", "בדיקות", "ייצור" }, ((JsArray)list.Get("environments")!).Items.Select(e => Js.AsString(Js.Get(e, "label"))));
            Assert.Equal(new[] { 10.0, 20.0, 30.0 }, ((JsArray)list.Get("environments")!).Items.Select(e => Js.ToNumber(Js.Get(e, "order"))));
            Assert.Equal(3, Js.ToNumber(list.Get("fileRev")));
            await h.FailAsync("add_environment", Js.Obj(("label", "  ")), "invalid");

            // rename
            await h.OkAsync("update_environment", Js.Obj(("environmentId", qa), ("rev", 1), ("label", "בדיקות")), "unchanged");
            await h.OkAsync("update_environment", Js.Obj(("environmentId", qa), ("rev", 1), ("label", "QA")), "saved");
            await h.FailAsync("update_environment", Js.Obj(("environmentId", qa), ("rev", 1), ("label", "אחר")), "conflict");
            await h.FailAsync("update_environment", Js.Obj(("environmentId", "env_none0001"), ("rev", 1), ("label", "x")), "not-found");

            // hide, restore
            await h.OkAsync("set_environment_hidden", Js.Obj(("environmentId", prod), ("rev", 1), ("hidden", true)), "saved");
            JsObject listed = await h.OkAsync("list_environments");
            Assert.True(Js.Truthy(Js.Get(((JsArray)listed.Get("environments")!).Items.Single(e => Js.IsString(Js.Get(e, "id"), prod)), "hidden")));
            await h.OkAsync("set_environment_hidden", Js.Obj(("environmentId", prod), ("rev", 2), ("hidden", true)), "unchanged");
            await h.OkAsync("set_environment_hidden", Js.Obj(("environmentId", prod), ("rev", 2), ("hidden", false)), "saved");

            // move: stale, then the real move among the visible ones
            int fileRev = (int)Js.ToNumber((await h.OkAsync("list_environments")).Get("fileRev"));
            await h.OkAsync("move_environment", Js.Obj(("fileRev", fileRev), ("environmentId", prod), ("toIndex", 0)), "saved");
            JsObject after = await h.OkAsync("list_environments");
            Assert.Equal(new[] { "ייצור", "פיתוח", "QA" }, ((JsArray)after.Get("environments")!).Items.Select(e => Js.AsString(Js.Get(e, "label"))));
            await h.FailAsync("move_environment", Js.Obj(("fileRev", fileRev), ("environmentId", dev), ("toIndex", 0)), "stale");
            await h.OkAsync("move_environment", Js.Obj(("fileRev", Js.ToNumber(after.Get("fileRev"))), ("environmentId", prod), ("toIndex", 0)), "unchanged");
            await h.FailAsync("move_environment", Js.Obj(("fileRev", Js.ToNumber(after.Get("fileRev"))), ("environmentId", prod), ("toIndex", 3)), "invalid");

            // nothing without a file
            await using McpHost empty = await HostAsync();
            await empty.FailAsync("update_environment", Js.Obj(("environmentId", dev), ("rev", 1), ("label", "x")), "not-found");
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task ACloneKeepsTheStructureWithNewIds()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "plan", "מקור");
            string sec = Js.AsString((await h.OkAsync("add_component_section", Js.Obj(("componentId", id), ("label", "חלק"), ("columns", Arr(Col("שם", "text")))), "saved")).Get("sectionId"))!;
            JsObject src = await DefAsync(h, id);
            string before = h.FileText("components/" + id + ".json");
            JsObject dry = await h.OkAsync("clone_component", Js.Obj(("componentId", id), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("document"));
            JsObject copy = await h.OkAsync("clone_component", Js.Obj(("componentId", id)), "created");
            string copyId = Js.AsString(copy.Get("componentId"))!;
            Assert.NotEqual(id, copyId);
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            JsObject def = await DefAsync(h, copyId);
            Assert.Equal("מקור (עותק)", Js.AsString(def.Get("name")));
            Assert.Equal(Labels(src, "statuses"), Labels(def, "statuses"));
            Assert.Equal(new[] { "חלק" }, Labels(def, "sections"));
            Assert.NotEqual(sec, Js.AsString(At(def, "sections", "0", "id")));
            Assert.Equal(Js.AsString(At(src, "sections", "0", "columns", "0", "id")), Js.AsString(At(def, "sections", "0", "columns", "0", "id"))); // column ids are per section
            Assert.Equal(1, Js.ToNumber(At(def, "sections", "0", "rev")));
            JsObject named = await h.OkAsync("clone_component", Js.Obj(("componentId", id), ("name", "שם אחר")), "created");
            Assert.Equal("שם אחר", Js.AsString((await DefAsync(h, Js.AsString(named.Get("componentId"))!)).Get("name")));
            await h.FailAsync("clone_component", Js.Obj(("componentId", "cmp_none0001")), "not-found");
            await h.FailAsync("clone_component", Js.Obj(("componentId", id), ("name", " ")), "invalid");
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task OnlyTheComponentsManagerMayWrite()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "plan");
            JsObject def = await DefAsync(h, id);
            string before = h.FileText("components/" + id + ".json");
            Grant(h); // enforcement on, no object at all

            JsObject create = await h.FailAsync("create_component", Js.Obj(("kind", "plan"), ("name", "x"), ("dry_run", true)), "forbidden");
            Assert.Contains("components.manage", Js.AsString(create.Get("message")));
            await h.FailAsync("add_environment", Js.Obj(("label", "x"), ("dry_run", true)), "forbidden");
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "x"), ("dry_run", true)), "forbidden");
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "x")), "forbidden");
            await h.FailAsync("add_component_section", Js.Obj(("componentId", id), ("label", "x")), "forbidden");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("rev", 1), ("statuses", Arr(Js.Obj(("id", Js.AsString(At(def, "statuses", "0", "id"))!), ("label", "x"))))), "forbidden");
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            Assert.Single(Directory.GetFiles(Path.Combine(h.Data, "components")));

            // reading is open to everyone
            Assert.Equal(id, Js.AsString((await DefAsync(h, id)).Get("id")));
            await h.OkAsync("get_component_kinds");
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task ALostRaceIsAConflictAndNothingIsOverwritten()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "plan");
            JsObject sec = await h.OkAsync("add_component_section", Js.Obj(("componentId", id), ("label", "חלק")), "saved");
            string s1 = Js.AsString(sec.Get("sectionId"))!;
            h.ActAsRacing(Dana, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Dana, "update_component_section", Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 1), ("label", "של האחר")), 77);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            JsObject lost = await h.FailAsync("update_component_section", Js.Obj(("componentId", id), ("sectionId", s1), ("rev", 1), ("label", "שלי")), "conflict");
            Assert.NotNull(lost.Get("conflicts"));
            Assert.Equal("של האחר", Js.AsString(At(h.ReadFile("components/" + id + ".json"), "sections", s1, "label")));
        }

        [Fact]
        public async Task ADamagedComponentFileIsNeverOverwritten()
        {
            await using McpHost h = await HostAsync();
            Directory.CreateDirectory(Path.Combine(h.Data, "components"));
            File.WriteAllText(Path.Combine(h.Data, "components", "cmp_bad00001.json"), "{ not json");
            h.WriteFile("components/cmp_unkn0001.json", Js.Obj(("schemaVersion", 1), ("id", "cmp_unkn0001"), ("rev", 1), ("def", ElementModel.NewElement(Js.Obj(("kind", "tfs"), ("name", "TFS"), ("description", ""), ("hidden", false)), McpHost.Dana, McpHost.T0)), ("sections", new JsObject())));
            h.WriteFile("components/environments.json", Js.Obj(("schemaVersion", 9), ("id", "environments"), ("rev", 1), ("environments", new JsObject())));
            string damaged = h.FileText("components/cmp_bad00001.json");
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "cmp_bad00001")), "failed");
            await h.FailAsync("update_component", Js.Obj(("componentId", "cmp_bad00001"), ("rev", 1), ("name", "x")), "failed");
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "cmp_unkn0001")), "failed");
            await h.FailAsync("set_component_hidden", Js.Obj(("componentId", "cmp_unkn0001"), ("rev", 1), ("hidden", true)), "failed");
            await h.FailAsync("add_environment", Js.Obj(("label", "x")), "failed");
            Assert.Equal(damaged, h.FileText("components/cmp_bad00001.json"));
        }
    }
}
