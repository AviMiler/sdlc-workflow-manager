// add_component_field, update_component_field, set_component_field_hidden, move_component_field (docs/MCP_STAGE6A_PLAN.md §2): the extra fields of a general-info ("form", מידע כללי) component in the library (js/ui/componentFormEditor.js over componentForm.js): added with a type that never changes, renamed, a select's options edited (a saved option is hidden, never deleted), hidden and restored, ordered. The fixed base is not editable. Who may write (components.manage) is the server's authorizer.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The form-kind library write tools.</summary>
    public static class ComponentFieldTools
    {
        private static readonly (string, JsObject) IdArg = ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) of a general-info (form) component"));
        private static readonly (string, JsObject) FieldArg = ("fieldId", Schema.Str("Extra field id (fld_xxxxxxxx) from get_component_definition"));
        private static readonly (string, JsObject) FieldRevArg = ("rev", Schema.Int("The field's rev from get_component_definition; a different current value returns 'conflict'", 1));

        private static JsObject OptionsSchema() => Schema.Array("Select fields only: the options in order, [{label, id?, hidden?}]. Give the id of a saved option to keep it; none = a new option. When updating, a saved option you leave out is kept, hidden (never deleted). At least one visible option is required.",
            Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                ("id", Schema.Str("Existing option id opt_xxxxxxxx; omit for a new option")), ("label", Schema.Str("Option text")), ("hidden", Schema.Bool("true = hidden option"))))));

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_component_field", "Add extra field",
                "Add an extra field to a general-info component (the editor's \"שדות נוספים\") at the end. type is one of text, textarea, date, person, link, select, list_links, list_risks (get_component_kinds) and can never change; a select needs options. No approvals, go/no-go or requirements. Returns fieldId.",
                Schema.Object(Schema.Props(new[] { IdArg, ("label", Schema.Str("Field name (up to 200 characters)")), ("type", Schema.Enum("Field type (fixed for good)", ComponentCatalog.ExtraTypes)), ("options", OptionsSchema()) }, Schema.WriteCommon()), "componentId", "label", "type"), false, false, AddAsync),
            new ToolSpec("update_component_field", "Update extra field",
                "Rename an extra field and/or change a select's options. options replaces the option list: a saved option you leave out stays, hidden (reported as keptHidden). The type cannot change. Not for hiding (set_component_field_hidden) or ordering (move_component_field).",
                Schema.Object(Schema.Props(new[] { IdArg, FieldArg, FieldRevArg, ("label", Schema.Str("New field name")), ("options", OptionsSchema()) }, Schema.WriteCommon()), "componentId", "fieldId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_component_field_hidden", "Hide or restore extra field",
                "Hide an extra field (\"הסתרה\": it is not shown in versions; the values already filled stay saved) or restore it. Nothing is deleted.",
                Schema.Object(Schema.Props(new[] { IdArg, FieldArg, FieldRevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "componentId", "fieldId", "rev", "hidden"), false, false, HiddenAsync),
            new ToolSpec("move_component_field", "Move extra field",
                "Move a visible extra field to a position among the visible fields (0 = first). The visible fields are renumbered 10, 20, ... and only the ones whose order changes are written. Takes the file's rev (fileRev): any change to the file since you read it returns 'stale' without writing.",
                Schema.Object(Schema.Props(new[] { IdArg, ("fileRev", Schema.Int("The component file's rev (fileRev) from get_component_definition", 1)), FieldArg, ("toIndex", Schema.Int("New position among the visible fields, 0 = first", 0)) }, Schema.WriteCommon()), "componentId", "fileRev", "fieldId", "toIndex"), false, false, MoveAsync)
        };

        private static string FieldPath(string id) => "field:" + id;

        private static JsObject Summary(string id, JsValue content) => Js.Obj(("id", id), ("label", Js.Get(content, "label")), ("type", Js.Get(content, "type")), ("typeLabel", ComponentForm.TypeLabel(Js.AsString(Js.Get(content, "type")) ?? "")),
            ("config", Js.Get(content, "config")), ("order", Js.Get(content, "order")), ("hidden", Js.Get(content, "hidden")));

        /// <summary>The cleaned config of a select from the agent's options (new ids assigned).</summary>
        private static JsObject SelectConfig(JsArray options, ToolContext c)
        {
            if (options.Count > ComponentParts.MaxOptions) throw ToolFailure.Invalid("a select has at most " + ComponentParts.MaxOptions + " options");
            return FieldConfigRules.Clean("select", Js.Obj(("options", NotebookAccess.Options(options, c.Rng))));
        }

        private static async Task<JsObject> AddAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string label = LibraryAccess.Text(c.Args.String("label").Trim(), "label", 200);
            string type = c.Args.String("type");
            if (!ComponentCatalog.ExtraTypes.Contains(type)) throw ToolFailure.Invalid("'type' must be one of " + string.Join(", ", ComponentCatalog.ExtraTypes) + " (get_component_kinds)");
            JsArray? options = c.Args.OptionalArray("options");
            if (options is not null && type != "select") throw ToolFailure.Invalid("options apply to a select field only");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "form", "Extra fields");
            if (((JsArray)f.Def.Get("fields")!).Count >= ComponentParts.MaxFields) throw ToolFailure.Invalid("A component has at most " + ComponentParts.MaxFields + " extra fields");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                JsObject config = type == "select" ? SelectConfig(options ?? new JsArray(), c) : ComponentForm.DefaultConfig(type);
                NewPart part = ComponentLibrary.NewField(session.Working, label, type, config, c.Rng);
                LibraryAccess.RequireValid(ComponentForm.FieldProblems(part.Content), "extra field");
                string path = FieldPath(part.Id);
                session.Set(path, part.Content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("fieldId", part.Id);
                extras.Set("field", Summary(part.Id, part.Content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> UpdateAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string fieldId = c.Args.Id("fieldId", "fld");
            int rev = c.Args.Int("rev", 1);
            string? label = c.Args.OptionalString("label")?.Trim();
            JsArray? options = c.Args.OptionalArray("options");
            if (label is null && options is null) throw ToolFailure.Invalid("give label and/or options");
            if (label is not null) { if (label.Length == 0) throw ToolFailure.Invalid("'label' must not be empty"); LibraryAccess.Text(label, "label", 200); }
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "form", "Extra fields");
            JsObject field = LibraryAccess.Field(f, fieldId);
            if (options is not null && !Js.IsString(field.Get("type"), "select")) throw ToolFailure.Invalid("Only a select field has options; " + fieldId + " is a " + Js.AsString(field.Get("type")));
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = FieldPath(fieldId);
                LibraryWriter.CheckRev(session, path, rev, "The extra field");
                JsObject before = LibraryAccess.StoredContent(session, path);
                JsObject content = LibraryAccess.StoredContent(session, path);
                var warnings = new JsArray();
                var kept = new JsArray();
                if (options is not null)
                {
                    ConfigKeepResult keep = ConfigKeep.Apply("select", before.Get("config"), SelectConfig(options, c));
                    foreach (KeptEntry k in keep.Kept) kept.Add(Js.Obj(("list", k.List), ("id", k.Id), ("label", k.Label)));
                    if (kept.Count > 0) warnings.Add(kept.Count + " saved option(s) you left out were kept, hidden (see keptHidden); a saved option is never deleted.");
                    content.Set("config", Js.Obj(("options", keep.Config.Get("options"))));
                }
                if (label is not null) content.Set("label", label);
                LibraryAccess.RequireValid(ComponentForm.FieldProblems(content), "extra field");
                if (JsonWriter.Stringify(content) == JsonWriter.Stringify(before)) extras.Set("message", "The field already has this name and these options.");
                else session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("field", Summary(fieldId, content));
                if (kept.Count > 0) extras.Set("keptHidden", kept);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HiddenAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string fieldId = c.Args.Id("fieldId", "fld");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "form", "Extra fields");
            LibraryAccess.Field(f, fieldId);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = FieldPath(fieldId);
                LibraryWriter.CheckRev(session, path, rev, "The extra field");
                JsObject content = LibraryAccess.StoredContent(session, path);
                if (Js.StrictEquals(content.Get("hidden"), JsBoolean.Of(hidden))) extras.Set("message", "The field is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set(path, content, c.Args.Note);
                }
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("field", Summary(fieldId, content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> MoveAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string fieldId = c.Args.Id("fieldId", "fld");
            int fileRev = c.Args.Int("fileRev", 1);
            int toIndex = c.Args.Int("toIndex", 0);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "form", "Extra fields");
            if (Js.Truthy(LibraryAccess.Field(f, fieldId).Get("hidden"))) throw ToolFailure.Invalid("The field " + fieldId + " is hidden; restore it first (set_component_field_hidden). Only visible fields are ordered.");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, fileRev, (session, extras) =>
            {
                List<(string Id, double Order)> visible = LibraryAccess.Visible((JsArray)f.Def.Get("fields")!);
                if (toIndex >= visible.Count) throw ToolFailure.Invalid("'toIndex' must be 0.." + (visible.Count - 1) + " (there are " + visible.Count + " visible fields)");
                List<OrderChange> changes = ComponentParts.Move(visible, fieldId, toIndex);
                foreach (OrderChange ch in changes) session.Patch(FieldPath(ch.Id), Js.Obj(("order", ch.Order)), c.Args.Note);
                if (changes.Count == 0) extras.Set("message", "The field is already at this position.");
                extras.Set("componentId", id);
                extras.Set("moved", new JsArray(changes.Select(ch => (JsValue)Js.Obj(("fieldId", ch.Id), ("order", ch.Order)))));
            }).ConfigureAwait(false);
        }
    }
}
