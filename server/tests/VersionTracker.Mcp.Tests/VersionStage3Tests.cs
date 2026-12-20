// The stage-3 tools against the real API over a temp folder (docs/MCP_STAGE3_PLAN.md): get_field, set_field_value (the 12 types, payload refusals, warnings, rev conflicts, needs-note, dry_run), set_checklist_item, set_not_relevant, set_no_content, the list-row tools, set_approval and set_vote (applyDecision refusals with enforcement off, the authorizer with it on), the dependency block lock, and the two facts the plan left unconfirmed.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class VersionStage3Tests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;
        private const string Noa = Stage3World.Noa;

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        private static JsObject Args(Stage3World w, string key, params (string, JsValue?)[] more)
        {
            JsObject a = Js.Obj(("file", w.File), ("fieldId", w.Id(key)));
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        private static JsObject Val(params (string, JsValue?)[] data) => Js.Obj(data);

        private static void EnforceOn(McpHost h) =>
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray())), McpHost.Dana, McpHost.T0)), ("positionRoles", new JsObject()), ("memberships", new JsObject())));

        private static bool HasWarning(JsObject r, string part) => ((JsArray)(r.Get("warnings") ?? new JsArray())).Items.Any(x => Js.AsString(x)!.Contains(part));

        [Fact]
        public async Task GetFieldShowsTheFieldAndItsRevs()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject f = await w.FieldAsync("text");
            Assert.Equal("text", Js.AsString(f.Get("type")));
            Assert.Equal("ענף", Js.AsString(f.Get("label")));
            Assert.Contains("set_field_value", ((JsArray)At(f, "write", "tools")!).Items.Select(x => Js.AsString(x)));
            Assert.True(Js.Truthy(At(f, "state", "iAmPerformer")));
            Assert.False(Js.Truthy(At(f, "state", "complete")));
            JsObject check = await w.FieldAsync("check");
            Assert.Equal(3, ((JsArray)check.Get("checklist")!).Count); // the hidden entry is listed with hidden:true
            JsObject withHistory = await w.FieldAsync("text", true);
            Assert.NotNull(At(withHistory, "value", "history"));
            Assert.Null(At(f, "value", "history"));
            await h.FailAsync("get_field", Args(w, "hiddenText"), "not-found");
            await h.FailAsync("get_field", Js.Obj(("file", w.File), ("fieldId", "itm_nope0001")), "not-found");
        }

        [Fact]
        public async Task NeverWrittenValueHasRev1AndEntriesHaveNone()
        {
            // plan fact 1: a never-written value element has rev 1; only entries (checklist items, slots, rows) have none
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            Assert.Equal(1, Js.ToNumber(await w.ValueRevAsync("text")));
            JsObject check = await w.FieldAsync("check");
            Assert.All(((JsArray)check.Get("checklist")!).Items, e => Assert.Equal(JsNull.Instance, Js.Get(e, "rev") ?? JsNull.Instance));
            JsObject gate = await w.FieldAsync("gonogo");
            Assert.All(((JsArray)gate.Get("slots")!).Items, e => Assert.Equal(JsNull.Instance, Js.Get(e, "rev") ?? JsNull.Instance));
        }

        [Fact]
        public async Task SetsEverySingleValueType()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            string prod = await w.OptionAsync("select", "ייצור");
            string north = await w.OptionAsync("multiselect", "צפון"), south = await w.OptionAsync("multiselect", "דרום");
            (string, JsObject)[] cases =
            {
                ("task", Val(("done", true))), ("status", Val(("status", "done"))), ("text", Val(("text", "ABC"))), ("textarea", Val(("text", "שורה"))),
                ("number", Val(("number", 5))), ("date", Val(("date", "2026-12-24"))), ("datetime", Val(("datetime", "2026-12-24T10:30"))),
                ("select", Val(("selected", prod))), ("multiselect", Val(("selected", Js.StringArray(new[] { north, south })))),
                ("person", Val(("userId", Dana))), ("link", Val(("url", "https://example.com/a"), ("label", "דף"))),
                ("results", Val(("passed", 8), ("failed", 1), ("blocked", 0), ("total", 9)))
            };
            foreach ((string key, JsObject value) in cases)
            {
                JsObject r = await w.SetAsync(key, value);
                Assert.Equal("saved", Js.AsString(r.Get("status")));
                JsObject f = await w.FieldAsync(key);
                Assert.Equal(2, Js.ToNumber(At(f, "value", "rev")));
                foreach (string k in value.Keys) Assert.Equal(JsonWriter.Stringify(value.Get(k)!), JsonWriter.Stringify(At(f, "value", "data", k)!));
                Assert.True(Js.Truthy(At(f, "state", "complete")), key);
            }
            Assert.Equal(Eli, Js.AsString(At(w.ValueEl("text"), "by", "id")));
        }

        [Fact]
        public async Task RefusesBadPayloadsAndWritesNothing()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            string before = w.Text();
            (string, JsObject)[] bad =
            {
                ("task", Val(("done", "yes"))), ("status", Val(("status", "nope"))), ("text", Val(("number", 1))), ("text", new JsObject()),
                ("number", Val(("number", "x"))), ("date", Val(("date", "24/12/2026"))), ("date", Val(("date", "2026-02-30"))), ("datetime", Val(("datetime", "2026-12-24T25:00"))),
                ("select", Val(("selected", "opt_nope0001"))), ("multiselect", Val(("selected", "x"))), ("person", Val(("userId", "usr_nobody01"))),
                ("person", Val(("userId", Eli))), // Eli is not qa (the field's role)
                ("link", Val(("url", 5))), ("results", Val(("passed", -1)))
            };
            foreach ((string key, JsObject value) in bad)
            {
                JsObject r = await w.SetAsync(key, value, "invalid");
                Assert.False(string.IsNullOrEmpty(Js.AsString(r.Get("message"))), key);
            }
            await h.FailAsync("set_field_value", Js.Obj(("file", w.File), ("fieldId", w.Id("check")), ("rev", 1), ("value", Val(("done", true)))), "invalid"); // not a single-value type
            await h.FailAsync("set_field_value", Js.Obj(("file", w.File), ("fieldId", w.Id("head")), ("rev", 1), ("value", Val(("text", "x")))), "invalid"); // display only
            await h.FailAsync("set_field_value", Js.Obj(("file", w.File), ("fieldId", w.Id("hiddenText")), ("rev", 1), ("value", Val(("text", "X")))), "not-found");
            Assert.Equal(before, w.Text());
        }

        [Fact]
        public async Task ARangeProblemIsSavedWithAWarning()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject r = await w.SetAsync("number", Val(("number", 99)));
            Assert.True(((JsArray)r.Get("warnings")!).Count > 0);
            Assert.False(Js.Truthy(At(r, "state", "complete")));
            JsObject text = await w.SetAsync("text", Val(("text", "abc"))); // the pattern wants capitals
            Assert.True(((JsArray)text.Get("warnings")!).Count > 0);
            JsObject results = await w.SetAsync("results", Val(("passed", 1), ("failed", 5), ("blocked", 0), ("total", 3)));
            Assert.True(HasWarning(results, "total") || HasWarning(results, "failed"));
            Assert.Equal(99, Js.ToNumber(At(w.ValueEl("number"), "data", "number")));
        }

        [Fact]
        public async Task NullClearsAKeyAndAnUnchangedWriteSaysSo()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            await w.SetAsync("text", Val(("text", "ABC")));
            JsObject same = await w.SetAsync("text", Val(("text", "ABC")), "unchanged");
            Assert.Equal("unchanged", Js.AsString(same.Get("status")));
            await w.SetAsync("text", Val(("text", JsNull.Instance)));
            Assert.False(Js.Truthy(At(await w.FieldAsync("text"), "state", "complete")));
        }

        [Fact]
        public async Task DryRunWritesNothing()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            string before = w.Text();
            JsObject r = await w.SetAsync("text", Val(("text", "ABC")), "dry-run", Js.Obj(("dry_run", true)));
            Assert.Equal("dry-run", Js.AsString(r.Get("status")));
            Assert.Equal(before, w.Text());
        }

        [Fact]
        public async Task AStaleRevIsAConflictWithTheCurrentContent()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            await w.SetAsync("text", Val(("text", "ABC")));
            JsObject r = await h.FailAsync("set_field_value", Args(w, "text", ("rev", 1), ("value", Val(("text", "XYZ")))), "conflict");
            Assert.Equal(1, Js.ToNumber(At(r, "conflicts", "0", "yourRev")));
            Assert.Equal(2, Js.ToNumber(At(r, "conflicts", "0", "currentRev")));
            Assert.Equal("ABC", Js.AsString(At(w.ValueEl("text"), "data", "text")));
            await h.FailAsync("set_field_value", Args(w, "text", ("value", Val(("text", "XYZ")))), "invalid"); // rev is required
            await h.FailAsync("set_field_value", Args(w, "text", ("rev", 0), ("value", Val(("text", "XYZ")))), "invalid");
        }

        [Fact]
        public async Task OverridingAnotherUsersValueNeedsANote()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            await w.SetAsync("text", Val(("text", "ABC")));
            h.ActAs(Noa);
            JsObject r = await w.SetAsync("text", Val(("text", "XYZ")), "needs-note");
            Assert.NotNull(r.Get("overriding"));
            JsObject ok = await w.SetAsync("text", Val(("text", "XYZ")), "saved", Js.Obj(("note", "תיקון")));
            Assert.Equal("תיקון", Js.AsString(At(ok, "field", "note") ?? At(w.ValueEl("text"), "note")) ?? Js.AsString(At(w.ValueEl("text"), "note")));
            Assert.Equal("XYZ", Js.AsString(At(w.ValueEl("text"), "data", "text")));
        }

        [Fact]
        public async Task ChecklistItemsKeepTheirOwnRevs()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject f = await w.FieldAsync("check");
            JsValue first = ((JsArray)f.Get("checklist")!).Items.First(e => !Js.Truthy(Js.Get(e, "hidden")));
            string id = Js.AsString(Js.Get(first, "entryId"))!;
            JsObject r = await h.OkAsync("set_checklist_item", Args(w, "check", ("entryId", id), ("checked", true), ("rev", JsNull.Instance)), "saved");
            Assert.Equal(1, Js.ToNumber(r.Get("rev")));
            await h.FailAsync("set_checklist_item", Args(w, "check", ("entryId", id), ("checked", false), ("rev", JsNull.Instance)), "conflict");
            await h.OkAsync("set_checklist_item", Args(w, "check", ("entryId", id), ("checked", false), ("rev", 1)), "saved");
            await h.FailAsync("set_checklist_item", Args(w, "check", ("entryId", "ent_nope0001"), ("checked", true), ("rev", JsNull.Instance)), "invalid");
            JsValue hidden = ((JsArray)f.Get("checklist")!).Items.First(e => Js.Truthy(Js.Get(e, "hidden")));
            await h.FailAsync("set_checklist_item", Args(w, "check", ("entryId", Js.AsString(Js.Get(hidden, "entryId"))!), ("checked", true), ("rev", JsNull.Instance)), "invalid");
            // all visible items ticked completes the field
            foreach (JsValue e in ((JsArray)f.Get("checklist")!).Items.Where(e => !Js.Truthy(Js.Get(e, "hidden"))))
            {
                string entry = Js.AsString(Js.Get(e, "entryId"))!;
                JsValue current = ((JsArray)(await w.FieldAsync("check")).Get("checklist")!).Items.First(x => Js.IsString(Js.Get(x, "entryId"), entry));
                await h.OkAsync("set_checklist_item", Args(w, "check", ("entryId", entry), ("checked", true), ("rev", Js.Get(current, "rev") ?? JsNull.Instance)), "saved");
            }
            Assert.True(Js.Truthy(At(await w.FieldAsync("check"), "state", "complete")));
        }

        [Fact]
        public async Task NotRelevantNeedsAReasonAndKeepsTheValue()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            await w.SetAsync("na", Val(("text", "יש ערך")));
            JsValue rev = await w.ValueRevAsync("na");
            await h.FailAsync("set_not_relevant", Args(w, "na", ("rev", rev), ("reason", "  ")), "invalid");
            JsObject r = await h.OkAsync("set_not_relevant", Args(w, "na", ("rev", rev), ("reason", "לא צריך")), "saved");
            Assert.True(HasWarning(r, "value"));
            JsObject f = await w.FieldAsync("na");
            Assert.True(Js.Truthy(At(f, "state", "notRelevant")));
            Assert.Equal("יש ערך", Js.AsString(At(f, "value", "data", "text")));
            await h.OkAsync("set_not_relevant", Args(w, "na", ("rev", await w.ValueRevAsync("na")), ("clear", true)), "saved");
            Assert.False(Js.Truthy(At(await w.FieldAsync("na"), "state", "notRelevant")));
            // a field that does not allow it, and a slotted one
            await h.FailAsync("set_not_relevant", Args(w, "text", ("rev", await w.ValueRevAsync("text")), ("reason", "x")), "invalid");
            await h.FailAsync("set_not_relevant", Args(w, "gonogo", ("rev", await w.ValueRevAsync("gonogo")), ("reason", "x")), "invalid");
        }

        [Fact]
        public async Task NoContentOnAListAndClearedByAddingARow()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            await h.OkAsync("set_no_content", Args(w, "kv", ("rev", await w.ValueRevAsync("kv")), ("reason", "אין")), "saved");
            Assert.True(Js.Truthy(At(await w.FieldAsync("kv"), "state", "complete")));
            await h.FailAsync("set_no_content", Args(w, "tasks", ("rev", await w.ValueRevAsync("tasks")), ("reason", "אין")), "invalid"); // the list does not allow it
            await h.FailAsync("set_no_content", Args(w, "kv", ("rev", await w.ValueRevAsync("kv")), ("reason", "")), "invalid");
            JsObject added = await h.OkAsync("add_list_row", Args(w, "kv", ("data", Val(("key", "a"), ("value", "b")))), "saved");
            Assert.True(Js.Truthy(added.Get("clearedNoContent")));
            Assert.False(Js.Truthy(At(await w.FieldAsync("kv"), "value", "noContent")));
            // now the list has a row, so the mark is refused
            await h.FailAsync("set_no_content", Args(w, "kv", ("rev", await w.ValueRevAsync("kv")), ("reason", "אין")), "invalid");
        }

        [Fact]
        public async Task ListRowsAddUpdateHideAndRestore()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject a = await h.OkAsync("add_list_row", Args(w, "tasks", ("data", Val(("title", "משימה א"), ("assignee", Eli), ("status", "open")))), "saved");
            string row = Js.AsString(a.Get("rowId"))!;
            Assert.StartsWith("row_", row);
            JsObject b = await h.OkAsync("add_list_row", Args(w, "tasks", ("data", Val(("title", "משימה ב")))), "saved"); // a second add needs no rev
            Assert.NotEqual(row, Js.AsString(b.Get("rowId")));
            JsObject f = await w.FieldAsync("tasks");
            JsValue r1 = ((JsArray)f.Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), row));
            Assert.Equal("open", Js.AsString(At(r1, "data", "status")));
            Assert.Equal(1, Js.ToNumber(Js.Get(r1, "rev")));
            JsObject u = await h.OkAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 1), ("data", Val(("status", "done")))), "saved");
            Assert.Equal(2, Js.ToNumber(u.Get("rev")));
            JsValue after = ((JsArray)(await w.FieldAsync("tasks")).Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), row));
            Assert.Equal("done", Js.AsString(At(after, "data", "status")));
            Assert.Equal("משימה א", Js.AsString(At(after, "data", "title"))); // only the sent keys changed
            await h.FailAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 1), ("data", Val(("title", "x")))), "conflict");
            await h.FailAsync("update_list_row", Args(w, "tasks", ("rowId", "row_nope0001"), ("rev", JsNull.Instance), ("data", Val(("title", "x")))), "not-found");
            await h.FailAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 2), ("data", Val(("nope", "x")))), "invalid");
            await h.FailAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 2), ("data", Val(("status", "bogus")))), "invalid");
            await h.FailAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 2), ("data", Val(("assignee", "usr_nobody01")))), "invalid");
            await h.FailAsync("add_list_row", Args(w, "tasks", ("data", new JsObject())), "invalid");
            await h.FailAsync("add_list_row", Args(w, "text", ("data", Val(("title", "x")))), "invalid"); // not a list
            await h.OkAsync("set_list_row_hidden", Args(w, "tasks", ("rowId", row), ("rev", 2), ("hidden", true)), "saved");
            JsValue hiddenRow = ((JsArray)(await w.FieldAsync("tasks")).Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), row));
            Assert.True(Js.Truthy(Js.Get(hiddenRow, "hidden")));
            Assert.False(Js.Truthy(Js.Get(hiddenRow, "counted")));
            await h.OkAsync("set_list_row_hidden", Args(w, "tasks", ("rowId", row), ("rev", 3), ("hidden", false)), "saved");
        }

        [Fact]
        public async Task TwoAddsDoNotConflictButTwoEditsOfOneRowDo()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            string row = Js.AsString((await h.AsAnotherAsync(Eli, "add_list_row", Args(w, "tasks", ("data", Val(("title", "א")))), 5)).Get("rowId"))!;
            // another writer adds a row between this agent's read and its save: both rows survive
            h.ActAsRacing(Eli, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Dana, "add_list_row", Args(w, "tasks", ("data", Val(("title", "מישהו אחר")))), 99);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            string mine = Js.AsString((await h.OkAsync("add_list_row", Args(w, "tasks", ("data", Val(("title", "שלי")))), "saved")).Get("rowId"))!;
            JsArray rows = (JsArray)(await w.FieldAsync("tasks")).Get("rows")!;
            Assert.Equal(3, rows.Count);
            Assert.Contains(rows.Items, x => Js.IsString(Js.Get(x, "rowId"), mine));
            // two edits of the same row from the same read: the second one is a conflict
            h.ActAs(Eli);
            await h.OkAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 1), ("data", Val(("title", "ב")))), "saved");
            await h.FailAsync("update_list_row", Args(w, "tasks", ("rowId", row), ("rev", 1), ("data", Val(("title", "ג")))), "conflict");
        }

        [Fact]
        public async Task TableRowsTakeCellsByColumnId()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject f = await w.FieldAsync("table");
            JsArray cols = (JsArray)f.Get("columns")!;
            string name = Js.AsString(Js.Get(cols[0], "key"))!, qty = Js.AsString(Js.Get(cols[1], "key"))!;
            JsObject a = await h.OkAsync("add_list_row", Args(w, "table", ("data", Val(("cells", Val((name, "x"), (qty, 3)))))), "saved");
            string row = Js.AsString(a.Get("rowId"))!;
            await h.FailAsync("add_list_row", Args(w, "table", ("data", Val((name, "x")))), "invalid"); // cells are required
            await h.FailAsync("add_list_row", Args(w, "table", ("data", Val(("cells", Val(("col_nope0001", "x")))))), "invalid");
            await h.OkAsync("update_list_row", Args(w, "table", ("rowId", row), ("rev", 1), ("data", Val(("cells", Val((qty, JsNull.Instance)))))), "saved");
            JsValue after = ((JsArray)(await w.FieldAsync("table")).Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), row));
            Assert.Equal("x", Js.AsString(At(after, "data", "cells", name)));
            Assert.Null(At(after, "data", "cells", qty));
        }

        [Fact]
        public async Task RunbookDoneFillsTheActualTime()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject a = await h.OkAsync("add_list_row", Args(w, "runbook", ("data", Val(("step", "פריסה")))), "saved");
            string row = Js.AsString(a.Get("rowId"))!;
            JsValue first = ((JsArray)(await w.FieldAsync("runbook")).Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), row));
            Assert.Equal(1, Js.ToNumber(At(first, "data", "seq")));
            await h.OkAsync("update_list_row", Args(w, "runbook", ("rowId", row), ("rev", 1), ("data", Val(("done", true)))), "saved");
            JsValue done = ((JsArray)(await w.FieldAsync("runbook")).Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), row));
            Assert.Matches(@"^\d{4}-\d\d-\d\dT\d\d:\d\d$", Js.AsString(At(done, "data", "actualTime")) ?? "");
            JsObject b = await h.OkAsync("add_list_row", Args(w, "runbook", ("data", Val(("step", "אחרי")))), "saved");
            JsValue second = ((JsArray)(await w.FieldAsync("runbook")).Get("rows")!).Items.First(x => Js.IsString(Js.Get(x, "rowId"), Js.AsString(b.Get("rowId"))!));
            Assert.Equal(2, Js.ToNumber(At(second, "data", "seq")));
        }

        [Fact]
        public async Task ApprovalOfOnePositionDecidesAndUndoes()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject f = await w.FieldAsync("approve");
            await h.FailAsync("set_approval", Args(w, "approve", ("decision", "rejected"), ("rev", At(f, "value", "rev"))), "invalid"); // the field wants a comment to reject
            JsObject r = await h.OkAsync("set_approval", Args(w, "approve", ("decision", "approved"), ("comment", "תקין"), ("rev", At(f, "value", "rev"))), "saved");
            Assert.True(Js.Truthy(r.Get("recorded")));
            Assert.True(Js.Truthy(At(await w.FieldAsync("approve"), "state", "complete")));
            JsObject undone = await h.OkAsync("set_approval", Args(w, "approve", ("decision", "pending"), ("rev", await w.ValueRevAsync("approve"))), "saved");
            Assert.True(Js.Truthy(undone.Get("undone")));
            Assert.Equal("", Js.AsString(At(await w.FieldAsync("approve"), "decision", "comment")));
            await h.OkAsync("set_approval", Args(w, "approve", ("decision", "rejected"), ("comment", "יש בעיה"), ("rev", await w.ValueRevAsync("approve"))), "saved");
            Assert.True(Js.Truthy(At(await w.FieldAsync("approve"), "state", "blocked")));
        }

        [Fact]
        public async Task ApprovalRefusesAUserWhoIsNotOnThePositionEvenWithEnforcementOff()
        {
            Stage3World w = await Stage3World.CreateAsync(Eli); // Eli is dev; the approval is qa only
            await using McpHost h = w.H;
            JsObject r = await h.FailAsync("set_approval", Args(w, "approve", ("decision", "approved"), ("rev", await w.ValueRevAsync("approve"))), "forbidden");
            Assert.False(string.IsNullOrEmpty(Js.AsString(r.Get("message"))));
            await h.FailAsync("set_approval", Args(w, "text", ("decision", "approved"), ("rev", 1)), "invalid"); // not an approval
        }

        [Fact]
        public async Task ApprovalOfAllNeedsEverySlotAndGoNoGoVotesPerPosition()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject f = await w.FieldAsync("approveAll");
            Assert.Equal(2, ((JsArray)f.Get("slots")!).Count);
            await h.FailAsync("set_approval", Args(w, "approveAll", ("decision", "approved"), ("rev", JsNull.Instance)), "invalid"); // positionId is required
            await h.OkAsync("set_approval", Args(w, "approveAll", ("decision", "approved"), ("positionId", "qa"), ("rev", JsNull.Instance)), "saved");
            await h.FailAsync("set_approval", Args(w, "approveAll", ("decision", "approved"), ("positionId", "dev"), ("rev", JsNull.Instance)), "forbidden"); // Dana is not on dev
            Assert.False(Js.Truthy(At(await w.FieldAsync("approveAll"), "state", "complete")));
            h.ActAs(Eli);
            await h.OkAsync("set_approval", Args(w, "approveAll", ("decision", "approved"), ("positionId", "dev"), ("rev", JsNull.Instance)), "saved");
            Assert.True(Js.Truthy(At(await w.FieldAsync("approveAll"), "state", "complete")));
            await h.FailAsync("set_approval", Args(w, "approveAll", ("decision", "pending"), ("positionId", "ops"), ("rev", JsNull.Instance)), "invalid"); // not a slot
            // go / no-go
            await h.OkAsync("set_vote", Args(w, "gonogo", ("positionId", "dev"), ("vote", "go"), ("rev", JsNull.Instance)), "saved");
            await h.FailAsync("set_vote", Args(w, "gonogo", ("positionId", "dev"), ("vote", "no_go"), ("rev", JsNull.Instance)), "conflict");
            await h.FailAsync("set_vote", Args(w, "gonogo", ("positionId", "qa"), ("vote", "go"), ("rev", JsNull.Instance)), "forbidden");
            await h.OkAsync("set_vote", Args(w, "gonogo", ("positionId", "dev"), ("vote", "pending"), ("rev", 1)), "saved");
            await h.FailAsync("set_vote", Args(w, "gonogo", ("positionId", "dev"), ("vote", "maybe"), ("rev", 2)), "invalid");
        }

        [Fact]
        public async Task AnUnstaffedPositionCannotDecide()
        {
            Stage3World w = await Stage3World.CreateAsync(Eli);
            await using McpHost h = w.H;
            await h.OkAsync("unassign_team", Js.Obj(("file", w.File), ("positionId", "qa"), ("userId", Dana), ("note", "הסרה")), "saved");
            JsObject r = await h.FailAsync("set_vote", Args(w, "gonogo", ("positionId", "qa"), ("vote", "go"), ("rev", JsNull.Instance)), "forbidden");
            Assert.False(string.IsNullOrEmpty(Js.AsString(r.Get("message"))));
        }

        [Fact]
        public async Task ABlockDependencyLocksTheFieldUntilItIsDone()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            string before = w.Text();
            JsObject r = await w.SetAsync("gate", Val(("text", "x")), "locked");
            Assert.NotNull(r.Get("blocks"));
            await w.SetAsync("gate", Val(("text", "x")), "locked", Js.Obj(("dry_run", true)));
            Assert.Equal(before, w.Text());
            Assert.True(Js.Truthy(At(await w.FieldAsync("gate"), "state", "locked")));
            JsObject warned = await w.SetAsync("warned", Val(("text", "x")));
            Assert.True(HasWarning(warned, "depend") || HasWarning(warned, "אחרי") || ((JsArray)warned.Get("warnings")!).Count > 0);
            await w.SetAsync("task", Val(("done", true)));
            await w.SetAsync("gate", Val(("text", "x")));
        }

        [Fact]
        public async Task WritingWorksInAReleasedVersion()
        {
            // plan fact 2: no lifecycle lock on field writes
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            JsObject doc = w.Doc();
            ((JsObject)((JsObject)doc.Get("meta")!).Get("status")!).Set("value", "released");
            h.WriteFile("versions/" + w.File, doc);
            JsObject r = await w.SetAsync("text", Val(("text", "ABC")));
            Assert.Equal("saved", Js.AsString(r.Get("status")));
        }

        [Fact]
        public async Task TheAuthorizerIsTheOnlyPermissionCheckForOrdinaryFields()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana); // Dana is qa; the text field belongs to dev
            await using McpHost h = w.H;
            JsObject on = await w.SetAsync("text", Val(("text", "ABC"))); // enforcement off: allowed
            Assert.Equal("saved", Js.AsString(on.Get("status")));
            EnforceOn(h);
            JsObject r = await w.SetAsync("text", Val(("text", "XYZ")), "forbidden");
            Assert.False(string.IsNullOrEmpty(Js.AsString(r.Get("message"))));
            Assert.Equal("ABC", Js.AsString(At(w.ValueEl("text"), "data", "text")));
        }
    }
}
