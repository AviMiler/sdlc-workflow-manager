// The component library tools against the real API over a temp folder (docs/MCP_STAGE6A_PLAN.md, free-form builder round 2): get_component_definition and get_component_block_types, create / clone / rename / hide components, blocks (field groups and tables: add, settings, hide, move), the field, column and status lists of a block (saved ones kept hidden, a saved field type and column kind locked, select options), environments (the file is created with the first one), order moves with stale, dry runs that change no byte, revs and conflicts, and the authorizer (components.manage, with its content checks on: every write below runs with enforcement on).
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

        private static async Task<string> CreateAsync(McpHost h, string name = "רכיב")
        {
            JsObject r = await h.OkAsync("create_component", Js.Obj(("name", name)), "created");
            return Js.AsString(r.Get("componentId"))!;
        }

        private static async Task<string> AddBlockAsync(McpHost h, string id, string type, JsObject? more = null)
        {
            JsObject args = Js.Obj(("componentId", id), ("type", type));
            if (more is not null) foreach (string k in more.Keys) args.Set(k, more.Get(k)!);
            return Js.AsString((await h.OkAsync("add_component_block", args, "saved")).Get("blockId"))!;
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
        public async Task BlockTypesAndAnEmptyLibraryAreRead()
        {
            await using McpHost h = await HostAsync();
            JsObject types = await h.OkAsync("get_component_block_types");
            Assert.Equal(new[] { "fields", "table" }, ((JsArray)types.Get("blockTypes")!).Items.Select(k => Js.AsString(Js.Get(k, "id"))));
            Assert.Equal(8, ((JsArray)types.Get("fieldTypes")!).Count);
            Assert.Equal(7, ((JsArray)types.Get("columnKinds")!).Count);
            Assert.Equal(50, Js.ToNumber(At(types, "limits", "statusesPerTable")));
            JsObject envs = await h.OkAsync("list_environments");
            Assert.Empty(((JsArray)envs.Get("environments")!).Items);
            Assert.Null(envs.Get("fileRev"));
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "cmp_none0001")), "not-found");
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "nope")), "invalid");
        }

        [Fact]
        public async Task AComponentIsCreatedRenamedHiddenAndRestored()
        {
            await using McpHost h = await HostAsync();
            JsObject dry = await h.OkAsync("create_component", Js.Obj(("name", "רכיב"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("document"));
            Assert.False(Directory.Exists(Path.Combine(h.Data, "components")) && Directory.GetFiles(Path.Combine(h.Data, "components")).Length > 0);
            await h.FailAsync("create_component", Js.Obj(("name", "  ")), "invalid");

            JsObject created = await h.OkAsync("create_component", Js.Obj(("name", "  תוכנית עלייה "), ("description", "לייצור")), "created");
            string id = Js.AsString(created.Get("componentId"))!;
            Assert.Equal("components/" + id + ".json", Js.AsString(created.Get("file")));
            JsObject def = await DefAsync(h, id);
            Assert.Equal("תוכנית עלייה", Js.AsString(def.Get("name")));
            Assert.Empty(((JsArray)def.Get("blocks")!).Items);
            Assert.Equal(1, Js.ToNumber(def.Get("defRev")));
            Assert.Empty(((JsArray)def.Get("usedByTemplates")!).Items);
            JsObject file = h.ReadFile("components/" + id + ".json");
            Assert.Equal(Dana, Js.AsString(At(file, "def", "by", "id")));
            Assert.Null(At(file, "def", "kind"));
            Assert.Equal(0, ((JsObject)file.Get("blocks")!).Count);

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
            JsObject listed = await h.OkAsync("list_components", Js.Obj(("includeHidden", true)));
            Assert.Equal(1, ((JsArray)listed.Get("components")!).Count);
            Assert.Equal(0, Js.ToNumber(At(listed, "components", "0", "blocks")));
        }

        [Fact]
        public async Task BlocksAreAddedEditedHiddenAndMoved()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h);
            string b1 = await AddBlockAsync(h, id, "fields", Js.Obj(("title", " פרטים "), ("layout", 2), ("fields", Arr(Js.Obj(("label", "שם"), ("type", "text")), Js.Obj(("label", "הערות"), ("type", "textarea"))))));
            string b2 = await AddBlockAsync(h, id, "table", Js.Obj(("title", "שלבים"), ("numbered", true), ("columns", Arr(Col("פעולה", "text"), Col("בוצע", "bool"))), ("statuses", Arr(Js.Obj(("label", "לא בוצע")), Js.Obj(("label", "בוצע"))))));
            string b3 = await AddBlockAsync(h, id, "table");
            JsObject def = await DefAsync(h, id);
            Assert.Equal(new[] { b1, b2, b3 }, ((JsArray)def.Get("blocks")!).Items.Select(b => Js.AsString(Js.Get(b, "id"))!).ToArray());
            Assert.Equal(new[] { 10.0, 20.0, 30.0 }, ((JsArray)def.Get("blocks")!).Items.Select(b => Js.ToNumber(Js.Get(b, "order"))));
            JsObject first = Part(def, "blocks", b1);
            Assert.Equal("פרטים", Js.AsString(first.Get("title")));
            Assert.Equal(2, Js.ToNumber(first.Get("layout")));
            Assert.True(Js.Truthy(At(first, "fields", "1", "wide"))); // a long text takes the full row
            Assert.False(Js.Truthy(At(first, "fields", "0", "wide")));
            Assert.StartsWith("fld_", Js.AsString(At(first, "fields", "0", "id")));
            JsObject table = Part(def, "blocks", b2);
            Assert.True(Js.Truthy(table.Get("numbered")));
            Assert.Equal("bool", Js.AsString(At(table, "columns", "1", "kind")));
            Assert.True(Js.Truthy(At(table, "statuses", "0", "isDefault")));
            Assert.Equal(1, Js.ToNumber(table.Get("rev")));
            Assert.Equal(JsonWriter.Stringify(Js.Obj(("blocks", 3), ("fields", 2), ("tables", 2))), JsonWriter.Stringify(def.Get("counts")));

            // what a block of each type takes; the builder's problems are refused with its text
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "heading")), "invalid");
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "fields"), ("numbered", true)), "invalid");
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "table"), ("layout", 2)), "invalid");
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "fields"), ("layout", 4)), "invalid");
            JsObject bad = await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "table"), ("columns", Arr(Col("  ", "text")))), "invalid");
            Assert.Contains("לכל עמודה חייב להיות שם", Js.AsString(bad.Get("message")) + JsonWriter.Stringify(bad.Get("problems")));
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "table"), ("columns", Arr(Col("x", "url")))), "invalid");
            JsObject noOption = await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "fields"), ("fields", Arr(Js.Obj(("label", "x"), ("type", "select"), ("options", new JsArray()))))), "invalid");
            Assert.Contains("לפחות אפשרות אחת", Js.AsString(noOption.Get("message")) + JsonWriter.Stringify(noOption.Get("problems")));
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "fields"), ("title", new string('x', 201))), "invalid");

            // settings: title, layout, numbering; a dry run changes no byte
            string before = h.FileText("components/" + id + ".json");
            await h.OkAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 1), ("layout", 3), ("dry_run", true)), "dry-run");
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            await h.OkAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 1), ("title", "פרטי הגירסה"), ("layout", 3)), "saved");
            Assert.Equal(3, Js.ToNumber(At(h.ReadFile("components/" + id + ".json"), "blocks", b1, "config", "layout")));
            await h.OkAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 2), ("layout", 3)), "unchanged");
            await h.FailAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 1), ("title", "x")), "conflict");
            await h.FailAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 2), ("numbered", true)), "invalid");
            await h.FailAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b2), ("rev", 1), ("layout", 2)), "invalid");
            await h.FailAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b2), ("rev", 1)), "invalid");
            await h.OkAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b2), ("rev", 1), ("numbered", false)), "saved");
            await h.FailAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", "blk_none0001"), ("rev", 1), ("title", "x")), "not-found");

            // hide and restore
            await h.OkAsync("set_component_block_hidden", Js.Obj(("componentId", id), ("blockId", b3), ("rev", 1), ("hidden", true)), "saved");
            Assert.True(Js.Truthy(Part(await DefAsync(h, id), "blocks", b3).Get("hidden")));
            await h.OkAsync("set_component_block_hidden", Js.Obj(("componentId", id), ("blockId", b3), ("rev", 2), ("hidden", true)), "unchanged");
            await h.FailAsync("set_component_block_hidden", Js.Obj(("componentId", id), ("blockId", b3), ("rev", 1), ("hidden", false)), "conflict");

            // move: only visible blocks count; stale; out of range; a hidden one is refused
            int fileRev = (int)Js.ToNumber((await DefAsync(h, id)).Get("fileRev"));
            JsObject moved = await h.OkAsync("move_component_block", Js.Obj(("componentId", id), ("fileRev", fileRev), ("blockId", b2), ("toIndex", 0)), "saved");
            Assert.Equal(2, ((JsArray)moved.Get("moved")!).Count); // b2 -> 10, b1 -> 20 (b3 is hidden)
            def = await DefAsync(h, id);
            Assert.Equal(new[] { b2, b1 }, ((JsArray)def.Get("blocks")!).Items.Where(b => !Js.Truthy(Js.Get(b, "hidden"))).Select(b => Js.AsString(Js.Get(b, "id"))!).ToArray());
            await h.FailAsync("move_component_block", Js.Obj(("componentId", id), ("fileRev", fileRev), ("blockId", b1), ("toIndex", 0)), "stale");
            fileRev = (int)Js.ToNumber(def.Get("fileRev"));
            await h.OkAsync("move_component_block", Js.Obj(("componentId", id), ("fileRev", fileRev), ("blockId", b2), ("toIndex", 0)), "unchanged");
            await h.FailAsync("move_component_block", Js.Obj(("componentId", id), ("fileRev", fileRev), ("blockId", b2), ("toIndex", 2)), "invalid");
            await h.FailAsync("move_component_block", Js.Obj(("componentId", id), ("fileRev", fileRev), ("blockId", b3), ("toIndex", 0)), "invalid");
            Assert.Equal(3, Js.ToNumber(At(await h.OkAsync("list_components"), "components", "0", "blocks")));
        }

        [Fact]
        public async Task FieldListsKeepSavedFieldsAndOptionsHidden()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "מידע כללי");
            string b = await AddBlockAsync(h, id, "fields", Js.Obj(("fields", Arr(Js.Obj(("label", " מספר build "), ("type", "text")), Js.Obj(("label", "שלב"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "בדיקות")))))))));
            JsObject block = Part(await DefAsync(h, id), "blocks", b);
            string text = Js.AsString(At(block, "fields", "0", "id"))!;
            string pick = Js.AsString(At(block, "fields", "1", "id"))!;
            string opt1 = Js.AsString(At(block, "fields", "1", "options", "0", "id"))!;
            string opt2 = Js.AsString(At(block, "fields", "1", "options", "1", "id"))!;
            Assert.Equal("מספר build", Js.AsString(At(block, "fields", "0", "label")));
            Assert.StartsWith("opt_", opt1);

            // every field type is accepted
            JsArray all = Arr(Js.Obj(("id", text), ("label", "מספר build")), Js.Obj(("id", pick), ("label", "שלב")));
            foreach (string t in new[] { "textarea", "number", "date", "person", "link", "checkbox" }) all.Add(Js.Obj(("label", "שדה " + t), ("type", t)));
            JsObject args = Js.Obj(("componentId", id), ("blockId", b), ("rev", 1), ("fields", all));
            string before = h.FileText("components/" + id + ".json");
            args.Set("dry_run", true);
            await h.OkAsync("set_component_fields", args, "dry-run");
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            args.Remove("dry_run");
            await h.OkAsync("set_component_fields", args, "saved");
            block = Part(await DefAsync(h, id), "blocks", b);
            Assert.Equal(8, ((JsArray)block.Get("fields")!).Count);
            Assert.Equal("תיבת סימון", Js.AsString(At(block, "fields", "7", "typeLabel")));
            Assert.Equal(2, ((JsArray)At(block, "fields", "1", "options")!).Count); // options left out keep the saved ones

            // leaving a field and an option out hides them (never drops them)
            JsObject kept = await h.OkAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 2), ("fields", Arr(
                Js.Obj(("id", pick), ("label", "שלב בתהליך"), ("options", Arr(Js.Obj(("id", opt2), ("label", "בדיקות")), Js.Obj(("label", "ייצור")))))))), "saved");
            Assert.Contains(((JsArray)kept.Get("keptHidden")!).Items, k => Js.IsString(Js.Get(k, "id"), opt1));
            Assert.Contains(((JsArray)kept.Get("keptHidden")!).Items, k => Js.IsString(Js.Get(k, "id"), text));
            block = Part(await DefAsync(h, id), "blocks", b);
            Assert.Equal(8, ((JsArray)block.Get("fields")!).Count);
            Assert.True(Js.Truthy(Part(block, "fields", text).Get("hidden")));
            Assert.True(Js.Truthy(Js.Get(Part(Part(block, "fields", pick), "options", opt1), "hidden")));
            Assert.Equal(3, ((JsArray)Part(block, "fields", pick).Get("options")!).Count);

            // refused: a type change, options on a text, a hidden-only select, a blank name, an unknown id, a field type that is not offered, a list on a table
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("fields", Arr(Js.Obj(("id", text), ("label", "x"), ("type", "date"))))), "invalid");
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("fields", Arr(Js.Obj(("label", "x"), ("type", "text"), ("options", Arr(Js.Obj(("label", "a")))))))), "invalid");
            JsObject hiddenOnly = await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("fields", Arr(Js.Obj(("label", "x"), ("type", "select"), ("options", Arr(Js.Obj(("label", "a"), ("hidden", true)))))))), "invalid");
            Assert.Contains("לפחות אפשרות אחת", Js.AsString(hiddenOnly.Get("message")) + JsonWriter.Stringify(hiddenOnly.Get("problems")));
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("fields", Arr(Js.Obj(("label", "  "), ("type", "text"))))), "invalid");
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("fields", Arr(Js.Obj(("id", "fld_zzzz0009"), ("label", "x"))))), "invalid");
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("fields", Arr(Js.Obj(("label", "x"), ("type", "list_links"))))), "invalid");
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", b), ("rev", 2), ("fields", new JsArray())), "conflict");
            string table = await AddBlockAsync(h, id, "table");
            await h.FailAsync("set_component_fields", Js.Obj(("componentId", id), ("blockId", table), ("rev", 1), ("fields", new JsArray())), "invalid");
            await h.FailAsync("set_component_columns", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("columns", new JsArray())), "invalid");
        }

        [Fact]
        public async Task TableColumnsAndStatusesKeepSavedOnesHidden()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h);
            string b = await AddBlockAsync(h, id, "table", Js.Obj(("columns", Arr(Col("שם", "text"), Js.Obj(("label", "שלב"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "א")), Js.Obj(("label", "ב")))))))));
            JsObject block = Part(await DefAsync(h, id), "blocks", b);
            string nameCol = Js.AsString(At(block, "columns", "0", "id"))!;
            string pickCol = Js.AsString(At(block, "columns", "1", "id"))!;
            Assert.StartsWith("col_", nameCol);
            Assert.Empty(((JsArray)block.Get("statuses")!).Items); // no statuses = no status columns

            // a column left out is kept hidden, a saved column's kind is locked, a new column is added
            JsObject upd = Js.Obj(("componentId", id), ("blockId", b), ("rev", 1), ("columns", Arr(Col("שם מלא", "text", nameCol), Col("תאריך", "date"), Col("אושר", "bool"))));
            string before = h.FileText("components/" + id + ".json");
            upd.Set("dry_run", true);
            JsObject dry = await h.OkAsync("set_component_columns", upd, "dry-run");
            Assert.Equal(pickCol, Js.AsString(At(dry, "keptHidden", "0", "id")));
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            upd.Remove("dry_run");
            await h.OkAsync("set_component_columns", upd, "saved");
            block = Part(await DefAsync(h, id), "blocks", b);
            Assert.Equal(4, ((JsArray)block.Get("columns")!).Count);
            Assert.True(Js.Truthy(Part(block, "columns", pickCol).Get("hidden")));
            Assert.Equal("select", Js.AsString(Part(block, "columns", pickCol).Get("kind")));
            JsObject kind = await h.FailAsync("set_component_columns", Js.Obj(("componentId", id), ("blockId", b), ("rev", 2), ("columns", Arr(Col("שם מלא", "number", nameCol)))), "invalid");
            Assert.Contains("kind", Js.AsString(kind.Get("message")) + JsonWriter.Stringify(kind.Get("problems")));
            await h.FailAsync("set_component_columns", Js.Obj(("componentId", id), ("blockId", b), ("rev", 2), ("columns", Arr(Col("x", "text", "col_dup00001"), Col("y", "text", "col_dup00001")))), "invalid");
            await h.FailAsync("set_component_columns", Js.Obj(("componentId", id), ("blockId", b), ("rev", 1), ("columns", new JsArray())), "conflict");

            // statuses: added, one left out stays hidden, an empty list removes the status columns (the saved ones stay, hidden)
            JsObject add = await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 2), ("statuses", Arr(Js.Obj(("label", "לא בוצע")), Js.Obj(("label", "  בעבודה ")), Js.Obj(("label", "בוצע"))))), "saved");
            Assert.Equal(3, Js.ToNumber(add.Get("rev")));
            block = Part(await DefAsync(h, id), "blocks", b);
            Assert.Equal(new[] { "לא בוצע", "בעבודה", "בוצע" }, Labels(block, "statuses"));
            string todo = Js.AsString(At(block, "statuses", "0", "id"))!;
            string working = Js.AsString(At(block, "statuses", "1", "id"))!;
            string done = Js.AsString(At(block, "statuses", "2", "id"))!;
            JsObject kept = await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 3), ("statuses", Arr(Js.Obj(("id", done), ("label", "בוצע")), Js.Obj(("id", todo), ("label", "לא בוצע"))))), "saved");
            Assert.Equal(working, Js.AsString(At(kept, "keptHidden", "0", "id")));
            block = Part(await DefAsync(h, id), "blocks", b);
            Assert.True(Js.Truthy(Part(block, "statuses", working).Get("hidden")));
            Assert.True(Js.Truthy(Part(block, "statuses", done).Get("isDefault"))); // the first visible one
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 4), ("statuses", Arr(Js.Obj(("id", done), ("label", "בוצע")), Js.Obj(("id", todo), ("label", "לא בוצע"))))), "unchanged");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 4), ("statuses", Arr(Js.Obj(("id", todo), ("label", " "))))), "invalid");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 4), ("statuses", Arr(Js.Obj(("id", "sts_zzzz0009"), ("label", "x"))))), "invalid");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 4), ("statuses", Arr(Js.Obj(("label", "a"), ("colour", "red"))))), "invalid");
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 4), ("statuses", new JsArray())), "saved");
            block = Part(await DefAsync(h, id), "blocks", b);
            Assert.Equal(3, ((JsArray)block.Get("statuses")!).Count);
            Assert.All(((JsArray)block.Get("statuses")!).Items, s => Assert.True(Js.Truthy(Js.Get(s, "hidden"))));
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

        [Fact]
        public async Task ACloneKeepsTheBlocksWithNewBlockIds()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h, "מקור");
            string b = await AddBlockAsync(h, id, "table", Js.Obj(("title", "חלק"), ("columns", Arr(Col("שם", "text")))));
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
            Assert.Equal("חלק", Js.AsString(At(def, "blocks", "0", "title")));
            Assert.NotEqual(b, Js.AsString(At(def, "blocks", "0", "id")));
            Assert.Equal(Js.AsString(At(src, "blocks", "0", "columns", "0", "id")), Js.AsString(At(def, "blocks", "0", "columns", "0", "id"))); // column ids are per table
            Assert.Equal(1, Js.ToNumber(At(def, "blocks", "0", "rev")));
            JsObject named = await h.OkAsync("clone_component", Js.Obj(("componentId", id), ("name", "שם אחר")), "created");
            Assert.Equal("שם אחר", Js.AsString((await DefAsync(h, Js.AsString(named.Get("componentId"))!)).Get("name")));
            await h.FailAsync("clone_component", Js.Obj(("componentId", "cmp_none0001")), "not-found");
            await h.FailAsync("clone_component", Js.Obj(("componentId", id), ("name", " ")), "invalid");
        }

        [Fact]
        public async Task OnlyTheComponentsManagerMayWrite()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h);
            string b = await AddBlockAsync(h, id, "table");
            string before = h.FileText("components/" + id + ".json");
            Grant(h); // enforcement on, no object at all

            JsObject create = await h.FailAsync("create_component", Js.Obj(("name", "x"), ("dry_run", true)), "forbidden");
            Assert.Contains("components.manage", Js.AsString(create.Get("message")));
            await h.FailAsync("add_environment", Js.Obj(("label", "x"), ("dry_run", true)), "forbidden");
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "x"), ("dry_run", true)), "forbidden");
            await h.FailAsync("update_component", Js.Obj(("componentId", id), ("rev", 1), ("name", "x")), "forbidden");
            await h.FailAsync("add_component_block", Js.Obj(("componentId", id), ("type", "fields")), "forbidden");
            await h.FailAsync("set_component_statuses", Js.Obj(("componentId", id), ("blockId", b), ("rev", 1), ("statuses", Arr(Js.Obj(("label", "x"))))), "forbidden");
            Assert.Equal(before, h.FileText("components/" + id + ".json"));
            Assert.Single(Directory.GetFiles(Path.Combine(h.Data, "components")));

            // reading is open to everyone
            Assert.Equal(id, Js.AsString((await DefAsync(h, id)).Get("id")));
            await h.OkAsync("get_component_block_types");
        }

        [Fact]
        public async Task ALostRaceIsAConflictAndNothingIsOverwritten()
        {
            await using McpHost h = await HostAsync();
            string id = await CreateAsync(h);
            string b1 = await AddBlockAsync(h, id, "fields", Js.Obj(("title", "חלק")));
            h.ActAsRacing(Dana, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Dana, "update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 1), ("title", "של האחר")), 77);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            JsObject lost = await h.FailAsync("update_component_block", Js.Obj(("componentId", id), ("blockId", b1), ("rev", 1), ("title", "שלי")), "conflict");
            Assert.NotNull(lost.Get("conflicts"));
            Assert.Equal("של האחר", Js.AsString(At(h.ReadFile("components/" + id + ".json"), "blocks", b1, "title")));
        }

        [Fact]
        public async Task ADamagedComponentFileIsNeverOverwritten()
        {
            await using McpHost h = await HostAsync();
            Directory.CreateDirectory(Path.Combine(h.Data, "components"));
            File.WriteAllText(Path.Combine(h.Data, "components", "cmp_bad00001.json"), "{ not json");
            h.WriteFile("components/cmp_newr0001.json", Js.Obj(("schemaVersion", 9), ("id", "cmp_newr0001"), ("rev", 1), ("def", ElementModel.NewElement(Js.Obj(("name", "חדש"), ("description", ""), ("hidden", false)), McpHost.Dana, McpHost.T0)), ("blocks", new JsObject())));
            h.WriteFile("components/environments.json", Js.Obj(("schemaVersion", 9), ("id", "environments"), ("rev", 1), ("environments", new JsObject())));
            string damaged = h.FileText("components/cmp_bad00001.json");
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "cmp_bad00001")), "failed");
            await h.FailAsync("update_component", Js.Obj(("componentId", "cmp_bad00001"), ("rev", 1), ("name", "x")), "failed");
            await h.FailAsync("get_component_definition", Js.Obj(("componentId", "cmp_newr0001")), "failed");
            await h.FailAsync("set_component_hidden", Js.Obj(("componentId", "cmp_newr0001"), ("rev", 1), ("hidden", true)), "failed");
            await h.FailAsync("add_environment", Js.Obj(("label", "x")), "failed");
            Assert.Equal(damaged, h.FileText("components/cmp_bad00001.json"));
        }
    }
}
