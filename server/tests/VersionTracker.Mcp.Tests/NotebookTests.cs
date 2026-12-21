// The stage-5 notebook tools against the real API over a temp folder (docs/MCP_STAGE5_PLAN.md): get_side_lists, add / update / hide side lists, their rows, personal lists (never visible or writable to another user), table columns (saved ones kept hidden), get_linked_screens and the linked screen tools; dry runs, revs and conflicts, the authorizer (a team member for lists, version.screens.edit for screens) and a lost race.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class NotebookTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;
        private const string Noa = Stage3World.Noa;

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static async Task<JsObject> ListAsync(Stage3World w, string listId) =>
            (JsObject)((JsArray)(await w.H.OkAsync("get_side_lists", Args(w, ("listId", listId), ("includeHidden", true)))).Get("lists")!)[0];

        private static JsObject RowOf(JsObject list, string rowId) => (JsObject)((JsArray)list.Get("rows")!).Items.First(r => Js.IsString(Js.Get(r, "rowId"), rowId));

        private static JsObject StoredList(JsObject doc, string listId) => (JsObject)((JsObject)doc.Get("sideLists")!).Get(listId)!;

        private static async Task<string> AddListAsync(Stage3World w, string name, string type, params (string, JsValue?)[] more)
        {
            JsObject a = Args(w, ("name", name), ("type", type));
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return Js.AsString((await w.H.OkAsync("add_side_list", a, "saved")).Get("listId"))!;
        }

        [Fact]
        public async Task AnEmptyNotebookIsReadAndBadIdsAreRefused()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject lists = await h.OkAsync("get_side_lists", Args(w));
            Assert.Empty(((JsArray)lists.Get("lists")!).Items);
            Assert.Equal(0, Js.ToNumber(lists.Get("skipped")));
            Assert.Equal(0, Js.ToNumber(lists.Get("hiddenLists")));
            JsObject screens = await h.OkAsync("get_linked_screens", Args(w));
            Assert.Empty(((JsArray)screens.Get("screens")!).Items);
            await h.FailAsync("get_side_lists", Args(w, ("listId", "lst_nope0001")), "not-found");
            await h.FailAsync("get_side_lists", Args(w, ("listId", "abc")), "invalid");
            await h.FailAsync("get_side_lists", Js.Obj(("file", "nope.json")), "not-found");
            await h.FailAsync("get_linked_screens", Js.Obj(("file", "nope.json")), "not-found");
        }

        [Fact]
        public async Task ASharedListIsAddedRenamedHiddenAndRestored()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            string before = w.Text();
            JsObject dry = await h.OkAsync("add_side_list", Args(w, ("name", "משימות"), ("type", "list_tasks"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("dirty"));
            Assert.Equal(before, w.Text());

            JsObject added = await h.OkAsync("add_side_list", Args(w, ("name", " משימות "), ("type", "list_tasks"), ("note", "ראשונה")), "saved");
            string id = Js.AsString(added.Get("listId"))!;
            Assert.Equal(1, Js.ToNumber(added.Get("rev")));
            JsObject stored = StoredList(w.Doc(), id);
            Assert.Equal("משימות", Js.AsString(stored.Get("name")));
            Assert.Equal("list_tasks", Js.AsString(stored.Get("type")));
            Assert.Equal(10, Js.ToNumber(stored.Get("order")));
            Assert.False(Js.Truthy(stored.Get("hidden")));
            Assert.Null(stored.Get("owner"));
            Assert.Equal(0, ((JsObject)stored.Get("config")!).Count);
            Assert.Equal(Eli, Js.AsString(At(stored, "by", "id")));
            string second = await AddListAsync(w, "קישורים", "list_links");
            Assert.Equal(20, Js.ToNumber(StoredList(w.Doc(), second).Get("order")));

            // read back, and the page-shaped get_version shows it
            JsObject list = await ListAsync(w, id);
            Assert.Equal("shared", Js.AsString(list.Get("scope")));
            Assert.Contains("title", Strings(list.Get("rowKeys")));
            Assert.Equal(2, ((JsArray)(await h.OkAsync("get_side_lists", Args(w))).Get("lists")!).Count);
            Assert.Equal(2, ((JsArray)At((await h.OkAsync("get_version", Args(w))).Get("version"), "sideLists")!).Count);

            // rename: rev, unchanged, conflict
            await h.OkAsync("update_side_list", Args(w, ("listId", id), ("rev", 1), ("name", "משימות צוות")), "saved");
            Assert.Equal(2, Js.ToNumber(StoredList(w.Doc(), id).Get("rev")));
            await h.OkAsync("update_side_list", Args(w, ("listId", id), ("rev", 2), ("name", "משימות צוות")), "unchanged");
            JsObject stale = await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 1), ("name", "אחר")), "conflict");
            Assert.Equal("משימות צוות", Js.AsString(At(stale, "conflicts", "0", "current", "name")));
            await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 2)), "invalid");
            await h.FailAsync("update_side_list", Args(w, ("listId", id), ("name", "x")), "invalid");
            await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 2), ("columns", Arr())), "invalid"); // not a table
            await h.FailAsync("update_side_list", Args(w, ("listId", "lst_nope0001"), ("rev", 1), ("name", "x")), "not-found");

            // hide / restore
            await h.OkAsync("set_side_list_hidden", Args(w, ("listId", id), ("rev", 2), ("hidden", true)), "saved");
            await h.OkAsync("set_side_list_hidden", Args(w, ("listId", id), ("rev", 3), ("hidden", true)), "unchanged");
            JsObject listing = await h.OkAsync("get_side_lists", Args(w));
            Assert.Equal(1, ((JsArray)listing.Get("lists")!).Count);
            Assert.Equal(1, Js.ToNumber(listing.Get("hiddenLists")));
            Assert.Equal(2, ((JsArray)(await h.OkAsync("get_side_lists", Args(w, ("includeHidden", true)))).Get("lists")!).Count);
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("title", "x")))), "invalid"); // hidden list: restore first
            await h.OkAsync("set_side_list_hidden", Args(w, ("listId", id), ("rev", 3), ("hidden", false)), "saved");
            Assert.False(Js.Truthy(StoredList(w.Doc(), id).Get("hidden")));
            await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("title", "x")))), "saved");
        }

        [Fact]
        public async Task RowsAreAddedChangedAndHiddenAsThePageDoesIt()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            string id = await AddListAsync(w, "משימות", "list_tasks");
            string before = w.Text();
            await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("title", "לבדוק"))), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());

            JsObject added = await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("title", "לבדוק"), ("assignee", Dana), ("dueDate", "2026-12-24")))), "saved");
            string row = Js.AsString(added.Get("rowId"))!;
            Assert.True(Js.Truthy(At(added, "row", "counted")));
            Assert.Equal(1, Js.ToNumber(added.Get("rev")));
            JsObject stored = (JsObject)At(StoredList(w.Doc(), id), "entries", row)!;
            Assert.Equal("לבדוק", Js.AsString(At(stored, "data", "title")));
            Assert.Equal(Dana, Js.AsString(At(stored, "data", "assignee")));
            Assert.Equal(10, Js.ToNumber(stored.Get("order")));
            Assert.Equal(1, Js.ToNumber(stored.Get("rev")));

            // a second row goes last; a blank row is saved but does not count
            JsObject blank = await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("status", "open")))), "saved");
            Assert.False(Js.Truthy(At(blank, "row", "counted")));
            Assert.Equal(20, Js.ToNumber(At(blank, "row", "order")));
            Assert.Contains(((JsArray)blank.Get("warnings")!).Items, x => Js.AsString(x)!.Contains("does not count"));

            // bad cells
            JsObject bad = await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("bogus", 1)))), "invalid");
            Assert.NotEmpty(((JsArray)bad.Get("problems")!).Items);
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("assignee", "usr_nobody1")))), "invalid");
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("status", "finished")))), "invalid");
            await h.FailAsync("add_side_list_row", Args(w, ("listId", "lst_nope0001"), ("data", Js.Obj(("title", "x")))), "not-found");
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", new JsObject())), "invalid"); // at least one cell
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id)), "invalid");

            // update with the row's rev: only the sent keys change
            await h.OkAsync("update_side_list_row", Args(w, ("listId", id), ("rowId", row), ("rev", 1), ("data", Js.Obj(("status", "done")))), "saved");
            JsObject after = (JsObject)At(StoredList(w.Doc(), id), "entries", row)!;
            Assert.Equal("done", Js.AsString(At(after, "data", "status")));
            Assert.Equal("לבדוק", Js.AsString(At(after, "data", "title")));
            Assert.Equal(2, Js.ToNumber(after.Get("rev")));
            JsObject stale = await h.FailAsync("update_side_list_row", Args(w, ("listId", id), ("rowId", row), ("rev", 1), ("data", Js.Obj(("title", "אחר")))), "conflict");
            Assert.Equal("לבדוק", Js.AsString(At(stale, "conflicts", "0", "current", "data", "title")));
            await h.FailAsync("update_side_list_row", Args(w, ("listId", id), ("rowId", "row_nope0001"), ("rev", 1), ("data", Js.Obj(("title", "x")))), "not-found");
            await h.FailAsync("update_side_list_row", Args(w, ("listId", id), ("rowId", row), ("data", Js.Obj(("title", "x")))), "invalid"); // no rev

            // hide, read with and without hidden rows, restore
            await h.OkAsync("set_side_list_row_hidden", Args(w, ("listId", id), ("rowId", row), ("rev", 2), ("hidden", true)), "saved");
            await h.OkAsync("set_side_list_row_hidden", Args(w, ("listId", id), ("rowId", row), ("rev", 3), ("hidden", true)), "unchanged");
            Assert.Equal(1, ((JsArray)(await ListAsync(w, id)).Get("rows")!).Items.Count(r => !Js.Truthy(Js.Get(r, "hidden"))));
            JsObject plain = (JsObject)((JsArray)(await h.OkAsync("get_side_lists", Args(w))).Get("lists")!)[0];
            Assert.Equal(1, ((JsArray)plain.Get("rows")!).Count);
            await h.OkAsync("set_side_list_row_hidden", Args(w, ("listId", id), ("rowId", row), ("rev", 3), ("hidden", false)), "saved");
            Assert.True(Js.Truthy(RowOf(await ListAsync(w, id), row).Get("counted")));
        }

        [Fact]
        public async Task ATableListKeepsItsSavedColumnsHidden()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject Cols(params JsValue[] c) => Args(w, ("name", "טבלה"), ("type", "list_table"), ("columns", Arr(c)));
            JsObject Text(string label) => Js.Obj(("label", label), ("kind", "text"));
            JsObject noColumns = await h.FailAsync("add_side_list", Args(w, ("name", "טבלה"), ("type", "list_table")), "invalid");
            Assert.Contains("עמודה אחת", Js.AsString(At(noColumns, "problems", "0", "message"))!);
            await h.FailAsync("add_side_list", Args(w, ("name", "טקסט"), ("type", "list_text"), ("columns", Arr(Text("x")))), "invalid");
            await h.FailAsync("add_side_list", Cols(Js.Obj(("label", "x"), ("kind", "nope"))), "invalid");
            await h.FailAsync("add_side_list", Cols(Js.Obj(("label", "x"), ("kind", "select"))), "invalid"); // a select needs an option
            await h.FailAsync("add_side_list", Cols(Js.Obj(("label", ""), ("kind", "text"))), "invalid");
            await h.FailAsync("add_side_list", Cols(Js.Obj(("label", "x"), ("kind", "text"), ("size", 3))), "invalid");
            await h.FailAsync("add_side_list", Cols(Js.Obj(("label", "x"), ("kind", "text"), ("options", Arr()))), "invalid");
            await h.FailAsync("add_side_list", Cols(Js.Obj(("id", "col_dup00001"), ("label", "a"), ("kind", "text")), Js.Obj(("id", "col_dup00001"), ("label", "b"), ("kind", "text"))), "invalid");
            await h.FailAsync("add_side_list", Cols(Js.Obj(("id", "bad"), ("label", "a"), ("kind", "text"))), "invalid");
            await h.FailAsync("add_side_list", Args(w, ("name", "  "), ("type", "list_text")), "invalid");
            await h.FailAsync("add_side_list", Args(w, ("name", "x"), ("type", "list_nope")), "invalid");
            Assert.Null(w.Doc().Get("sideLists") is JsObject m && m.Count > 0 ? m : null);

            string id = await AddListAsync(w, "טבלה", "list_table", ("columns", Arr(Text(" שם "), Js.Obj(("label", "שלב"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "א")), Js.Obj(("label", "ב"))))))));
            JsObject list = await ListAsync(w, id);
            JsArray cols = (JsArray)At(list, "config", "columns")!;
            Assert.Equal(2, cols.Count);
            string nameCol = Js.AsString(Js.Get(cols[0], "id"))!;
            string stageCol = Js.AsString(Js.Get(cols[1], "id"))!;
            Assert.Equal("שם", Js.AsString(Js.Get(cols[0], "label")));
            string optionA = Js.AsString(Js.Get(Js.Get(Js.Get(cols[1], "options"), "0"), "id"))!;
            Assert.StartsWith("opt_", optionA);

            // cells by column id
            JsObject row = await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("cells", Js.Obj((nameCol, "אלפא"), (stageCol, optionA)))))), "saved");
            string rowId = Js.AsString(row.Get("rowId"))!;
            Assert.True(Js.Truthy(At(row, "row", "counted")));
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("cells", Js.Obj(("col_nope0001", "x")))))), "invalid");

            // update columns: leave the select column out, rename the first, add a new one
            JsObject kept = await h.OkAsync("update_side_list", Args(w, ("listId", id), ("rev", 1), ("columns", Arr(Js.Obj(("id", nameCol), ("label", "שם מלא"), ("kind", "text")), Text("הערה")))), "saved");
            JsArray keptHidden = (JsArray)kept.Get("keptHidden")!;
            Assert.Single(keptHidden.Items);
            JsArray now = (JsArray)At(StoredList(w.Doc(), id), "config", "columns")!;
            Assert.Equal(3, now.Count);
            Assert.Equal("שם מלא", Js.AsString(Js.Get(now[0], "label")));
            Assert.True(Js.Truthy(Js.Get(now.Items.First(c => Js.IsString(Js.Get(c, "id"), stageCol)), "hidden")));
            Assert.Equal(2, Js.ToNumber(StoredList(w.Doc(), id).Get("rev")));
            Assert.Equal("אלפא", Js.AsString(At((JsObject)At(StoredList(w.Doc(), id), "entries", rowId)!, "data", "cells", nameCol))); // the saved row still points at it

            // a cell in the now hidden column is refused; a saved column's kind cannot change; a stale rev is a conflict
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("cells", Js.Obj((stageCol, optionA)))))), "invalid");
            JsObject kind = await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 2), ("columns", Arr(Js.Obj(("id", nameCol), ("label", "שם"), ("kind", "number")), Js.Obj(("id", stageCol), ("label", "שלב"), ("kind", "select"), ("hidden", true))))), "invalid");
            Assert.Contains("kind", Js.AsString(At(kind, "problems", "0", "message"))!);
            await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 1), ("name", "x")), "conflict");
            await h.OkAsync("update_side_list", Args(w, ("listId", id), ("rev", 2), ("columns", ((JsArray)At(await ListAsync(w, id), "config", "columns")!))), "unchanged");
            await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 2), ("columns", Arr(Js.Obj(("id", nameCol), ("label", "x"), ("kind", "text"), ("hidden", true))))), "invalid"); // no visible column left
        }

        [Fact]
        public async Task APersonalListBelongsToItsOwnerAlone()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject dry = await h.OkAsync("add_side_list", Args(w, ("name", "שלי"), ("type", "list_text"), ("scope", "personal"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("dirty"));
            await h.FailAsync("add_side_list", Args(w, ("name", "x"), ("type", "list_text"), ("scope", "everyone")), "invalid");
            string mine = await AddListAsync(w, "שלי", "list_text", ("scope", "personal"));
            string shared = await AddListAsync(w, "משותפת", "list_text");
            Assert.Equal(Eli, Js.AsString(StoredList(w.Doc(), mine).Get("owner")));
            Assert.Equal("personal", Js.AsString((await ListAsync(w, mine)).Get("scope")));
            Assert.Equal(2, ((JsArray)(await h.OkAsync("get_side_lists", Args(w))).Get("lists")!).Count);
            JsObject row = await h.OkAsync("add_side_list_row", Args(w, ("listId", mine), ("data", Js.Obj(("text", "סוד")))), "saved");
            Assert.NotNull(row.Get("rowId"));
            await h.OkAsync("update_side_list", Args(w, ("listId", mine), ("rev", 1), ("name", "שלי מאוד")), "saved");
            Assert.Equal(Eli, Js.AsString(StoredList(w.Doc(), mine).Get("owner"))); // a rename writes the owner back unchanged

            // another team member does not see it, count it or write to it
            h.ActAs(Dana);
            JsObject seen = await h.OkAsync("get_side_lists", Args(w));
            Assert.Equal(new[] { shared }, ((JsArray)seen.Get("lists")!).Items.Select(l => Js.AsString(Js.Get(l, "id"))!).ToArray());
            Assert.Equal(0, Js.ToNumber(seen.Get("hiddenLists")));
            await h.FailAsync("get_side_lists", Args(w, ("listId", mine)), "not-found");
            await h.FailAsync("update_side_list", Args(w, ("listId", mine), ("rev", 2), ("name", "x")), "not-found");
            await h.FailAsync("set_side_list_hidden", Args(w, ("listId", mine), ("rev", 2), ("hidden", true)), "not-found");
            await h.FailAsync("add_side_list_row", Args(w, ("listId", mine), ("data", Js.Obj(("text", "x")))), "not-found");
            Assert.Single(((JsArray)At((await h.OkAsync("get_version", Args(w))).Get("version"), "sideLists")!).Items);
            Assert.Equal("שלי מאוד", Js.AsString(StoredList(w.Doc(), mine).Get("name")));
        }

        [Fact]
        public async Task LinkedScreensAreAddedChangedHiddenAndGuarded()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            await h.FailAsync("add_linked_screen", Args(w, ("name", "x"), ("url", "javascript:alert(1)")), "invalid");
            await h.FailAsync("add_linked_screen", Args(w, ("name", "x"), ("url", "M:\\drive\\x")), "invalid");
            await h.FailAsync("add_linked_screen", Args(w, ("name", "x"), ("url", "https://user:pw@host.example/a")), "invalid");
            JsObject badName = await h.FailAsync("add_linked_screen", Args(w, ("name", "  "), ("url", "https://a.example")), "invalid");
            Assert.NotNull(badName);
            await h.FailAsync("add_linked_screen", Args(w, ("name", "x")), "invalid");
            string before = w.Text();
            await h.OkAsync("add_linked_screen", Args(w, ("name", "מערכת"), ("url", "https://a.example/x"), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());

            JsObject added = await h.OkAsync("add_linked_screen", Args(w, ("name", " מערכת "), ("url", " https://a.example/x ")), "saved");
            string id = Js.AsString(added.Get("screenId"))!;
            Assert.Equal(1, Js.ToNumber(added.Get("rev")));
            JsObject stored = (JsObject)((JsObject)w.Doc().Get("linkedScreens")!).Get(id)!;
            Assert.Equal("מערכת", Js.AsString(stored.Get("name")));
            Assert.Equal("https://a.example/x", Js.AsString(stored.Get("url")));
            Assert.Equal(10, Js.ToNumber(stored.Get("order")));
            Assert.False(Js.Truthy(stored.Get("hidden")));
            string second = Js.AsString((await h.OkAsync("add_linked_screen", Args(w, ("name", "עוד"), ("url", "http://b.example")), "saved")).Get("screenId"))!;
            Assert.Equal(20, Js.ToNumber(((JsObject)((JsObject)w.Doc().Get("linkedScreens")!).Get(second)!).Get("order")));

            // update: rev, unchanged, conflict, bad address, nothing given
            await h.OkAsync("update_linked_screen", Args(w, ("screenId", id), ("rev", 1), ("url", "https://c.example")), "saved");
            await h.OkAsync("update_linked_screen", Args(w, ("screenId", id), ("rev", 2), ("url", "https://c.example"), ("name", "מערכת")), "unchanged");
            JsObject stale = await h.FailAsync("update_linked_screen", Args(w, ("screenId", id), ("rev", 1), ("name", "אחר")), "conflict");
            Assert.Equal("https://c.example", Js.AsString(At(stale, "conflicts", "0", "current", "url")));
            await h.FailAsync("update_linked_screen", Args(w, ("screenId", id), ("rev", 2), ("url", "ftp://c.example")), "invalid");
            await h.FailAsync("update_linked_screen", Args(w, ("screenId", id), ("rev", 2)), "invalid");
            await h.FailAsync("update_linked_screen", Args(w, ("screenId", "scr_nope0001"), ("rev", 1), ("name", "x")), "not-found");

            // hide / restore; hidden ones only on request; a hidden screen can still be edited
            await h.OkAsync("set_linked_screen_hidden", Args(w, ("screenId", id), ("rev", 2), ("hidden", true)), "saved");
            await h.OkAsync("set_linked_screen_hidden", Args(w, ("screenId", id), ("rev", 3), ("hidden", true)), "unchanged");
            JsObject visible = await h.OkAsync("get_linked_screens", Args(w));
            Assert.Equal(new[] { second }, ((JsArray)visible.Get("screens")!).Items.Select(s => Js.AsString(Js.Get(s, "id"))!).ToArray());
            Assert.Equal(1, Js.ToNumber(visible.Get("hiddenScreens")));
            Assert.Equal(2, ((JsArray)(await h.OkAsync("get_linked_screens", Args(w, ("includeHidden", true)))).Get("screens")!).Count);
            Assert.Single(((JsArray)At((await h.OkAsync("get_version", Args(w))).Get("version"), "linkedScreens")!).Items);
            await h.OkAsync("update_linked_screen", Args(w, ("screenId", id), ("rev", 3), ("name", "ישן")), "saved");
            await h.OkAsync("set_linked_screen_hidden", Args(w, ("screenId", id), ("rev", 4), ("hidden", false)), "saved");
            Assert.Equal(2, ((JsArray)(await h.OkAsync("get_linked_screens", Args(w))).Get("screens")!).Count);
        }

        [Fact]
        public async Task TheAuthorizerDecidesWhoWritesTheNotebook()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string id = await AddListAsync(w, "משותפת", "list_text");
            Grant(h, "version.view");
            string before = w.Text();

            // a user who is neither on the team nor a manager may not write lists or rows, not even as a dry run
            h.ActAs(Noa);
            await h.FailAsync("add_side_list", Args(w, ("name", "x"), ("type", "list_text")), "forbidden");
            await h.FailAsync("add_side_list", Args(w, ("name", "x"), ("type", "list_text"), ("dry_run", true)), "forbidden");
            await h.FailAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("text", "x")))), "forbidden");
            await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 1), ("name", "x")), "forbidden");
            await h.FailAsync("set_side_list_hidden", Args(w, ("listId", id), ("rev", 1), ("hidden", true)), "forbidden");
            await h.FailAsync("add_linked_screen", Args(w, ("name", "x"), ("url", "https://a.example")), "forbidden");
            Assert.Equal(before, w.Text());
            JsObject read = await h.OkAsync("get_side_lists", Args(w)); // reading is open
            Assert.Single(((JsArray)read.Get("lists")!).Items);

            // a team member writes lists and rows; screens need version.screens.edit
            h.ActAs(Eli);
            JsObject refused = await h.FailAsync("add_linked_screen", Args(w, ("name", "x"), ("url", "https://a.example")), "forbidden");
            Assert.NotNull(refused.Get("verdict"));
            await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("text", "של חבר")))), "saved");
            Grant(h, "version.view", "version.screens.edit");
            h.ActAs(Dana);
            await h.OkAsync("add_linked_screen", Args(w, ("name", "מערכת"), ("url", "https://a.example")), "saved");
        }

        [Fact]
        public async Task ALostRaceIsAConflictAndTwoRowAddsBothLand()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            string id = await AddListAsync(w, "משותפת", "list_text");

            h.ActAsRacing(Eli, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Dana, "update_side_list", Args(w, ("listId", id), ("rev", 1), ("name", "של דנה"), ("note", "race")), 91);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            JsObject lost = await h.FailAsync("update_side_list", Args(w, ("listId", id), ("rev", 1), ("name", "של אלי")), "conflict");
            Assert.NotNull(lost.Get("conflicts"));
            Assert.Equal("של דנה", Js.AsString(StoredList(w.Doc(), id).Get("name")));

            // two agents adding a row at the same moment never conflict
            bool raced = false;
            h.ActAsRacing(Eli, async (method, body) =>
            {
                if (method != "save" || raced) return;
                raced = true;
                JsObject other = await h.AsAnotherAsync(Dana, "add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("text", "של דנה")))), 92);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            await h.OkAsync("add_side_list_row", Args(w, ("listId", id), ("data", Js.Obj(("text", "של אלי")))), "saved");
            Assert.Equal(2, ((JsObject)StoredList(w.Doc(), id).Get("entries")!).Count);
        }
    }
}
