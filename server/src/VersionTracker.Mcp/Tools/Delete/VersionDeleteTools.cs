// delete_version_stage, delete_version_field, delete_version_field_part and delete_list_row: the permanent counterparts of the hide tools of a version's structure and list fields, written as the page writes them (dependencies on a deleted stage or field go with it; values that pointed at a deleted option are cleaned by the server).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Templates;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Version structure and list row delete tools.</summary>
    internal static class VersionDeleteTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) FieldArg = ("fieldId", Schema.Str("Field id (itm_xxxxxxxx)"));

        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_version_stage", "Delete version stage", "Permanently delete a stage of a version with its fields and their values. Run with dry_run first and send back its stamp.",
                new[] { FileArg, ("stageId", Schema.Str("Stage id")), DeleteSupport.StampArg }, new[] { "file", "stageId" }, StageAsync),
            DeleteSupport.Tool("delete_version_field", "Delete version field", "Permanently delete a field of a version with its value. Run with dry_run first and send back its stamp.",
                new[] { FileArg, FieldArg, DeleteSupport.StampArg }, new[] { "file", "fieldId" }, FieldAsync),
            DeleteSupport.Tool("delete_version_field_part", "Delete version field option", "Permanently delete one option, checklist entry or table column (or a column's option) from a field of a version, with what was chosen or filled in it.",
                new[] { FileArg, FieldArg, ("partId", Schema.Str("Id of the option / entry / column (opt_ / ent_ / col_)")), ("defRev", Schema.Int("The field's defRev", 1)) }, new[] { "file", "fieldId", "partId", "defRev" }, FieldPartAsync),
            DeleteSupport.Tool("delete_list_row", "Delete list row", "Permanently delete a row of a dynamic list field (a removed row too).",
                new[] { FileArg, FieldArg, ("rowId", Schema.Str("The row id row_xxxxxxxx (get_field rows)")), ("rev", FieldSchema.EntryRev("the row")) }, new[] { "file", "fieldId", "rowId", "rev" }, ListRowAsync)
        };

        private static Task<JsObject> StageAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string stageId = c.Args.Id("stageId", "stg");
            return StructureWriter.EditAsync(c, file, edit =>
            {
                if (!Js.Truthy(DocumentPaths.FindStage(edit.Session.Base, new JsString(stageId)))) throw ToolFailure.NotFound("No stage " + stageId + " in this version");
                StructureOps.DeleteStage(edit.Session, stageId);
                DeleteSupport.CheckStamp(c, edit.Session.Dirty, edit.Extras);
            });
        }

        private static Task<JsObject> FieldAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string fieldId = c.Args.Id("fieldId", "itm");
            return StructureWriter.EditAsync(c, file, edit =>
            {
                if (DocumentPaths.FindItem(edit.Session.Base, fieldId) is null) throw ToolFailure.NotFound("No field " + fieldId + " in this version");
                StructureOps.DeleteField(edit.Session, fieldId);
                DeleteSupport.CheckStamp(c, edit.Session.Dirty, edit.Extras);
            });
        }

        private static Task<JsObject> FieldPartAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string fieldId = c.Args.Id("fieldId", "itm");
            string partId = c.Args.String("partId");
            int defRev = c.Args.Int("defRev", 1);
            string path = "item:" + fieldId + ".def";
            return StructureWriter.EditAsync(c, file, edit =>
            {
                FieldAccess.CheckRev(edit.Session.Base, path, defRev, "Field " + fieldId, "get_version_structure");
                var config = (JsObject)Js.DeepClone(Js.Or(ElementModel.ContentOf(edit.Session.Get(path)).Get("config"), new JsObject()))!;
                if (!DeleteSupport.RemovePart(config, partId)) throw ToolFailure.NotFound("Field " + fieldId + " has no option, entry or column " + partId);
                edit.PrimaryField(fieldId);
                TemplateEditTools.Patch(edit.Session, path, Js.Obj(("config", config)), c.Args.Note);
            });
        }

        private static Task<JsObject> ListRowAsync(ToolContext c)
        {
            (string file, string fieldId) = FieldSchema.Read(c);
            string rowId = c.Args.Id("rowId", "row");
            int? rev = c.Args.Rev();
            string path = "item:" + fieldId + ".value.entries." + rowId;
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                FieldTarget t = FieldAccess.Find(session.Base, fieldId);
                if (t.Entry(rowId) is null) throw ToolFailure.NotFound("No row " + rowId + " in field " + fieldId + " (get_field lists the rows, hidden ones too)");
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The row");
                session.Remove(path);
                extras.Set("rowId", rowId);
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            });
        }
    }
}
