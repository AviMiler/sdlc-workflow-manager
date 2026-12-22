// delete_side_list, delete_side_list_row, delete_side_list_part and delete_linked_screen: the permanent counterparts of the notebook's hide tools (another user's personal list is as unreachable here as there).
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Side list and linked screen delete tools.</summary>
    internal static class NotebookDeleteTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ListArg = ("listId", Schema.Str("Side list id (lst_xxxxxxxx) from get_side_lists"));

        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_side_list", "Delete side list", "Permanently delete a side list with all its rows. Run with dry_run first and send back its stamp.",
                new[] { FileArg, ListArg, DeleteSupport.StampArg }, new[] { "file", "listId" }, ListAsync),
            DeleteSupport.Tool("delete_side_list_row", "Delete side list row", "Permanently delete a row of a side list (a removed row too).",
                new[] { FileArg, ListArg, ("rowId", Schema.Str("The row id row_xxxxxxxx")), ("rev", FieldSchema.EntryRev("the row")) }, new[] { "file", "listId", "rowId", "rev" }, RowAsync),
            DeleteSupport.Tool("delete_side_list_part", "Delete side list column", "Permanently delete a column (or a column's option) of a list_table side list, with what was filled in it.",
                new[] { FileArg, ListArg, ("partId", Schema.Str("Id of the column or option (col_ / opt_)")), ("rev", Schema.Int("The list's rev from get_side_lists", 1)) }, new[] { "file", "listId", "partId", "rev" }, PartAsync),
            DeleteSupport.Tool("delete_linked_screen", "Delete linked screen", "Permanently delete a linked screen.",
                new[] { FileArg, ("screenId", Schema.Str("Linked screen id (scr_xxxxxxxx) from get_linked_screens")), ("rev", Schema.Int("The screen's rev", 1)) }, new[] { "file", "screenId", "rev" }, ScreenAsync)
        };

        private static Task<JsObject> ListAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            string path = NotebookAccess.ListPath(listId);
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                NotebookAccess.FindList(session.Base, listId, c.Actor.Id);
                session.Remove(path);
                extras.Set("listId", listId);
                DeleteSupport.CheckStamp(c, session.Dirty, extras);
            });
        }

        private static Task<JsObject> RowAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            string rowId = c.Args.Id("rowId", "row");
            int? rev = c.Args.Rev();
            string path = NotebookAccess.RowPath(listId, rowId);
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindActiveList(session.Base, listId, c.Actor.Id);
                if (!(list.Element.Get("entries") is JsObject rows && rows.Get(rowId) is JsObject)) throw ToolFailure.NotFound("No row " + rowId + " in side list " + listId);
                FieldAccess.CheckRev(session.Base, path, rev, "The row");
                session.Remove(path);
                extras.Set("rowId", rowId);
            });
        }

        private static Task<JsObject> PartAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            string partId = c.Args.String("partId");
            int rev = c.Args.Int("rev", 1);
            string path = NotebookAccess.ListPath(listId);
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindList(session.Base, listId, c.Actor.Id);
                FieldAccess.CheckRev(session.Base, path, rev, "The side list");
                JsObject content = SideListOps.ContentOf(list.Element);
                var config = (JsObject)Js.DeepClone(Js.Or(content.Get("config"), new JsObject()))!;
                if (!DeleteSupport.RemovePart(config, partId)) throw ToolFailure.NotFound("Side list " + listId + " has no column or option " + partId);
                content.Set("config", config);
                NotebookAccess.RequireValid(SideListOps.Validate(Js.AsString(content.Get("name")), content.Get("type"), config), "side list");
                session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("listId", listId);
            });
        }

        private static Task<JsObject> ScreenAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string screenId = c.Args.Id("screenId", "scr");
            int rev = c.Args.Int("rev", 1);
            string path = "screen:" + screenId;
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                NotebookAccess.FindScreen(session.Base, screenId);
                FieldAccess.CheckRev(session.Base, path, rev, "The linked screen");
                session.Remove(path);
                extras.Set("screenId", screenId);
            });
        }
    }
}
