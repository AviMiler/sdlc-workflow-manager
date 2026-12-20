// Template edit tools (docs/MCP_PLAN.md §6): details, hiding, rules, risk rule, component list, stages (add, update, hide, move, duplicate, delete) and fields (add, update, hide, move, duplicate, delete), each through TemplateWriter (rev / templateRev checks, validation, dry_run, the server's authorizer). Deletion needs confirm=true.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Mcp.Tools.Templates
{
    /// <summary>The template edit tools.</summary>
    public static class TemplateEditTools
    {
        private static readonly (string, JsObject) TemplateIdArg = ("templateId", Schema.Str("Template id (tpl_xxxxxxxx)"));
        private static readonly (string, JsObject) TemplateRevArg = ("templateRev", Schema.Int("The template file's templateRev from get_template; a different current value returns 'stale'", 1));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Int("The element's rev from get_template; a different current value returns 'conflict'", 1));
        private static readonly (string, JsObject) ConfirmArg = ("confirm", Schema.Bool("Must be true to delete (permanent); ask the user first. Not needed with dry_run"));

        internal static JsObject StageDeps() => Schema.Array("Stages that must be done first: [{stageId, mode: block|warn}] (visible stages, no cycles)", Schema.Object(new[] { ("stageId", Schema.Str("Stage id")), ("mode", Schema.Enum("block or warn", "block", "warn")) }, "stageId", "mode"));

        internal static JsObject FieldDeps() => Schema.Array("Fields that must be done first: [{itemId, mode: block|warn}] (visible value fields, no cycles)", Schema.Object(new[] { ("itemId", Schema.Str("Field id")), ("mode", Schema.Enum("block or warn", "block", "warn")) }, "itemId", "mode"));

        internal static IEnumerable<(string, JsObject)> FieldProps() => new[]
        {
            ("label", Schema.Str("Field label (required except heading/info)")),
            ("help", Schema.Str("Help text")),
            ("requirement", Schema.Enum("block = must be done to release (by the gate), warn = warns, optional", "block", "warn", "optional")),
            ("allowNA", Schema.Bool("Allow marking the field not relevant")),
            ("config", Schema.AnyObject("Type config keys (see get_field_types); on update the given keys replace those keys of the current config")),
            ("performers", Schema.Performers()),
            ("approvalMode", Schema.Enum("approval fields: any (one approver) or all (every position; performers must be positions)", "any", "all"))
        };

        private static ToolSpec Tool(string name, string title, string description, IEnumerable<(string, JsObject)> props, string[] required, System.Func<ToolContext, Task<JsObject>> run, bool destructive = false) =>
            new ToolSpec(name, title, description, Schema.Object(Schema.Props(props, Schema.WriteCommon()), required), false, destructive, run);

        /// <summary>All edit tools in listing order.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            Tool("update_template", "Update template details", "Change the template's name and/or description.", new[] { TemplateIdArg, RevArg, ("name", Schema.Str("New name")), ("description", Schema.Str("New description")) }, new[] { "templateId", "rev" }, UpdateTemplateAsync),
            Tool("set_template_hidden", "Hide or restore template", "Hide a template (it stops being offered for new versions) or restore it. Nothing is deleted.", new[] { TemplateIdArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "templateId", "rev", "hidden" }, SetTemplateHiddenAsync),
            Tool("set_template_rules", "Set template rules", "Release gate mode (enforce / warn / off) and whether overriding another user's value needs a note.", new[] { TemplateIdArg, RevArg, ("releaseGate", Schema.Enum("enforce, warn or off", "enforce", "warn", "off")), ("requireNoteOnOverride", Schema.Bool("Require a note when overriding")) }, new[] { "templateId", "rev" }, SetRulesAsync),
            Tool("set_template_risk_rule", "Set template risk rule", "The template's risk rule: blocked (a blocked field makes a version at risk) and up to 10 soon rules {stage: 'last' or a stage id, days 0-60}. Pass rev when the template already has a rule.", new[] { TemplateIdArg, ("rev", Schema.Int("The risk rule's rev from get_template; omit when it has none", 1)), ("blocked", Schema.Bool("A blocked field puts a version at risk")), ("soonRules", Schema.Array("[{stage: 'last' | stage id, days}]", Schema.Object(new[] { ("stage", Schema.Str("'last' or a stage id")), ("days", Schema.Int("0-60", 0)) }, "stage", "days"))) }, new[] { "templateId", "blocked", "soonRules" }, SetRiskRuleAsync),
            Tool("set_template_components", "Set template components", "The components a version of this template carries, in order (ids from list_components; at most one 'form'). Components left out are removed from the list (hidden), not deleted from the library.", new[] { TemplateIdArg, TemplateRevArg, ("components", Schema.Array("Component ids in order", Schema.Str("cmp_xxxxxxxx"))) }, new[] { "templateId", "templateRev", "components" }, SetComponentsAsync),
            Tool("add_stage", "Add stage", "Add a stage at the end of the template. Returns stageId.", new[] { TemplateIdArg, ("title", Schema.Str("Stage title")), ("description", Schema.Str("Stage description")), ("dependsOn", StageDeps()) }, new[] { "templateId", "title" }, AddStageAsync),
            Tool("update_stage", "Update stage", "Change a stage's title, description and/or dependencies.", new[] { TemplateIdArg, ("stageId", Schema.Str("Stage id")), RevArg, ("title", Schema.Str("New title")), ("description", Schema.Str("New description")), ("dependsOn", StageDeps()) }, new[] { "templateId", "stageId", "rev" }, UpdateStageAsync),
            Tool("set_stage_hidden", "Hide or restore stage", "Hide a stage (with its fields) or restore it. Nothing is deleted.", new[] { TemplateIdArg, ("stageId", Schema.Str("Stage id")), RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "templateId", "stageId", "rev", "hidden" }, SetStageHiddenAsync),
            Tool("move_stage", "Move stage", "Move a stage to a position (0 = first) among all stages; orders are renumbered 10, 20, ...", new[] { TemplateIdArg, TemplateRevArg, ("stageId", Schema.Str("Stage id")), ("toIndex", Schema.Int("Target position, 0-based", 0)) }, new[] { "templateId", "templateRev", "stageId", "toIndex" }, MoveStageAsync),
            Tool("duplicate_stage", "Duplicate stage", "Copy a stage right after itself with new ids for it and its fields (dependencies inside the stage follow the copies). Returns stageId.", new[] { TemplateIdArg, ("stageId", Schema.Str("Stage id")) }, new[] { "templateId", "stageId" }, DuplicateStageAsync),
            Tool("add_field", "Add field", "Add a field at the end of a stage. Value fields need performers (\"all\" or position ids); heading/info have none. Returns fieldId.", Schema.Props(new[] { TemplateIdArg, ("stageId", Schema.Str("Stage id")), ("type", Schema.Str("Field type id (get_field_types)")) }, FieldProps(), new[] { ("dependsOn", FieldDeps()) }), new[] { "templateId", "stageId", "type" }, AddFieldAsync),
            Tool("update_field", "Update field", "Change a field (not its type). defRev = the field's defRev; accessRev = its accessRev, needed when changing performers of a field that has them.", Schema.Props(new[] { TemplateIdArg, ("fieldId", Schema.Str("Field id")), ("defRev", Schema.Int("The field's defRev from get_template", 1)), ("accessRev", Schema.Int("The field's accessRev from get_template (when changing performers)", 1)) }, FieldProps(), new[] { ("dependsOn", FieldDeps()) }), new[] { "templateId", "fieldId", "defRev" }, UpdateFieldAsync),
            Tool("set_field_hidden", "Hide or restore field", "Hide a field or restore it. Nothing is deleted.", new[] { TemplateIdArg, ("fieldId", Schema.Str("Field id")), RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "templateId", "fieldId", "rev", "hidden" }, SetFieldHiddenAsync),
            Tool("move_field", "Move field", "Move a field to a position (0 = first) in its stage or in another stage (toStageId); the target stage's fields are renumbered.", new[] { TemplateIdArg, TemplateRevArg, ("fieldId", Schema.Str("Field id")), ("toStageId", Schema.Str("Target stage id (default: the field's stage)")), ("toIndex", Schema.Int("Target position, 0-based", 0)) }, new[] { "templateId", "templateRev", "fieldId", "toIndex" }, MoveFieldAsync),
            Tool("duplicate_field", "Duplicate field", "Copy a field right after itself (new id, label + \" (עותק)\", same performers). Returns fieldId.", new[] { TemplateIdArg, ("fieldId", Schema.Str("Field id")) }, new[] { "templateId", "fieldId" }, DuplicateFieldAsync),
            Tool("delete_template_stage", "Delete stage", "Permanently delete a stage and its fields from the template (dependencies on them are removed first). Needs confirm=true; prefer set_stage_hidden when unsure.", new[] { TemplateIdArg, TemplateRevArg, ("stageId", Schema.Str("Stage id")), ConfirmArg }, new[] { "templateId", "templateRev", "stageId" }, DeleteStageAsync, true),
            Tool("delete_template_field", "Delete field", "Permanently delete a field from the template (dependencies on it are removed first). Needs confirm=true; prefer set_field_hidden when unsure.", new[] { TemplateIdArg, TemplateRevArg, ("fieldId", Schema.Str("Field id")), ConfirmArg }, new[] { "templateId", "templateRev", "fieldId" }, DeleteFieldAsync, true)
        };

        private static string Tpl(ToolContext c) => c.Args.Id("templateId", "tpl");

        internal static void Patch(EditSession s, string path, JsObject partial, string? note)
        {
            JsObject current = ElementModel.ContentOf(DocumentPaths.GetAt(s.Working, path));
            JsObject next = (JsObject)Js.DeepClone(current)!;
            Js.AssignInto(next, partial);
            if (ElementModel.ContentEquals(current, next)) return;
            s.Patch(path, partial, note);
        }

        private static Task<JsObject> UpdateTemplateAsync(ToolContext c)
        {
            int rev = c.Args.Int("rev", 1);
            var partial = new JsObject();
            if (c.Args.OptionalString("name") is string name)
            {
                if (Js.Trim(name) == "") throw ToolFailure.Invalid("'name' must not be empty");
                partial.Set("name", name.Trim());
            }
            if (c.Args.OptionalString("description") is string d) partial.Set("description", d);
            if (partial.Count == 0) throw ToolFailure.Invalid("give name and/or description");
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) => { TemplateWriter.CheckRev(s, "def", rev, "The template details"); Patch(s, "def", partial, c.Args.Note); });
        }

        private static Task<JsObject> SetTemplateHiddenAsync(ToolContext c)
        {
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) => { TemplateWriter.CheckRev(s, "def", rev, "The template details"); Patch(s, "def", Js.Obj(("hidden", hidden)), c.Args.Note); });
        }

        private static Task<JsObject> SetRulesAsync(ToolContext c)
        {
            int rev = c.Args.Int("rev", 1);
            JsValue? gate = c.Args.Get("releaseGate");
            JsValue? note = c.Args.Get("requireNoteOnOverride");
            if (gate is null && note is null) throw ToolFailure.Invalid("give releaseGate and/or requireNoteOnOverride");
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) =>
            {
                TemplateWriter.CheckRev(s, "rules", rev, "The template rules");
                JsObject current = ElementModel.ContentOf(s.Get("rules"));
                JsObject next = FieldInput.Rules(current, gate, note);
                if (!ElementModel.ContentEquals(current, next)) s.Set("rules", next, c.Args.Note);
            });
        }

        private static Task<JsObject> SetRiskRuleAsync(ToolContext c)
        {
            int? rev = c.Args.OptionalInt("rev", 1);
            bool blocked = c.Args.Bool("blocked");
            JsArray soon = c.Args.Array("soonRules");
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) =>
            {
                JsValue? existing = s.Get("riskRule");
                if (existing is JsObject)
                {
                    if (rev is null) throw ToolFailure.Invalid("the template has a risk rule: pass its rev");
                    TemplateWriter.CheckRev(s, "riskRule", rev.Value, "The risk rule");
                }
                else if (rev is not null) throw new ToolFailure("conflict", "The template has no risk rule now (you passed rev " + rev + "). Read it again.");
                JsObject rule = FieldInput.RiskRule(blocked, soon, id => id);
                if (existing is JsObject && ElementModel.ContentEquals(ElementModel.ContentOf(existing), rule)) return;
                s.Set("riskRule", rule, c.Args.Note);
            });
        }

        private static Task<JsObject> SetComponentsAsync(ToolContext c)
        {
            int templateRev = c.Args.Int("templateRev", 1);
            JsArray list = c.Args.Array("components");
            var ids = new List<string>();
            foreach (JsValue v in list.Items)
            {
                if (!(v is JsString s && Domain.Ids.IdFactory.IsId(s.Value, "cmp"))) throw ToolFailure.Invalid("components must be component ids (cmp_xxxxxxxx)");
                if (ids.Contains(s.Value)) throw ToolFailure.Invalid("component listed twice: " + s.Value);
                ids.Add(s.Value);
            }
            return TemplateWriter.EditAsync(c, Tpl(c), templateRev, (s, _) =>
            {
                var current = s.Working.Get("components") as JsObject ?? new JsObject();
                for (int k = 0; k < ids.Count; k++)
                {
                    string path = "component:" + ids[k];
                    JsObject want = Js.Obj(("order", (k + 1) * 10), ("hidden", false));
                    JsValue? el = current.Get(ids[k]);
                    if (el is JsObject) { Patch(s, path, want, c.Args.Note); }
                    else s.Set(path, want, c.Args.Note);
                }
                foreach (string cid in current.Keys.ToList())
                {
                    if (ids.Contains(cid) || Js.Truthy(Js.Get(current.Get(cid), "hidden"))) continue;
                    s.Patch("component:" + cid, Js.Obj(("hidden", true)), c.Args.Note);
                }
            });
        }

        private static Task<JsObject> AddStageAsync(ToolContext c)
        {
            string title = c.Args.String("title");
            var props = Js.Obj(("title", title.Trim()), ("description", c.Args.OptionalString("description") ?? ""));
            if (c.Args.OptionalArray("dependsOn") is JsArray deps) props.Set("dependsOn", FieldInput.Dependencies(deps, "stageId", "stageId", id => id));
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, result) => result.Set("stageId", StructureOps.AddStage(s, props, c.Actor, c.Now(), c.Rng)));
        }

        private static Task<JsObject> UpdateStageAsync(ToolContext c)
        {
            string stageId = c.Args.Id("stageId", "stg");
            int rev = c.Args.Int("rev", 1);
            var partial = new JsObject();
            if (c.Args.OptionalString("title") is string t) partial.Set("title", t.Trim());
            if (c.Args.OptionalString("description") is string d) partial.Set("description", d);
            if (c.Args.OptionalArray("dependsOn") is JsArray deps) partial.Set("dependsOn", FieldInput.Dependencies(deps, "stageId", "stageId", id => id));
            if (partial.Count == 0) throw ToolFailure.Invalid("give title, description and/or dependsOn");
            string path = "stage:" + stageId + ".def";
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) => { TemplateWriter.CheckRev(s, path, rev, "Stage " + stageId); Patch(s, path, partial, c.Args.Note); });
        }

        private static Task<JsObject> SetStageHiddenAsync(ToolContext c)
        {
            string stageId = c.Args.Id("stageId", "stg");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            string path = "stage:" + stageId + ".def";
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) => { TemplateWriter.CheckRev(s, path, rev, "Stage " + stageId); Patch(s, path, Js.Obj(("hidden", hidden)), c.Args.Note); });
        }

        private static Task<JsObject> MoveStageAsync(ToolContext c)
        {
            int templateRev = c.Args.Int("templateRev", 1);
            string stageId = c.Args.Id("stageId", "stg");
            int index = c.Args.Int("toIndex", 0);
            return TemplateWriter.EditAsync(c, Tpl(c), templateRev, (s, _) => StructureOps.MoveStageTo(s, stageId, index));
        }

        private static Task<JsObject> DuplicateStageAsync(ToolContext c)
        {
            string stageId = c.Args.Id("stageId", "stg");
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, result) => result.Set("stageId", StructureOps.DuplicateStage(s, stageId, c.Actor, c.Now(), c.Rng)));
        }

        private static Task<JsObject> AddFieldAsync(ToolContext c)
        {
            string stageId = c.Args.Id("stageId", "stg");
            string type = c.Args.String("type");
            JsObject props = FieldInput.NewFieldProps(c.Args, type, c.Rng, "itemId", id => id);
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, result) => result.Set("fieldId", StructureOps.AddField(s, stageId, type, props, c.Actor, c.Now(), c.Rng)));
        }

        private static Task<JsObject> UpdateFieldAsync(ToolContext c)
        {
            string fieldId = c.Args.Id("fieldId", "itm");
            int defRev = c.Args.Int("defRev", 1);
            int? accessRev = c.Args.OptionalInt("accessRev", 1);
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) =>
            {
                string defPath = "item:" + fieldId + ".def";
                TemplateWriter.CheckRev(s, defPath, defRev, "Field " + fieldId);
                JsObject def = ElementModel.ContentOf(s.Get(defPath));
                string type = Js.ToJsString(def.Get("type"));
                var partial = new JsObject();
                if (c.Args.OptionalString("label") is string label) partial.Set("label", label);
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
                if (cfgIn is not null) partial.Set("config", FieldInput.Config(type, cfgIn, def.Get("config"), c.Rng));
                if (c.Args.OptionalArray("dependsOn") is JsArray deps) partial.Set("dependsOn", FieldInput.Dependencies(deps, "itemId", "itemId", id => id));
                JsValue? performers = c.Args.Get("performers");
                if (partial.Count == 0 && performers is null) throw ToolFailure.Invalid("give at least one property to change");
                if (partial.Count > 0) Patch(s, defPath, partial, c.Args.Note);
                if (performers is not null)
                {
                    if (FieldTypeCatalog.IsDisplayOnly(new JsString(type))) throw ToolFailure.Invalid("a " + type + " field is display only and has no performers");
                    string accessPath = "item:" + fieldId + ".access";
                    JsObject content = FieldInput.Performers(performers);
                    JsValue? access = s.Get(accessPath);
                    if (access is JsObject)
                    {
                        if (accessRev is null) throw ToolFailure.Invalid("changing performers needs accessRev (from get_template)");
                        TemplateWriter.CheckRev(s, accessPath, accessRev.Value, "The performers of field " + fieldId);
                        if (ElementModel.ContentEquals(ElementModel.ContentOf(access), content)) return;
                    }
                    s.Set(accessPath, content, c.Args.Note);
                }
            });
        }

        private static Task<JsObject> SetFieldHiddenAsync(ToolContext c)
        {
            string fieldId = c.Args.Id("fieldId", "itm");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            string path = "item:" + fieldId + ".def";
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, _) => { TemplateWriter.CheckRev(s, path, rev, "Field " + fieldId); Patch(s, path, Js.Obj(("hidden", hidden)), c.Args.Note); });
        }

        private static Task<JsObject> MoveFieldAsync(ToolContext c)
        {
            int templateRev = c.Args.Int("templateRev", 1);
            string fieldId = c.Args.Id("fieldId", "itm");
            string? toStage = c.Args.Has("toStageId") ? c.Args.Id("toStageId", "stg") : null;
            int index = c.Args.Int("toIndex", 0);
            return TemplateWriter.EditAsync(c, Tpl(c), templateRev, (s, _) =>
            {
                FoundItem f = DocumentPaths.FindItem(s.Working, fieldId) ?? throw ToolFailure.NotFound("Field " + fieldId + " not found");
                StructureOps.MoveFieldToStage(s, fieldId, toStage ?? Js.ToJsString(Js.Get(f.Stage, "id")), index);
            });
        }

        private static Task<JsObject> DuplicateFieldAsync(ToolContext c)
        {
            string fieldId = c.Args.Id("fieldId", "itm");
            return TemplateWriter.EditAsync(c, Tpl(c), null, (s, result) => result.Set("fieldId", StructureOps.DuplicateField(s, fieldId, c.Actor, c.Now(), c.Rng)));
        }

        private static Task<JsObject> DeleteStageAsync(ToolContext c)
        {
            int templateRev = c.Args.Int("templateRev", 1);
            string stageId = c.Args.Id("stageId", "stg");
            TemplateWriter.RequireConfirm(c);
            return TemplateWriter.EditAsync(c, Tpl(c), templateRev, (s, _) => StructureOps.DeleteStage(s, stageId));
        }

        private static Task<JsObject> DeleteFieldAsync(ToolContext c)
        {
            int templateRev = c.Args.Int("templateRev", 1);
            string fieldId = c.Args.Id("fieldId", "itm");
            TemplateWriter.RequireConfirm(c);
            return TemplateWriter.EditAsync(c, Tpl(c), templateRev, (s, _) => StructureOps.DeleteField(s, fieldId));
        }
    }
}
