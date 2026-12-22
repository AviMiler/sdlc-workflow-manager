// delete_version_component and delete_version_component_row: the permanent counterparts of remove_version_component and set_version_component_row_hidden. Deleting the component takes its rows and values with it.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.VersionComponentTools;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Version component delete tools.</summary>
    internal static class VersionComponentDeleteTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;

        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_version_component", "Delete component from version", "Permanently delete a component from a version with its rows and values (the library component stays; a removed one too). Run with dry_run first and send back its stamp.",
                new[] { FileArg, VersionComponentAccess.ComponentArg, DeleteSupport.StampArg }, new[] { "file", "componentId" }, ComponentAsync),
            DeleteSupport.Tool("delete_version_component_row", "Delete component table row", "Permanently delete a row of a table block of a version's component (a removed row too).",
                new[] { FileArg, VersionComponentAccess.ComponentArg, ("rowId", Schema.Str("The row id (rec_xxxxxxxx) from get_version_component")), ("rev", FieldSchema.EntryRev("the row")) }, new[] { "file", "componentId", "rowId", "rev" }, RowAsync)
        };

        private static Task<JsObject> ComponentAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string cmpId = c.Args.Id("componentId", "cmp");
            string path = VersionComponentList.Path(cmpId);
            return VersionWriter.EditAsync(c, file, (session, extras) =>
            {
                if (DocumentPaths.GetAt(session.Base, path) is not JsObject) throw ToolFailure.NotFound("The component " + cmpId + " is not on this version's list (get_version_components lists it)");
                session.Remove(path);
                extras.Set("componentId", cmpId);
                DeleteSupport.CheckStamp(c, session.Dirty, extras);
            });
        }

        private static Task<JsObject> RowAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string cmpId = c.Args.Id("componentId", "cmp");
            string rowId = c.Args.Id("rowId", "rec");
            int? rev = c.Args.Rev();
            string path = ComponentData.RowPath(cmpId, rowId);
            return VersionWriter.EditAsync(c, file, (session, extras) =>
            {
                VersionComponentAccess.Row(session.Base, cmpId, rowId);
                FieldAccess.CheckRev(session.Base, path, rev, "The row", "get_version_component");
                session.Remove(path);
                extras.Set("componentId", cmpId);
                extras.Set("rowId", rowId);
            });
        }
    }
}
