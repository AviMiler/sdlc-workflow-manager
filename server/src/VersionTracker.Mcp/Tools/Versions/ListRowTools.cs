// add_list_row, update_list_row, set_list_row_hidden (docs/MCP_STAGE3_PLAN.md §2): the rows of a dynamic list field, each its own element, written as the page's list widget writes them: a new row goes last (order = largest + 10) without touching the field's value (so two agents adding rows never conflict), a row edit replaces the whole row content with the sent cells merged in, and "removing" a row hides it (nothing is deleted). Cells are named by the list type's column keys, a table's by column id. Adding a row to a list marked "no content" clears the mark in the same save, as the page does after its confirmation. A runbook step sent done without an actual time gets the local time of the machine that runs this server.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The list row tools.</summary>
    public static class ListRowTools
    {
        internal const string DataHelp = "data = cells by the list type's columns: list_checklist {label, checked} · list_links {url, label} · list_text {text} · list_tasks {title, assignee (user id), dueDate (YYYY-MM-DD), status: open|in_progress|done} · list_runbook {seq, step, performer (user id), plannedTime and actualTime (local YYYY-MM-DDTHH:mm), done, rollback} · list_kv {key, value} · list_risks {description, severity: low|medium|high, owner (user id), status: open|closed} · list_table {cells: {<column id>: value}} with the column ids and kinds from get_field columns (text string, number, date YYYY-MM-DD, select option id, person user id, link {url, label}). A cell sent as null is cleared. Hidden columns and hidden options are not accepted.";

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_list_row", "Add list row",
                "Add a row at the end of a dynamic list field (list_table, list_checklist, list_links, list_text, list_tasks, list_runbook, list_kv, list_risks). No rev: adding never conflicts with another agent's add. " + DataHelp
                + " A row without its main content (the first column, or any visible table cell) is saved but does not count (counted:false in the result). If the list is marked 'no content' the mark is cleared in the same save (reported as clearedNoContent). Returns rowId and its rev.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("data", Schema.AnyObject("The row's cells (see the tool description)")) }, Schema.WriteCommon()), "file", "fieldId", "data"), false, false, AddAsync),
            new ToolSpec("update_list_row", "Edit list row",
                "Change cells of an existing row: only the keys you send change, the others stay (null clears a cell). " + DataHelp + " rev = the row's rev from get_field (rows[].rev).",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("rowId", Schema.Str("The row id row_xxxxxxxx (get_field rows)")), ("rev", FieldSchema.EntryRev("the row")), ("data", Schema.AnyObject("The cells to change")) }, Schema.WriteCommon()), "file", "fieldId", "rowId", "rev", "data"), false, false, UpdateAsync),
            new ToolSpec("set_list_row_hidden", "Hide or restore list row",
                "Remove a row from the list by hiding it (nothing is deleted), or restore a hidden row (hidden: false). A hidden row no longer counts. rev = the row's rev from get_field.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("rowId", Schema.Str("The row id row_xxxxxxxx")), ("rev", FieldSchema.EntryRev("the row")), ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "file", "fieldId", "rowId", "rev", "hidden"), false, false, HideAsync)
        };

        private static FieldTarget FindList(JsObject doc, string fieldId)
        {
            FieldTarget t = FieldAccess.Find(doc, fieldId);
            if (!ListRows.IsList(new JsString(t.Type))) throw ToolFailure.Invalid("The field " + fieldId + " is a " + t.Type + ", not a dynamic list");
            return t;
        }

        internal static JsObject Problems(string what, RowEdits edits) =>
            Js.Obj(("problems", new JsArray(edits.Problems.Select(x => (JsValue)x.ToJs()))), ("hint", what));

        private static JsObject RowSummary(string rowId, FieldTarget t, JsValue content, bool counted) =>
            Js.Obj(("rowId", rowId), ("hidden", Js.Get(content, "hidden")), ("order", Js.Get(content, "order")), ("data", Js.Get(content, "data")), ("counted", counted));

        private static bool Counted(FieldTarget t, JsValue? data) => Counted(t.Type, t.Config, data);

        internal static bool Counted(string type, JsValue config, JsValue? data)
        {
            try
            {
                return ListRows.IsCounted(type, config, data);
            }
            catch (UncertainRuleException)
            {
                return false;
            }
        }

        private static async Task<JsObject> AddAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            JsObject data = ctx.Args.OptionalObject("data") ?? throw ToolFailure.Invalid("'data' is required (an object of cells)");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FindList(session.Base, fieldId);
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                RowEdits edits = RowPayload.EditsFor(t.Type, t.Config, data, null, users);
                if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The row is not valid for a " + t.Type + " field; nothing was written.", Problems(DataHelp, edits));
                foreach (string w in edits.Warnings) warnings.Add(w);
                NewRowResult row = ListRowOps.NewRow(t.Type, t.Config, t.Entries, ctx.Rng);
                string nowLocal = ListRowOps.LocalNow(ctx.Now());
                JsValue rowData = Js.Get(row.Content, "data")!;
                foreach (RowEdit e in edits.Edits) rowData = ListRowOps.EditRow(t.Type, t.Config, rowData, e.Key, e.Value, nowLocal);
                row.Content.Set("data", rowData);
                string path = "item:" + fieldId + ".value.entries." + row.Id;
                session.Set(path, row.Content, ctx.Args.Note);
                bool clearedNoContent = Js.Truthy(t.Value is null ? null : Js.Get(t.Value, "noContent"));
                if (clearedNoContent) session.Patch("item:" + fieldId + ".value", Js.Obj(("noContent", JsNull.Instance)), ctx.Args.Note);
                bool counted = Counted(t, rowData);
                if (!counted) warnings.Add("The row has no main content yet, so it is saved but does not count towards the list (counted:false); fill the first column (a table: any visible cell) with update_list_row.");
                extras.Set("path", path);
                extras.Set("rowId", row.Id);
                extras.Set("row", RowSummary(row.Id, t, row.Content, counted));
                extras.Set("clearedNoContent", clearedNoContent);
                if (clearedNoContent) warnings.Add("The list was marked 'no content'; adding a row cleared that mark in the same save.");
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }

        private static string RowId(ToolContext ctx) => ctx.Args.Id("rowId", "row");

        private static JsValue ExistingRow(FieldTarget t, string rowId) =>
            t.Entry(rowId) ?? throw ToolFailure.NotFound("No row " + rowId + " in field " + t.Id + " (get_field lists the rows, hidden ones too)");

        private static async Task<JsObject> UpdateAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            string rowId = RowId(ctx);
            int? rev = ctx.Args.Rev();
            JsObject data = ctx.Args.OptionalObject("data") ?? throw ToolFailure.Invalid("'data' is required (an object of the cells to change)");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            string path = "item:" + fieldId + ".value.entries." + rowId;
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FindList(session.Base, fieldId);
                JsValue row = ExistingRow(t, rowId);
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The row");
                JsObject content = ListRowOps.RowContent(row);
                RowEdits edits = RowPayload.EditsFor(t.Type, t.Config, data, Js.Get(content, "data"), users);
                if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The cells are not valid for a " + t.Type + " field; nothing was written.", Problems(DataHelp, edits));
                foreach (string w in edits.Warnings) warnings.Add(w);
                string nowLocal = ListRowOps.LocalNow(ctx.Now());
                JsValue rowData = Js.Get(content, "data")!;
                foreach (RowEdit e in edits.Edits) rowData = ListRowOps.EditRow(t.Type, t.Config, rowData, e.Key, e.Value, nowLocal);
                content.Set("data", rowData);
                session.Set(path, content, ctx.Args.Note);
                bool counted = Counted(t, rowData);
                if (!counted && !Js.StrictEquals(Js.Get(content, "hidden"), JsBoolean.True)) warnings.Add("The row has no main content, so it does not count towards the list.");
                extras.Set("path", path);
                extras.Set("rowId", rowId);
                extras.Set("row", RowSummary(rowId, t, content, counted));
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HideAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            string rowId = RowId(ctx);
            int? rev = ctx.Args.Rev();
            bool hidden = ctx.Args.Bool("hidden");
            string path = "item:" + fieldId + ".value.entries." + rowId;
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FindList(session.Base, fieldId);
                JsValue row = ExistingRow(t, rowId);
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The row");
                JsObject content = ListRowOps.RowContent(row);
                content.Set("hidden", hidden);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("rowId", rowId);
                extras.Set("row", RowSummary(rowId, t, content, Counted(t, Js.Get(content, "data")) && !hidden));
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }
    }
}
