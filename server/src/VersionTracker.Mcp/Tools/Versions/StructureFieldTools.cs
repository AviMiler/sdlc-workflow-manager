// Version field tools (docs/MCP_STAGE4B_PLAN.md §2): add, update, hide / restore, move and duplicate a field of a version, as the structure tab's field inspector and cards do (js/model/structure.js and builderFieldInspector.js over the page's session), through StructureWriter. A new field is created with its performers (mandatory except for heading / info) and an empty value; an edit of an existing field needs its defRev (and accessRev to change performers). Options, checklist entries and table columns that the file already holds are not lost by an update: leaving one out hides it (ConfigKeep). allowNA is cleared on a field counted per position, as the page does.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The field structure tools.</summary>
    public static class StructureFieldTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) FieldArg = ("fieldId", Schema.Str("Field id (itm_xxxxxxxx)"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Int("The field's defRev from get_version_structure; a different current value returns 'conflict'", 1));

        private static ToolSpec Tool(string name, string title, string description, IEnumerable<(string, JsObject)> props, string[] required, System.Func<ToolContext, Task<JsObject>> run) =>
            new ToolSpec(name, title, description, Schema.Object(Schema.Props(props, Schema.WriteCommon()), required), false, false, run);

        /// <summary>The field tools in listing order.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            Tool("add_version_field", "Add field to version", "Add a field at the end of a stage of the version (as \"+ הוספת שדה\"). Value fields need performers (\"all\" or position ids from get_settings; positions only for go/no-go and an approval with approvalMode \"all\"); heading/info have none. The field starts with an empty value. Returns fieldId.",
                Schema.Props(new[] { FileArg, ("stageId", Schema.Str("Stage id")), ("type", Schema.Str("Field type id (get_field_types)")) }, TemplateEditTools.FieldProps(), new[] { ("dependsOn", TemplateEditTools.FieldDeps()) }), new[] { "file", "stageId", "type" }, AddAsync),
            Tool("update_version_field", "Update version field", "Change a field of the version (not its type): label, help, requirement, allowNA, config (the given keys replace those keys; options / entries / columns already saved are kept hidden when left out; delete_version_field_part deletes one), performers, approvalMode, dependsOn (replaces the list). defRev = the field's defRev; accessRev = its accessRev, needed when changing performers of a field that has them.",
                Schema.Props(new[] { FileArg, FieldArg, ("defRev", Schema.Int("The field's defRev from get_version_structure", 1)), ("accessRev", Schema.Int("The field's accessRev from get_version_structure (when changing performers)", 1)) }, TemplateEditTools.FieldProps(), new[] { ("dependsOn", TemplateEditTools.FieldDeps()) }), new[] { "file", "fieldId", "defRev" }, UpdateAsync),
            Tool("set_version_field_hidden", "Hide or restore version field", "Hide a field of the version (its value stays but stops counting) or restore it. Nothing is deleted.",
                new[] { FileArg, FieldArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "file", "fieldId", "rev", "hidden" }, HiddenAsync),
            Tool("move_version_field", "Move version field", "Move a field to a position (0 = first, hidden fields counted) in its stage or in another stage (toStageId; the value travels with the field); the target stage's fields are renumbered. Returns the field order of the target stage.",
                new[] { FileArg, FieldArg, RevArg, ("toStageId", Schema.Str("Target stage id (default: the field's stage)")), ("toIndex", Schema.Int("Target position, 0-based", 0)) }, new[] { "file", "fieldId", "rev", "toIndex" }, MoveAsync),
            Tool("duplicate_version_field", "Duplicate version field", "Copy a field right after itself (new id, label + \" (עותק)\", same performers, empty value, no link to the template). Returns fieldId.",
                new[] { FileArg, FieldArg }, new[] { "file", "fieldId" }, DuplicateAsync)
        };

        private static FoundItem Find(StructureEdit e, string fieldId) =>
            DocumentPaths.FindItem(e.Session.Working, fieldId) ?? throw ToolFailure.NotFound("No field " + fieldId + " in this version (get_version_structure lists the fields)");

        private static string DefPath(string fieldId) => "item:" + fieldId + ".def";

        private static bool Slotted(string type, JsValue? config) => type == "gonogo" || (type == "approval" && Js.IsString(Js.Get(config, "approvalMode"), "all"));

        private static JsArray Order(IEnumerable<JsValue> nodes) => Js.StringArray(nodes.Select(n => Js.ToJsString(Js.Get(n, "id"))));

        private static Task<JsObject> AddAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string stageId = c.Args.Id("stageId", "stg");
            string type = c.Args.String("type");
            JsObject props = FieldInput.NewFieldProps(c.Args, type, c.Rng, "itemId", id => id);
            if (props.Get("label") is JsString label) props.Set("label", label.Value.Trim());
            return StructureWriter.EditAsync(c, file, e =>
            {
                if (!Js.Truthy(DocumentPaths.FindStage(e.Session.Working, new JsString(stageId)))) throw ToolFailure.NotFound("No stage " + stageId + " in this version (get_version_structure lists the stages)");
                if (!FieldTypeCatalog.IsDisplayOnly(new JsString(type)) && Slotted(type, props.Get("config")) && Js.Truthy(props.Get("allowNA")))
                {
                    props.Set("allowNA", false);
                    e.Warnings.Add("allowNA was ignored: a field counted per position (go/no-go, approval of all) cannot be marked not relevant.");
                }
                string id = StructureOps.AddField(e.Session, stageId, type, props, c.Actor, c.Now(), c.Rng);
                e.PrimaryField(id);
                FoundItem added = Find(e, id);
                e.Extras.Set("fieldId", id);
                e.Extras.Set("defRev", 1);
                if (!FieldTypeCatalog.IsDisplayOnly(new JsString(type))) e.Extras.Set("accessRev", 1);
                e.Extras.Set("order", Js.Get(Js.Get(added.Item, "def"), "order"));
            });
        }

        private static Task<JsObject> UpdateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string fieldId = c.Args.Id("fieldId", "itm");
            int defRev = c.Args.Int("defRev", 1);
            int? accessRev = c.Args.OptionalInt("accessRev", 1);
            return StructureWriter.EditAsync(c, file, e =>
            {
                EditSession s = e.Session;
                Find(e, fieldId);
                string defPath = DefPath(fieldId);
                string accessPath = "item:" + fieldId + ".access";
                FieldAccess.CheckRev(s.Base, defPath, defRev, "Field " + fieldId);
                JsObject def = ElementModel.ContentOf(s.Get(defPath));
                string type = Js.ToJsString(def.Get("type"));
                var partial = new JsObject();
                if (c.Args.OptionalString("label") is string label) partial.Set("label", label.Trim());
                if (c.Args.OptionalString("help") is string help) partial.Set("help", help);
                if (c.Args.OptionalString("requirement") is string req)
                {
                    if (!FieldTypeCatalog.Requirements.Contains(req)) throw ToolFailure.Invalid("requirement must be one of " + string.Join("/", FieldTypeCatalog.Requirements));
                    partial.Set("requirement", req);
                }
                if (c.Args.OptionalBool("allowNA") is bool na) partial.Set("allowNA", na);
                JsObject? cfgIn = c.Args.OptionalObject("config");
                if (c.Args.OptionalString("approvalMode") is string mode)
                {
                    if (type != "approval") throw ToolFailure.Invalid("approvalMode applies to approval fields only");
                    if (mode != "any" && mode != "all") throw ToolFailure.Invalid("approvalMode must be 'any' or 'all'");
                    cfgIn = cfgIn is null ? new JsObject() : (JsObject)Js.DeepClone(cfgIn)!;
                    cfgIn.Set("approvalMode", mode);
                }
                JsValue? finalConfig = def.Get("config");
                if (cfgIn is not null)
                {
                    // the page hides a removed saved entry before cleaning (so doneOptions keeps pointing at it); an entry the cleaner then drops (a blanked label) is put back as well
                    JsValue? savedConfig = Js.Get(Js.Get(DocumentPaths.FindItem(s.Base, fieldId)!.Item, "def"), "config");
                    var problems = new List<string>();
                    var kept = new List<KeptEntry>();
                    JsObject cleaned = FieldInput.Config(type, cfgIn, def.Get("config"), c.Rng, merged =>
                    {
                        ConfigKeepResult first = ConfigKeep.Apply(type, savedConfig, merged);
                        problems.AddRange(first.Problems);
                        kept.AddRange(first.Kept);
                        return first.Config;
                    });
                    ConfigKeepResult keep = ConfigKeep.Apply(type, savedConfig, cleaned);
                    kept.AddRange(keep.Kept);
                    if (problems.Count > 0) throw ToolFailure.Invalid(string.Join("; ", problems), Js.Obj(("problems", Js.StringArray(problems))));
                    partial.Set("config", keep.Config);
                    finalConfig = keep.Config;
                    if (kept.Count > 0)
                    {
                        e.Extras.Set("keptHidden", new JsArray(kept.Select(k => (JsValue)Js.Obj(("list", k.List), ("id", k.Id), ("label", k.Label)))));
                        e.Warnings.Add(kept.Count + " saved option(s), entr(ies) or column(s) were left out: kept as hidden, since the version may hold values for them (as the page does).");
                    }
                }
                if (c.Args.OptionalArray("dependsOn") is JsArray deps) partial.Set("dependsOn", FieldInput.Dependencies(deps, "itemId", "itemId", id => id));
                bool wantNA = partial.Get("allowNA") is JsBoolean b ? b.Value : Js.Truthy(def.Get("allowNA"));
                if (!FieldTypeCatalog.IsDisplayOnly(new JsString(type)) && wantNA && Slotted(type, finalConfig))
                {
                    partial.Set("allowNA", false);
                    e.Warnings.Add("allowNA is off: a field counted per position (go/no-go, approval of all) cannot be marked not relevant.");
                }
                JsValue? performers = c.Args.Get("performers");
                if (partial.Count == 0 && performers is null) throw ToolFailure.Invalid("give at least one property to change");
                if (partial.Count > 0) TemplateEditTools.Patch(s, defPath, partial, c.Args.Note);
                if (performers is not null)
                {
                    if (FieldTypeCatalog.IsDisplayOnly(new JsString(type))) throw ToolFailure.Invalid("a " + type + " field is display only and has no performers");
                    JsObject content = FieldInput.Performers(performers);
                    JsValue? access = s.Get(accessPath);
                    if (access is JsObject)
                    {
                        if (accessRev is null) throw ToolFailure.Invalid("changing performers needs accessRev (from get_version_structure)");
                        FieldAccess.CheckRev(s.Base, accessPath, accessRev.Value, "The performers of field " + fieldId);
                        if (!ElementModel.ContentEquals(ElementModel.ContentOf(access), content)) s.Set(accessPath, content, c.Args.Note);
                    }
                    else s.Set(accessPath, content, c.Args.Note);
                }
                e.PrimaryField(fieldId);
                e.Extras.Set("fieldId", fieldId);
            });
        }

        private static Task<JsObject> HiddenAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string fieldId = c.Args.Id("fieldId", "itm");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            return StructureWriter.EditAsync(c, file, e =>
            {
                FoundItem f = Find(e, fieldId);
                FieldAccess.CheckRev(e.Session.Base, DefPath(fieldId), rev, "Field " + fieldId);
                TemplateEditTools.Patch(e.Session, DefPath(fieldId), Js.Obj(("hidden", hidden)), c.Args.Note);
                e.Extras.Set("fieldId", fieldId);
                e.Extras.Set("hidden", hidden);
                if (hidden && !ItemCompletion.IsDisplayOnly(Js.Get(Js.Get(f.Item, "def"), "type")) && FieldState.IsFilled(f.Item))
                    e.Warnings.Add("The field holds a value: it is kept but no longer counted while the field is hidden.");
            });
        }

        private static Task<JsObject> MoveAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string fieldId = c.Args.Id("fieldId", "itm");
            int rev = c.Args.Int("rev", 1);
            string? toStage = c.Args.Has("toStageId") ? c.Args.Id("toStageId", "stg") : null;
            int index = c.Args.Int("toIndex", 0);
            return StructureWriter.EditAsync(c, file, e =>
            {
                FoundItem f = Find(e, fieldId);
                string target = toStage ?? Js.ToJsString(Js.Get(f.Stage, "id"));
                JsValue? stage = DocumentPaths.FindStage(e.Session.Working, new JsString(target));
                if (!Js.Truthy(stage)) throw ToolFailure.NotFound("No stage " + target + " in this version (get_version_structure lists the stages)");
                FieldAccess.CheckRev(e.Session.Base, DefPath(fieldId), rev, "Field " + fieldId);
                bool moved = StructureOps.MoveFieldToStage(e.Session, fieldId, target, index);
                if (!moved) e.Extras.Set("message", "The field is already at that position.");
                e.Extras.Set("fieldId", fieldId);
                e.Extras.Set("stageId", target);
                e.Extras.Set("order", Order(StructureOps.ItemsOf(DocumentPaths.FindStage(e.Session.Working, new JsString(target))!)));
            });
        }

        private static Task<JsObject> DuplicateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string fieldId = c.Args.Id("fieldId", "itm");
            return StructureWriter.EditAsync(c, file, e =>
            {
                FoundItem f = Find(e, fieldId);
                string id = StructureOps.DuplicateField(e.Session, fieldId, c.Actor, c.Now(), c.Rng);
                if (VersionStructureValidator.SavedPositions(e.Session.Base)(fieldId) is ISet<string> kept) e.Exempt[id] = kept;
                e.Extras.Set("fieldId", id);
                e.Extras.Set("stageId", Js.Get(f.Stage, "id"));
                e.Extras.Set("order", Order(StructureOps.ItemsOf(DocumentPaths.FindItem(e.Session.Working, id)!.Stage)));
            });
        }
    }
}
