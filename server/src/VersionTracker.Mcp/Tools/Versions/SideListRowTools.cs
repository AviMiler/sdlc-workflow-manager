// add_side_list_row, update_side_list_row, set_side_list_row_hidden (docs/MCP_STAGE5_PLAN.md §2): the rows of a side list, written as the notebook's list widget writes them (the list-field engine over sidelist:<id>.entries.<row>): a new row goes last (order = largest + 10) and each row is its own element, so two agents adding rows never conflict; a row edit merges the sent cells into the row; "removing" a row hides it. Same cells, checks and warnings as add_list_row / update_list_row / set_list_row_hidden, except that a side list has no value element (no "no content" mark, no dependency lock) and a hidden list takes no row changes (its card is disabled on the page).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The side list row tools.</summary>
    public static class SideListRowTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ListArg = ("listId", Schema.Str("Side list id (lst_xxxxxxxx) from get_side_lists"));
        private static readonly (string, JsObject) RowArg = ("rowId", Schema.Str("The row id row_xxxxxxxx (get_side_lists rows)"));
        private static readonly (string, JsObject) RevArg = ("rev", FieldSchema.EntryRev("the row"));

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_side_list_row", "Add side list row",
                "Add a row at the end of a side list (not a hidden one). No rev: adding never conflicts with another agent's add. " + ListRowTools.DataHelp
                + " A row without its main content (the first column, or any visible table cell) is saved but does not count (counted:false). Returns rowId and its rev.",
                Schema.Object(Schema.Props(new[] { FileArg, ListArg, ("data", Schema.AnyObject("The row's cells (see the tool description)")) }, Schema.WriteCommon()), "file", "listId", "data"), false, false, AddAsync),
            new ToolSpec("update_side_list_row", "Edit side list row",
                "Change cells of an existing row of a side list (not a hidden one): only the keys you send change, the others stay (null clears a cell). " + ListRowTools.DataHelp + " rev = the row's rev from get_side_lists.",
                Schema.Object(Schema.Props(new[] { FileArg, ListArg, RowArg, RevArg, ("data", Schema.AnyObject("The cells to change")) }, Schema.WriteCommon()), "file", "listId", "rowId", "rev", "data"), false, false, UpdateAsync),
            new ToolSpec("set_side_list_row_hidden", "Hide or restore side list row",
                "Remove a row from a side list by hiding it (nothing is deleted), or restore a hidden row (hidden: false). A hidden row no longer counts. rev = the row's rev from get_side_lists.",
                Schema.Object(Schema.Props(new[] { FileArg, ListArg, RowArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "file", "listId", "rowId", "rev", "hidden"), false, false, HideAsync)
        };

        private static JsObject Summary(string rowId, SideList list, JsValue content, bool counted) =>
            Js.Obj(("rowId", rowId), ("hidden", Js.Get(content, "hidden")), ("order", Js.Get(content, "order")), ("data", Js.Get(content, "data")), ("counted", counted && !Js.StrictEquals(Js.Get(content, "hidden"), JsBoolean.True)));

        private static void Describe(JsObject extras, SideList list, string path, string rowId, JsObject content, JsArray warnings)
        {
            extras.Set("path", path);
            extras.Set("rowId", rowId);
            extras.Set("row", Summary(rowId, list, content, ListRowTools.Counted(list.Type, list.Config, Js.Get(content, "data"))));
            extras.Set("list", Js.Obj(("id", list.Id), ("name", list.Name), ("type", list.Type)));
            extras.Set("warnings", warnings);
        }

        private static JsValue ExistingRow(SideList list, string rowId) =>
            list.Element.Get("entries") is JsObject e && e.Get(rowId) is JsObject row ? row : throw ToolFailure.NotFound("No row " + rowId + " in side list " + list.Id + " (get_side_lists lists the rows, hidden ones with includeHidden)");

        private static Task<JsObject> AddAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            JsObject data = c.Args.OptionalObject("data") ?? throw ToolFailure.Invalid("'data' is required (an object of cells)");
            var users = new UserDirectory(c.Gate.UsersDoc);
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindActiveList(session.Base, listId, c.Actor.Id);
                RowEdits edits = RowPayload.EditsFor(list.Type, list.Config, data, null, users);
                if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The row is not valid for a " + list.Type + " list; nothing was written.", ListRowTools.Problems(ListRowTools.DataHelp, edits));
                var warnings = new JsArray();
                foreach (string w in edits.Warnings) warnings.Add(w);
                NewRowResult row = ListRowOps.NewRow(list.Type, list.Config, list.Element.Get("entries"), c.Rng);
                string nowLocal = ListRowOps.LocalNow(c.Now());
                JsValue rowData = Js.Get(row.Content, "data")!;
                foreach (RowEdit e in edits.Edits) rowData = ListRowOps.EditRow(list.Type, list.Config, rowData, e.Key, e.Value, nowLocal);
                row.Content.Set("data", rowData);
                string path = NotebookAccess.RowPath(listId, row.Id);
                session.Set(path, row.Content, c.Args.Note);
                if (!ListRowTools.Counted(list.Type, list.Config, rowData)) warnings.Add("The row has no main content yet, so it is saved but does not count (counted:false); fill the first column (a table: any visible cell) with update_side_list_row.");
                Describe(extras, list, path, row.Id, row.Content, warnings);
            });
        }

        private static Task<JsObject> UpdateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            string rowId = c.Args.Id("rowId", "row");
            int? rev = c.Args.Rev();
            JsObject data = c.Args.OptionalObject("data") ?? throw ToolFailure.Invalid("'data' is required (an object of the cells to change)");
            var users = new UserDirectory(c.Gate.UsersDoc);
            string path = NotebookAccess.RowPath(listId, rowId);
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindActiveList(session.Base, listId, c.Actor.Id);
                JsValue row = ExistingRow(list, rowId);
                FieldAccess.CheckRev(session.Base, path, rev, "The row");
                JsObject content = ListRowOps.RowContent(row);
                RowEdits edits = RowPayload.EditsFor(list.Type, list.Config, data, Js.Get(content, "data"), users);
                if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The cells are not valid for a " + list.Type + " list; nothing was written.", ListRowTools.Problems(ListRowTools.DataHelp, edits));
                var warnings = new JsArray();
                foreach (string w in edits.Warnings) warnings.Add(w);
                string nowLocal = ListRowOps.LocalNow(c.Now());
                JsValue rowData = Js.Get(content, "data")!;
                foreach (RowEdit e in edits.Edits) rowData = ListRowOps.EditRow(list.Type, list.Config, rowData, e.Key, e.Value, nowLocal);
                content.Set("data", rowData);
                session.Set(path, content, c.Args.Note);
                if (!ListRowTools.Counted(list.Type, list.Config, rowData) && !Js.StrictEquals(Js.Get(content, "hidden"), JsBoolean.True)) warnings.Add("The row has no main content, so it does not count.");
                Describe(extras, list, path, rowId, content, warnings);
            });
        }

        private static Task<JsObject> HideAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            string rowId = c.Args.Id("rowId", "row");
            int? rev = c.Args.Rev();
            bool hidden = c.Args.Bool("hidden");
            string path = NotebookAccess.RowPath(listId, rowId);
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindActiveList(session.Base, listId, c.Actor.Id);
                JsValue row = ExistingRow(list, rowId);
                FieldAccess.CheckRev(session.Base, path, rev, "The row");
                JsObject content = ListRowOps.RowContent(row);
                if (Js.StrictEquals(Js.Get(content, "hidden"), JsBoolean.True) == hidden) extras.Set("message", "The row is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set(path, content, c.Args.Note);
                }
                Describe(extras, list, path, rowId, content, new JsArray());
            });
        }
    }
}
