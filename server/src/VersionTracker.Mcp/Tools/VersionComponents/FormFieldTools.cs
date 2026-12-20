// set_form_field_value, add_form_row, update_form_row and set_form_row_hidden (docs/MCP_STAGE6B_PLAN.md §2): the values of a general-info ("מידע כללי") component of a version, written as the form panel writes them through the field engine: a single value is `componentData.<cmp>.fields.<fld>` = {data} (the sent keys merged into the data), a list field's row is its own element `…fields.<fld>.entries.<row>` = {hidden, order, data} (links and risks lists, like a version's list fields; "removing" a row hides it). The fixed base fields (fld_basepurp text, fld_baselnks links, fld_baserisk risks) and the visible extra fields of the definition. No dependency locks and no "not relevant" or "no content" marks here (the page has none). Permission and the released / cancelled lock are the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The general-info value and row write tools.</summary>
    public static class FormFieldTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ComponentArg = VersionComponentAccess.ComponentArg;
        private static readonly (string, JsObject) FieldArg = ("fieldId", Schema.Str("The field id (fld_xxxxxxxx) from get_version_form: fld_basepurp, fld_baselnks, fld_baserisk or an extra field"));
        private static readonly (string, JsObject) RowArg = ("rowId", Schema.Str("The row id (row_xxxxxxxx) from get_version_form"));

        private const string ValueHelp = "value = the data keys of the field type (a key sent as null or \"\" is cleared): text and textarea {text} · date {date: YYYY-MM-DD} · select {selected: option id from get_version_form config.options} · person {userId} · link {url, label}.";

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_form_field_value", "Set a general-info field value",
                "Fill a single-value field of a general-info component of a live version, as its form does: the purpose text (fld_basepurp) or an extra field of type text, textarea, date, person, link or select. The keys you send replace those keys of the value, the others stay. " + ValueHelp + " rev = the field's value rev from get_version_form (fields[].value.rev, null while nothing was written). Link and risk lists are written with add_form_row, update_form_row, set_form_row_hidden. The server refuses everything in a released or cancelled version.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, FieldArg, ("rev", FieldSchema.ValueRev), ("value", Schema.AnyObject("The data keys to write (see the tool description)")) }, Schema.WriteCommon()), "file", "componentId", "fieldId", "rev", "value"), false, false, SetValueAsync),
            new ToolSpec("add_form_row", "Add a general-info list row",
                "Add a row at the end of a list field of a general-info component: the links list (fld_baselnks), the risks list (fld_baserisk) or an extra list_links / list_risks field. No rev: adding never conflicts with another agent's add. " + ListRowTools.DataHelp + " Returns rowId and its rev.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, FieldArg, ("data", Schema.AnyObject("The row's cells")) }, Schema.WriteCommon()), "file", "componentId", "fieldId", "data"), false, false, AddRowAsync),
            new ToolSpec("update_form_row", "Edit a general-info list row",
                "Change cells of an existing row of a general-info list field: only the keys you send change, the others stay (null clears a cell). " + ListRowTools.DataHelp + " rev = the row's rev from get_version_form (rows[].rev).",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, FieldArg, RowArg, ("rev", FieldSchema.EntryRev("the row")), ("data", Schema.AnyObject("The cells to change")) }, Schema.WriteCommon()), "file", "componentId", "fieldId", "rowId", "rev", "data"), false, false, UpdateRowAsync),
            new ToolSpec("set_form_row_hidden", "Hide or restore a general-info list row",
                "Remove a row from a general-info list by hiding it (nothing is deleted), or restore a hidden row (hidden: false). A hidden row no longer counts. rev = the row's rev from get_version_form.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, FieldArg, RowArg, ("rev", FieldSchema.EntryRev("the row")), ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "file", "componentId", "fieldId", "rowId", "rev", "hidden"), false, false, HideRowAsync)
        };

        /// <summary>The field as the form shows it (a base field or a visible extra field), as a field target the value rules read.</summary>
        private static (FormField Field, FieldTarget Target) FindField(ComponentEdit e, JsObject working, string fieldId)
        {
            FormField field = FormData.EditableFields(e.Comp.Def).FirstOrDefault(f => f.Id == fieldId)
                ?? throw ToolFailure.NotFound("The general-info component has no visible field " + fieldId + " (get_version_form lists the fields; a hidden extra field is not shown)");
            return (field, new FieldTarget(JsNull.Instance, FormData.ItemOf(working, e.Comp.Id, field), fieldId, field.Type));
        }

        private static JsObject FieldSummary(FormField f) => Js.Obj(("id", f.Id), ("label", f.Label), ("type", f.Type), ("base", f.IsBase));

        private static async Task<JsObject> SetValueAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string fieldId = ctx.Args.Id("fieldId", "fld");
            int? rev = ctx.Args.Rev();
            JsObject value = ctx.Args.OptionalObject("value") ?? throw ToolFailure.Invalid("'value' is required (an object of the field type's data keys)");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            string path = FormData.Path(cmpId, fieldId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "form", (session, extras, e) =>
            {
                (FormField field, FieldTarget t) = FindField(e, session.Base, fieldId);
                if (!ValuePayload.IsSingleValueType(t.Type))
                    throw ToolFailure.Invalid("A " + t.Type + " field is a list: add and edit rows with add_form_row, update_form_row and set_form_row_hidden.");
                FieldAccess.CheckRev(session.Base, path, rev, "The field's value", "get_version_form");
                PayloadResult p = ValuePayload.PartialFor(t.Type, t.Config, t.Data, value, users);
                if (p.Partial is null)
                    throw ToolFailure.Invalid("The value is not valid for a " + t.Type + " field; nothing was written.", Js.Obj(("problems", new JsArray(p.Problems.Select(x => (JsValue)x.ToJs())))));
                JsObject merged = FieldValues.MergeData(t.Data, p.Partial);
                session.Set(path, Js.Obj(("data", merged)), ctx.Args.Note);
                var warnings = new JsArray();
                if (t.Type == "link" && Js.Get(merged, "url") is JsString url && url.Value.Trim().Length > 0 && !UrlRules.IsWebUrl(url.Value))
                    warnings.Add("The url is not an http/https web address: the page shows it as plain text, not as a link.");
                extras.Set("path", path);
                extras.Set("field", FieldSummary(field));
                extras.Set("data", merged);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static (FormField Field, FieldTarget Target) FindList(ComponentEdit e, JsObject working, string fieldId)
        {
            (FormField field, FieldTarget t) = FindField(e, working, fieldId);
            if (!ListRows.IsList(new JsString(t.Type))) throw ToolFailure.Invalid("The field " + fieldId + " is a " + t.Type + ", not a list: set it with set_form_field_value.");
            return (field, t);
        }

        private static JsObject RowSummary(string rowId, FieldTarget t, JsValue content, bool counted) =>
            Js.Obj(("rowId", rowId), ("hidden", Js.Get(content, "hidden")), ("order", Js.Get(content, "order")), ("data", Js.Get(content, "data")), ("counted", counted));

        private static string RowId(ToolContext ctx) => ctx.Args.Id("rowId", "row");

        private static async Task<JsObject> AddRowAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string fieldId = ctx.Args.Id("fieldId", "fld");
            JsObject data = ctx.Args.OptionalObject("data") ?? throw ToolFailure.Invalid("'data' is required (an object of cells)");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "form", (session, extras, e) =>
            {
                (FormField field, FieldTarget t) = FindList(e, session.Base, fieldId);
                var warnings = new JsArray();
                RowEdits edits = RowPayload.EditsFor(t.Type, t.Config, data, null, users);
                if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The row is not valid for a " + t.Type + " field; nothing was written.", ListRowTools.Problems(ListRowTools.DataHelp, edits));
                foreach (string w in edits.Warnings) warnings.Add(w);
                NewRowResult row = ListRowOps.NewRow(t.Type, t.Config, t.Entries, ctx.Rng);
                string nowLocal = ListRowOps.LocalNow(ctx.Now());
                JsValue rowData = Js.Get(row.Content, "data")!;
                foreach (RowEdit x in edits.Edits) rowData = ListRowOps.EditRow(t.Type, t.Config, rowData, x.Key, x.Value, nowLocal);
                row.Content.Set("data", rowData);
                string path = FormData.EntryPath(cmpId, fieldId, row.Id);
                session.Set(path, row.Content, ctx.Args.Note);
                bool counted = ListRowTools.Counted(t.Type, t.Config, rowData);
                if (!counted) warnings.Add("The row has no main content yet, so it is saved but does not count towards the list (counted:false); fill the first column with update_form_row.");
                extras.Set("path", path);
                extras.Set("rowId", row.Id);
                extras.Set("field", FieldSummary(field));
                extras.Set("row", RowSummary(row.Id, t, row.Content, counted));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> UpdateRowAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string fieldId = ctx.Args.Id("fieldId", "fld");
            string rowId = RowId(ctx);
            int? rev = ctx.Args.Rev();
            JsObject data = ctx.Args.OptionalObject("data") ?? throw ToolFailure.Invalid("'data' is required (an object of the cells to change)");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            string path = FormData.EntryPath(cmpId, fieldId, rowId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "form", (session, extras, e) =>
            {
                (FormField field, FieldTarget t) = FindList(e, session.Base, fieldId);
                JsValue row = t.Entry(rowId) ?? throw ToolFailure.NotFound("No row " + rowId + " in field " + fieldId + " (get_version_form lists the rows, hidden ones too)");
                FieldAccess.CheckRev(session.Base, path, rev, "The row", "get_version_form");
                JsObject content = ListRowOps.RowContent(row);
                var warnings = new JsArray();
                RowEdits edits = RowPayload.EditsFor(t.Type, t.Config, data, Js.Get(content, "data"), users);
                if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The cells are not valid for a " + t.Type + " field; nothing was written.", ListRowTools.Problems(ListRowTools.DataHelp, edits));
                foreach (string w in edits.Warnings) warnings.Add(w);
                string nowLocal = ListRowOps.LocalNow(ctx.Now());
                JsValue rowData = Js.Get(content, "data")!;
                foreach (RowEdit x in edits.Edits) rowData = ListRowOps.EditRow(t.Type, t.Config, rowData, x.Key, x.Value, nowLocal);
                content.Set("data", rowData);
                session.Set(path, content, ctx.Args.Note);
                bool counted = ListRowTools.Counted(t.Type, t.Config, rowData);
                if (!counted && !Js.StrictEquals(Js.Get(content, "hidden"), JsBoolean.True)) warnings.Add("The row has no main content, so it does not count towards the list.");
                extras.Set("path", path);
                extras.Set("rowId", rowId);
                extras.Set("field", FieldSummary(field));
                extras.Set("row", RowSummary(rowId, t, content, counted));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HideRowAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string fieldId = ctx.Args.Id("fieldId", "fld");
            string rowId = RowId(ctx);
            int? rev = ctx.Args.Rev();
            bool hidden = ctx.Args.Bool("hidden");
            string path = FormData.EntryPath(cmpId, fieldId, rowId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "form", (session, extras, e) =>
            {
                (FormField field, FieldTarget t) = FindList(e, session.Base, fieldId);
                JsValue row = t.Entry(rowId) ?? throw ToolFailure.NotFound("No row " + rowId + " in field " + fieldId + " (get_version_form lists the rows, hidden ones too)");
                FieldAccess.CheckRev(session.Base, path, rev, "The row", "get_version_form");
                JsObject content = ListRowOps.RowContent(row);
                content.Set("hidden", hidden);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("rowId", rowId);
                extras.Set("field", FieldSummary(field));
                extras.Set("row", RowSummary(rowId, t, content, ListRowTools.Counted(t.Type, t.Config, Js.Get(content, "data")) && !hidden));
            }).ConfigureAwait(false);
        }
    }
}
