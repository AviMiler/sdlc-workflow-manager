// Version stage tools (docs/MCP_STAGE4B_PLAN.md §2): add, update, hide / restore, move and duplicate a stage of a version, as the structure tab does (js/model/structure.js over the page's session), through StructureWriter. Every edit of an existing stage needs the stage's rev; a different rev in the file is a conflict, never an overwrite.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The stage structure tools.</summary>
    public static class StructureStageTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) StageArg = ("stageId", Schema.Str("Stage id (stg_xxxxxxxx)"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Int("The stage's rev from get_version_structure; a different current value returns 'conflict'", 1));

        private static ToolSpec Tool(string name, string title, string description, IEnumerable<(string, JsObject)> props, string[] required, System.Func<ToolContext, Task<JsObject>> run) =>
            new ToolSpec(name, title, description, Schema.Object(Schema.Props(props, Schema.WriteCommon()), required), false, false, run);

        /// <summary>The stage tools in listing order.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            Tool("add_version_stage", "Add stage to version", "Add a stage at the end of the version (as \"+ שלב\" in the structure tab). Returns stageId; add fields with add_version_field. The target date is set with set_stage_target_date.",
                new[] { FileArg, ("title", Schema.Str("Stage title")), ("description", Schema.Str("Stage description")), ("dependsOn", TemplateEditTools.StageDeps()) }, new[] { "file", "title" }, AddAsync),
            Tool("update_version_stage", "Update version stage", "Change a stage's title, description and/or dependencies (a given dependsOn replaces the list).",
                new[] { FileArg, StageArg, RevArg, ("title", Schema.Str("New title")), ("description", Schema.Str("New description")), ("dependsOn", TemplateEditTools.StageDeps()) }, new[] { "file", "stageId", "rev" }, UpdateAsync),
            Tool("set_version_stage_hidden", "Hide or restore version stage", "Hide a stage of the version (with its fields; their values stay) or restore it. Nothing is deleted.",
                new[] { FileArg, StageArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "file", "stageId", "rev", "hidden" }, HiddenAsync),
            Tool("move_version_stage", "Move version stage", "Move a stage to a position (0 = first) among all stages, hidden ones included; orders are renumbered 10, 20, ... Returns the stage order after the move.",
                new[] { FileArg, StageArg, RevArg, ("toIndex", Schema.Int("Target position, 0-based", 0)) }, new[] { "file", "stageId", "rev", "toIndex" }, MoveAsync),
            Tool("duplicate_version_stage", "Duplicate version stage", "Copy a stage right after itself with its visible fields (new ids, empty values, no link to the template, dependencies inside the stage follow the copies, title + \" (עותק)\"). Returns stageId and the new fieldIds.",
                new[] { FileArg, StageArg }, new[] { "file", "stageId" }, DuplicateAsync)
        };

        private static string DefPath(string stageId) => "stage:" + stageId + ".def";

        private static JsValue StageOf(StructureEdit e, string stageId) =>
            DocumentPaths.FindStage(e.Session.Working, new JsString(stageId)) is JsValue s && Js.Truthy(s) ? s : throw ToolFailure.NotFound("No stage " + stageId + " in this version (get_version_structure lists the stages)");

        private static JsArray Order(IEnumerable<JsValue> nodes) => Js.StringArray(nodes.Select(n => Js.ToJsString(Js.Get(n, "id"))));

        private static Task<JsObject> AddAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string title = c.Args.String("title").Trim();
            JsObject props = Js.Obj(("title", title), ("description", c.Args.OptionalString("description") ?? ""));
            if (c.Args.OptionalArray("dependsOn") is JsArray deps) props.Set("dependsOn", FieldInput.Dependencies(deps, "stageId", "stageId", id => id));
            return StructureWriter.EditAsync(c, file, e =>
            {
                string id = StructureOps.AddStage(e.Session, props, c.Actor, c.Now(), c.Rng);
                e.PrimaryStage(id);
                e.Extras.Set("stageId", id);
                e.Extras.Set("rev", 1);
                e.Extras.Set("order", Js.Get(Js.Get(StageOf(e, id), "def"), "order"));
            });
        }

        private static Task<JsObject> UpdateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string stageId = c.Args.Id("stageId", "stg");
            int rev = c.Args.Int("rev", 1);
            var partial = new JsObject();
            if (c.Args.OptionalString("title") is string t) partial.Set("title", t.Trim());
            if (c.Args.OptionalString("description") is string d) partial.Set("description", d);
            if (c.Args.OptionalArray("dependsOn") is JsArray deps) partial.Set("dependsOn", FieldInput.Dependencies(deps, "stageId", "stageId", id => id));
            if (partial.Count == 0) throw ToolFailure.Invalid("give title, description and/or dependsOn");
            return StructureWriter.EditAsync(c, file, e =>
            {
                StageOf(e, stageId);
                FieldAccess.CheckRev(e.Session.Base, DefPath(stageId), rev, "Stage " + stageId);
                TemplateEditTools.Patch(e.Session, DefPath(stageId), partial, c.Args.Note);
                e.PrimaryStage(stageId);
                e.Extras.Set("stageId", stageId);
            });
        }

        private static Task<JsObject> HiddenAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string stageId = c.Args.Id("stageId", "stg");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            return StructureWriter.EditAsync(c, file, e =>
            {
                JsValue stage = StageOf(e, stageId);
                FieldAccess.CheckRev(e.Session.Base, DefPath(stageId), rev, "Stage " + stageId);
                TemplateEditTools.Patch(e.Session, DefPath(stageId), Js.Obj(("hidden", hidden)), c.Args.Note);
                e.Extras.Set("stageId", stageId);
                e.Extras.Set("hidden", hidden);
                int filled = StructureOps.ItemsOf(stage).Count(i => !Js.Truthy(Js.Get(Js.Get(i, "def"), "hidden")) && !Domain.Rules.ItemCompletion.IsDisplayOnly(Js.Get(Js.Get(i, "def"), "type")) && FieldState.IsFilled(i));
                if (hidden && filled > 0) e.Warnings.Add(filled + " field(s) of this stage hold values: they are kept but no longer counted while the stage is hidden.");
            });
        }

        private static Task<JsObject> MoveAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string stageId = c.Args.Id("stageId", "stg");
            int rev = c.Args.Int("rev", 1);
            int index = c.Args.Int("toIndex", 0);
            return StructureWriter.EditAsync(c, file, e =>
            {
                StageOf(e, stageId);
                FieldAccess.CheckRev(e.Session.Base, DefPath(stageId), rev, "Stage " + stageId);
                bool moved = StructureOps.MoveStageTo(e.Session, stageId, index);
                if (!moved) e.Extras.Set("message", "The stage is already at that position.");
                e.Extras.Set("stageId", stageId);
                e.Extras.Set("order", Order(StructureOps.StagesOf(e.Session.Working)));
            });
        }

        private static Task<JsObject> DuplicateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string stageId = c.Args.Id("stageId", "stg");
            return StructureWriter.EditAsync(c, file, e =>
            {
                JsValue source = StageOf(e, stageId);
                List<JsValue> sourceFields = StructureOps.ItemsOf(source).Where(i => !Js.Truthy(Js.Get(Js.Get(i, "def"), "hidden"))).ToList();
                string id = StructureOps.DuplicateStage(e.Session, stageId, c.Actor, c.Now(), c.Rng);
                List<JsValue> copies = StructureOps.ItemsOf(StageOf(e, id)).ToList();
                var saved = Domain.Versions.VersionStructureValidator.SavedPositions(e.Session.Base);
                for (int k = 0; k < copies.Count && k < sourceFields.Count; k++)
                    if (saved(Js.ToJsString(Js.Get(sourceFields[k], "id"))) is ISet<string> kept) e.Exempt[Js.ToJsString(Js.Get(copies[k], "id"))] = kept;
                e.Extras.Set("stageId", id);
                e.Extras.Set("fieldIds", Order(copies));
                e.Extras.Set("order", Order(StructureOps.StagesOf(e.Session.Working)));
            });
        }
    }
}
