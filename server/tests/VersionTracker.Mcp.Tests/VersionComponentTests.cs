// The version component tools against the real API over a temp folder (docs/MCP_STAGE6B_PLAN.md, free-form builder round 2): the list (add / remove / restore, stale rev), a component's tab (visible blocks, field values, numbered table rows, status per environment), field values (keys merged, options and types checked), table rows (cells checked like the table's editors, statuses per environment, a table without statuses, hide / restore), dry runs that change no byte, conflicts, and the released / cancelled lock.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class VersionComponentTests
    {
        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private sealed class World
        {
            public Stage3World W = null!;
            public McpHost H => W.H;
            public string Cmp = "", Other = "", Info = "", Steps = "", Plain = "", Env1 = "", Env2 = "";
            public string FText = "", FSelect = "", FOpt = "", FNum = "", FCheck = "", FLink = "", FPerson = "";
            public string Name = "", Qty = "", Pick = "", OptA = "", Who = "", Link = "", Day = "", Ok = "", Todo = "", Done = "", Old = "", PlainName = "";
            public JsObject A(params (string, JsValue?)[] more) => Args(W, more);
        }

        private static string Id(JsObject r, string key) => Js.AsString(r.Get(key))!;

        private static JsObject Block(JsObject def, string id) => (JsObject)((JsArray)def.Get("blocks")!).Items.First(b => Js.IsString(Js.Get(b, "id"), id));

        private static string ColId(JsObject block, string list, int i) => Js.AsString(At(block, list, i.ToString(), "id"))!;

        private static async Task<World> StartAsync()
        {
            var w = new World { W = await StructureHelper.WorldAsync(Stage3World.Dana) };
            McpHost h = w.H;
            w.Cmp = Id(await h.OkAsync("create_component", Js.Obj(("name", "תוכנית עלייה")), "created"), "componentId");
            w.Other = Id(await h.OkAsync("create_component", Js.Obj(("name", "רכיב שני")), "created"), "componentId");
            w.Env1 = Id(await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "created"), "environmentId");
            w.Env2 = Id(await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved"), "environmentId");
            w.Info = Id(await h.OkAsync("add_component_block", Js.Obj(("componentId", w.Cmp), ("type", "fields"), ("fields", Arr(
                Js.Obj(("label", "מספר build"), ("type", "text")), Js.Obj(("label", "סביבה"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "ייצור"))))),
                Js.Obj(("label", "שרתים"), ("type", "number")), Js.Obj(("label", "אושר"), ("type", "checkbox")), Js.Obj(("label", "נוהל"), ("type", "link")), Js.Obj(("label", "אחראי"), ("type", "person"))))), "saved"), "blockId");
            w.Steps = Id(await h.OkAsync("add_component_block", Js.Obj(("componentId", w.Cmp), ("type", "table"), ("numbered", true), ("columns", Arr(
                Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "כמות"), ("kind", "number")),
                Js.Obj(("label", "שלב"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "א")), Js.Obj(("label", "ב"))))),
                Js.Obj(("label", "אחראי טכני"), ("kind", "person")), Js.Obj(("label", "קישור"), ("kind", "link")), Js.Obj(("label", "תאריך"), ("kind", "date")), Js.Obj(("label", "אושר"), ("kind", "bool")))),
                ("statuses", Arr(Js.Obj(("label", "לא בוצע")), Js.Obj(("label", "בוצע")), Js.Obj(("label", "ישן"), ("hidden", true))))), "saved"), "blockId");
            w.Plain = Id(await h.OkAsync("add_component_block", Js.Obj(("componentId", w.Cmp), ("type", "table"), ("columns", Arr(Js.Obj(("label", "שם"), ("kind", "text"))))), "saved"), "blockId");
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", w.Cmp)))).Get("component")!;
            JsObject info = Block(def, w.Info), steps = Block(def, w.Steps), plain = Block(def, w.Plain);
            w.FText = ColId(info, "fields", 0);
            w.FSelect = ColId(info, "fields", 1);
            w.FOpt = Js.AsString(At(info, "fields", "1", "options", "0", "id"))!;
            w.FNum = ColId(info, "fields", 2);
            w.FCheck = ColId(info, "fields", 3);
            w.FLink = ColId(info, "fields", 4);
            w.FPerson = ColId(info, "fields", 5);
            w.Name = ColId(steps, "columns", 0);
            w.Qty = ColId(steps, "columns", 1);
            w.Pick = ColId(steps, "columns", 2);
            w.OptA = Js.AsString(At(steps, "columns", "2", "options", "0", "id"))!;
            w.Who = ColId(steps, "columns", 3);
            w.Link = ColId(steps, "columns", 4);
            w.Day = ColId(steps, "columns", 5);
            w.Ok = ColId(steps, "columns", 6);
            w.Todo = ColId(steps, "statuses", 0);
            w.Done = ColId(steps, "statuses", 1);
            w.Old = ColId(steps, "statuses", 2);
            w.PlainName = ColId(plain, "columns", 0);
            return w;
        }

        private static JsObject Entry(JsObject comps, string id) => (JsObject)((JsArray)comps.Get("components")!).Items.First(c => Js.IsString(Js.Get(c, "id"), id));

        private static Task AddAsync(World w) => w.H.OkAsync("add_version_component", w.A(("componentId", w.Cmp), ("rev", JsNull.Instance)), "saved");

        private static async Task<JsObject> TabAsync(World w, params (string, JsValue?)[] more) =>
            (JsObject)(await w.H.OkAsync("get_version_component", w.A(new (string, JsValue?)[] { ("componentId", w.Cmp) }.Concat(more).ToArray()))).Get("component")!;

        private static JsObject Row(JsObject tab, string rowId) =>
            (JsObject)((JsArray)tab.Get("blocks")!).Items.Where(b => Js.IsString(Js.Get(b, "type"), "table")).SelectMany(b => ((JsArray)Js.Get(b, "rows")!).Items).First(r => Js.IsString(Js.Get(r, "id"), rowId));

        private static JsObject Stored(World w, string map, string id) =>
            (JsObject)((JsObject)((JsObject)((JsObject)w.W.Doc().Get("componentData")!).Get(w.Cmp)!).Get(map)!).Get(id)!;

        [Fact]
        public async Task TheListAddsRemovesAndRestoresAComponent()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            JsObject start = await h.OkAsync("get_version_components", w.A());
            Assert.Empty(((JsArray)start.Get("components")!).Items);
            Assert.Equal(new[] { w.Cmp, w.Other }.OrderBy(x => x), ((JsArray)start.Get("addable")!).Items.Select(a => Js.AsString(Js.Get(a, "id"))!).OrderBy(x => x));
            Assert.False(Js.Truthy(start.Get("locked")));
            Assert.Null(start.Get("hasForm"));

            string before = w.W.Text();
            JsObject dry = await h.OkAsync("add_version_component", w.A(("componentId", w.Cmp), ("rev", JsNull.Instance), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.W.Text());
            Assert.Equal("component:" + w.Cmp, Js.AsString(dry.Get("path")));
            JsObject added = await h.OkAsync("add_version_component", w.A(("componentId", w.Cmp), ("rev", JsNull.Instance)), "saved");
            Assert.Equal(1, Js.ToNumber(added.Get("rev")));
            Assert.False(Js.Truthy(added.Get("restored")));
            JsObject stored = (JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Cmp)!;
            Assert.False(Js.Truthy(stored.Get("hidden")));
            Assert.Equal(10, Js.ToNumber(stored.Get("order")));

            // again = unchanged; any number of components; unknown / bad ids
            await h.OkAsync("add_version_component", w.A(("componentId", w.Cmp), ("rev", JsNull.Instance)), "unchanged");
            await h.OkAsync("add_version_component", w.A(("componentId", w.Other), ("rev", JsNull.Instance)), "saved");
            await h.FailAsync("add_version_component", w.A(("componentId", "cmp_none0001"), ("rev", JsNull.Instance)), "not-found");
            await h.FailAsync("add_version_component", w.A(("componentId", "nope"), ("rev", JsNull.Instance)), "invalid");
            await h.FailAsync("add_version_component", w.A(("componentId", w.Other)), "invalid"); // rev missing

            JsObject comps = await h.OkAsync("get_version_components", w.A());
            Assert.Equal("shown", Js.AsString(Entry(comps, w.Cmp).Get("tab")));
            Assert.Equal(3, Js.ToNumber(Entry(comps, w.Cmp).Get("blocks")));
            Assert.Equal(2, Js.ToNumber(Entry(comps, w.Cmp).Get("tables")));
            Assert.Equal(0, Js.ToNumber(Entry(comps, w.Cmp).Get("rows")));
            Assert.Null(Entry(comps, w.Cmp).Get("kind"));

            // remove: stale rev, dry run, the real change keeps the order; removing again = unchanged
            await h.FailAsync("remove_version_component", w.A(("componentId", w.Cmp), ("rev", 7)), "conflict");
            await h.OkAsync("remove_version_component", w.A(("componentId", w.Cmp), ("rev", 1), ("dry_run", true)), "dry-run");
            Assert.False(Js.Truthy(((JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Cmp)!).Get("hidden")));
            JsObject removed = await h.OkAsync("remove_version_component", w.A(("componentId", w.Cmp), ("rev", 1)), "saved");
            Assert.Equal(2, Js.ToNumber(removed.Get("rev")));
            Assert.True(Js.Truthy(((JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Cmp)!).Get("hidden")));
            await h.OkAsync("remove_version_component", w.A(("componentId", w.Cmp), ("rev", 2)), "unchanged");
            await h.FailAsync("remove_version_component", w.A(("componentId", "cmp_none0001"), ("rev", JsNull.Instance)), "not-found");
            comps = await h.OkAsync("get_version_components", w.A());
            Assert.Equal("removed", Js.AsString(Entry(comps, w.Cmp).Get("tab")));
            await h.FailAsync("get_version_component", w.A(("componentId", w.Cmp)), "invalid"); // a removed component has no tab

            // restoring keeps the old position; the page's offer says it was removed earlier
            Assert.True(Js.Truthy(((JsObject)((JsArray)comps.Get("addable")!).Items.First(a => Js.IsString(Js.Get(a, "id"), w.Cmp))).Get("removedEarlier")));
            JsObject restored = await h.OkAsync("add_version_component", w.A(("componentId", w.Cmp), ("rev", 2)), "saved");
            Assert.True(Js.Truthy(restored.Get("restored")));
            Assert.Equal(10, Js.ToNumber(((JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Cmp)!).Get("order")));

            // a component hidden in the library cannot be added
            string third = Id(await h.OkAsync("create_component", Js.Obj(("name", "שלישית")), "created"), "componentId");
            await h.OkAsync("set_component_hidden", Js.Obj(("componentId", third), ("rev", 1), ("hidden", true)), "saved");
            await h.FailAsync("add_version_component", w.A(("componentId", third), ("rev", JsNull.Instance)), "invalid");
        }

        [Fact]
        public async Task FieldValuesAreWrittenAsTheTabWritesThem()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddAsync(w);
            JsObject tab = await TabAsync(w);
            Assert.Equal(new[] { w.Info, w.Steps, w.Plain }, ((JsArray)tab.Get("blocks")!).Items.Select(b => Js.AsString(Js.Get(b, "id"))!));
            Assert.Equal(6, ((JsArray)At(tab, "blocks", "0", "fields")!).Count);
            Assert.Equal(JsNull.Instance, At(tab, "blocks", "0", "fields", "0", "value"));
            Assert.Equal(2, ((JsArray)tab.Get("environments")!).Count);

            // text: dry run, the real one, unchanged, a stale rev; keys merge
            string before = w.W.Text();
            await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "build 17"))), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.W.Text());
            JsObject set = await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "build 17")))), "saved");
            Assert.Equal(1, Js.ToNumber(set.Get("rev")));
            Assert.Equal("cmp:" + w.Cmp + ".field:" + w.FText, Js.AsString(set.Get("path")));
            Assert.Equal("build 17", Js.AsString(At(Stored(w, "fields", w.FText), "data", "text")));
            await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", 1), ("value", Js.Obj(("text", "build 17")))), "unchanged");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "אחר")))), "conflict");

            // every field type with its keys; wrong keys and values are refused
            await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FSelect), ("rev", JsNull.Instance), ("value", Js.Obj(("selected", w.FOpt)))), "saved");
            await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FNum), ("rev", JsNull.Instance), ("value", Js.Obj(("number", 4)))), "saved");
            await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FCheck), ("rev", JsNull.Instance), ("value", Js.Obj(("done", true)))), "saved");
            JsObject link = await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FLink), ("rev", JsNull.Instance), ("value", Js.Obj(("url", "ftp://x.example"), ("label", "x")))), "saved");
            Assert.NotEmpty(((JsArray)link.Get("warnings")!).Items);
            await h.OkAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FPerson), ("rev", JsNull.Instance), ("value", Js.Obj(("userId", Stage3World.Eli)))), "saved");
            Assert.True(Js.Truthy(At(Stored(w, "fields", w.FCheck), "data", "done")));
            Assert.Equal(4, Js.ToNumber(At(Stored(w, "fields", w.FNum), "data", "number")));
            string clean = w.W.Text();
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FSelect), ("rev", 1), ("value", Js.Obj(("selected", "opt_none0001")))), "invalid");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", 1), ("value", Js.Obj(("number", 3)))), "invalid");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FNum), ("rev", 1), ("value", Js.Obj(("number", "x")))), "invalid");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FPerson), ("rev", 1), ("value", Js.Obj(("userId", "usr_nobody01")))), "invalid");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", "fld_none0001"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "x")))), "not-found");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", 1)), "invalid");
            Assert.Equal(clean, w.W.Text());

            tab = await TabAsync(w);
            Assert.Equal("build 17", Js.AsString(At(tab, "blocks", "0", "fields", "0", "value", "data", "text")));
            Assert.Equal(1, Js.ToNumber(At(tab, "blocks", "0", "fields", "0", "value", "rev")));

            // a hidden field and a field of a hidden block are not shown, so not written
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", w.Cmp)))).Get("component")!;
            await h.OkAsync("set_component_block_hidden", Js.Obj(("componentId", w.Cmp), ("blockId", w.Info), ("rev", Js.Get(Block(def, w.Info), "rev")), ("hidden", true)), "saved");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", 1), ("value", Js.Obj(("text", "x")))), "not-found");
            Assert.Equal(2, ((JsArray)(await TabAsync(w)).Get("blocks")!).Count);
        }

        [Fact]
        public async Task TableRowsAreAddedEditedAndHidden()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddAsync(w);

            // add: dry run changes no byte; the real one numbers, defaults statuses and reports the rev
            string before = w.W.Text();
            JsObject cells = Js.Obj((w.Name, "התקנה"), (w.Qty, 3), (w.Pick, w.OptA), (w.Link, Js.Obj(("url", "https://x.example"), ("label", "wiki"))), (w.Day, "2026-12-24"), (w.Who, Stage3World.Eli), (w.Ok, true));
            await h.OkAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("cells", cells), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.W.Text());
            JsObject r1 = await h.OkAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("cells", cells), ("status", Js.Obj((w.Env1, w.Done)))), "saved");
            string id1 = Id(r1, "rowId");
            Assert.Equal(1, Js.ToNumber(r1.Get("rev")));
            Assert.Equal(1, Js.ToNumber(At(r1, "row", "number")));
            Assert.Equal(10, Js.ToNumber(At(r1, "row", "order")));
            string id2 = Id(await h.OkAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("cells", Js.Obj((w.Name, "בדיקה")))), "saved"), "rowId");
            string id3 = Id(await h.OkAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps)), "saved"), "rowId"); // an empty row is allowed
            string idP = Id(await h.OkAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Plain), ("cells", Js.Obj((w.PlainName, "פשוט")))), "saved"), "rowId");
            JsObject stored = Stored(w, "records", id1);
            Assert.Equal(w.Steps, Js.AsString(stored.Get("blockId")));
            Assert.Equal(w.Done, Js.AsString(At(stored, "status", w.Env1)));
            Assert.Equal(3, Js.ToNumber(At(stored, "cells", w.Qty)));
            Assert.True(Js.Truthy(At(stored, "cells", w.Ok)));

            JsObject tab = await TabAsync(w);
            Assert.Equal(new[] { 1, 2, 3 }, ((JsArray)At(tab, "blocks", "1", "rows")!).Items.Select(r => (int)Js.ToNumber(Js.Get(r, "number"))));
            Assert.Equal(1, Js.ToNumber(At(tab, "blocks", "2", "rows", "0", "number")));
            Assert.False(Js.Truthy(At(tab, "blocks", "2", "hasStatus")));
            Assert.Null(At(tab, "blocks", "2", "rows", "0", "status"));
            JsObject p1 = Row(tab, id1);
            Assert.True(Js.Truthy(At(p1, "status", w.Env1, "stored")));
            Assert.Equal("בוצע", Js.AsString(At(p1, "status", w.Env1, "label")));
            Assert.False(Js.Truthy(At(p1, "status", w.Env2, "stored")));
            Assert.Equal(w.Todo, Js.AsString(At(p1, "status", w.Env2, "id")));

            // refusals: unknown block, a field group, bad cells, environment, status, a hidden status, a status on a table without statuses; nothing is written
            string clean = w.W.Text();
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", "blk_none0001")), "not-found");
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Info)), "invalid");
            JsObject badCells = await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("cells", Js.Obj(("col_none0001", "x"), (w.Day, "2026-13-40"), (w.Qty, "x"), (w.Pick, "opt_none0001")))), "invalid");
            Assert.Equal(4, ((JsArray)badCells.Get("problems")!).Count);
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("status", Js.Obj(("env_none0001", w.Done)))), "invalid");
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("status", Js.Obj((w.Env1, "sts_none0001")))), "invalid");
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps), ("status", Js.Obj((w.Env1, w.Old)))), "invalid");
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Plain), ("status", Js.Obj((w.Env1, w.Done)))), "invalid");
            Assert.Equal(clean, w.W.Text());

            // update: only the sent keys change; nothing sent, a stale rev, a no-op
            await h.FailAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", id1), ("rev", 1)), "invalid");
            JsObject up = await h.OkAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", id1), ("rev", 1), ("cells", Js.Obj((w.Qty, 5), (w.Pick, JsNull.Instance))), ("status", Js.Obj((w.Env2, w.Done), (w.Env1, JsNull.Instance))), ("note", "עדכון")), "saved");
            Assert.Equal(2, Js.ToNumber(up.Get("rev")));
            stored = Stored(w, "records", id1);
            Assert.Equal(5, Js.ToNumber(At(stored, "cells", w.Qty)));
            Assert.Equal("התקנה", Js.AsString(At(stored, "cells", w.Name)));
            Assert.Null(At(stored, "cells", w.Pick));
            Assert.Null(At(stored, "status", w.Env1));
            Assert.Equal(w.Done, Js.AsString(At(stored, "status", w.Env2)));
            await h.FailAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", id1), ("rev", 1), ("cells", Js.Obj((w.Qty, 6)))), "conflict");
            await h.OkAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", id1), ("rev", 2), ("cells", Js.Obj((w.Qty, 5)))), "unchanged");
            await h.FailAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", "rec_none0001"), ("rev", JsNull.Instance), ("cells", Js.Obj((w.Qty, 6)))), "not-found");

            // hide / restore: a removed row has no number and cannot be edited
            await h.OkAsync("set_version_component_row_hidden", w.A(("componentId", w.Cmp), ("rowId", id2), ("rev", 1), ("hidden", true), ("dry_run", true)), "dry-run");
            await h.OkAsync("set_version_component_row_hidden", w.A(("componentId", w.Cmp), ("rowId", id2), ("rev", 1), ("hidden", true)), "saved");
            tab = await TabAsync(w);
            Assert.Equal(new[] { id1, id3 }, ((JsArray)At(tab, "blocks", "1", "rows")!).Items.Select(r => Js.AsString(Js.Get(r, "id"))!));
            tab = await TabAsync(w, ("includeHidden", true));
            Assert.Equal(JsNull.Instance, At(Row(tab, id2), "number"));
            Assert.True(Js.Truthy(At(Row(tab, id2), "hidden")));
            Assert.Equal(2, Js.ToNumber(At(Row(tab, id3), "number")));
            await h.FailAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", id2), ("rev", 2), ("cells", Js.Obj((w.Name, "x")))), "invalid");
            await h.OkAsync("set_version_component_row_hidden", w.A(("componentId", w.Cmp), ("rowId", id2), ("rev", 2), ("hidden", false)), "saved");
            await h.OkAsync("set_version_component_row_hidden", w.A(("componentId", w.Cmp), ("rowId", id2), ("rev", 3), ("hidden", false)), "unchanged");

            // a row whose table is hidden in the component cannot be changed
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", w.Cmp)))).Get("component")!;
            await h.OkAsync("set_component_block_hidden", Js.Obj(("componentId", w.Cmp), ("blockId", w.Plain), ("rev", Js.Get(Block(def, w.Plain), "rev")), ("hidden", true)), "saved");
            await h.FailAsync("set_version_component_row_hidden", w.A(("componentId", w.Cmp), ("rowId", idP), ("rev", 1), ("hidden", true)), "invalid");
            Assert.Equal(3, Js.ToNumber(Entry(await h.OkAsync("get_version_components", w.A()), w.Cmp).Get("rows")));
        }

        [Fact]
        public async Task AReleasedOrCancelledVersionRefusesEveryComponentWrite()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddAsync(w);
            string rec = Id(await h.OkAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps)), "saved"), "rowId");
            await h.OkAsync("cancel_version", w.A(("confirm", true)), "saved");
            Assert.True(Js.Truthy((await h.OkAsync("get_version_components", w.A())).Get("locked")));
            await h.FailAsync("add_version_component_row", w.A(("componentId", w.Cmp), ("blockId", w.Steps)), "forbidden");
            await h.FailAsync("update_version_component_row", w.A(("componentId", w.Cmp), ("rowId", rec), ("rev", 1), ("cells", Js.Obj((w.Name, "x")))), "forbidden");
            await h.FailAsync("set_version_component_row_hidden", w.A(("componentId", w.Cmp), ("rowId", rec), ("rev", 1), ("hidden", true)), "forbidden");
            await h.FailAsync("set_version_component_value", w.A(("componentId", w.Cmp), ("fieldId", w.FText), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "x")))), "forbidden");
            await h.FailAsync("remove_version_component", w.A(("componentId", w.Cmp), ("rev", 1)), "forbidden");
            // reading still works
            Assert.True(Js.Truthy((await TabAsync(w)).Get("locked")));
        }
    }
}
