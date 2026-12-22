// The write path of the version structure tools (docs/MCP_STAGE4B_PLAN.md decisions 4, 5 and 10): the change is built in an EditSession over a fresh read, the stages and fields it touched are validated (a problem on a touched element blocks, a new problem elsewhere comes back as a warning, an old one is not mentioned; an edit that introduces a dependency deadlock is refused), team warnings are added, then VersionWriter saves or, with dry_run, asks the server's authorizer.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Users;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>What a structure edit builds: the session and the result details, the elements the tool edits on purpose (their old problems block too) and positions a copy inherits.</summary>
    public sealed class StructureEdit
    {
        /// <summary>Creates the edit state.</summary>
        public StructureEdit(EditSession session, JsObject extras)
        {
            Session = session;
            Extras = extras;
        }

        /// <summary>The editing session over the fresh read.</summary>
        public EditSession Session { get; }

        /// <summary>Result details (and 'message' for the unchanged case).</summary>
        public JsObject Extras { get; }

        /// <summary>Element paths ("stage:x.def", "item:y.def", "item:y.access") that are validated even for problems they had before.</summary>
        public HashSet<string> Primary { get; } = new HashSet<string>(StringComparer.Ordinal);

        /// <summary>Field id -> positions its performers may keep without the existence check (a copy keeps its source's).</summary>
        public Dictionary<string, ISet<string>> Exempt { get; } = new Dictionary<string, ISet<string>>(StringComparer.Ordinal);

        /// <summary>Warnings of the tool itself (added to the validation and team warnings).</summary>
        public JsArray Warnings { get; } = new JsArray();

        /// <summary>Marks a stage definition as edited on purpose.</summary>
        public void PrimaryStage(string stageId) => Primary.Add("stage:" + stageId + ".def");

        /// <summary>Marks a field (definition and performers) as edited on purpose.</summary>
        public void PrimaryField(string fieldId)
        {
            Primary.Add("item:" + fieldId + ".def");
            Primary.Add("item:" + fieldId + ".access");
        }
    }

    /// <summary>The shared pipeline.</summary>
    public static class StructureWriter
    {
        private static string PositionText(IEnumerable<string> ids) => string.Join(", ", ids);

        /// <summary>Team warnings of a change: positions that now have fields and nobody assigned, and positions that no field uses any more but still have team members.</summary>
        public static IEnumerable<string> TeamWarnings(JsObject before, JsObject after, System.Func<string, bool>? isActiveUser = null)
        {
            TeamIndex teamBefore = TeamRules.ActiveIndex(TeamRules.TeamIndexOf(before), isActiveUser);
            TeamIndex teamAfter = TeamRules.ActiveIndex(TeamRules.TeamIndexOf(after), isActiveUser);
            if (teamAfter.DamagedMap) yield break;
            List<string> unstaffedBefore = TeamRules.UnstaffedPositions(before, teamBefore);
            List<string> newlyUnstaffed = TeamRules.UnstaffedPositions(after, teamAfter).Where(p => !unstaffedBefore.Contains(p)).ToList();
            if (newlyUnstaffed.Count > 0)
                yield return "No one is assigned to " + PositionText(newlyUnstaffed) + " in this version's team: the fields of that position stay locked until someone is (assign_team).";
            List<string> usedAfter = TeamRules.PositionsOfDoc(after);
            TeamIndex everyone = TeamRules.TeamIndexOf(after);
            List<string> dropped = TeamRules.PositionsOfDoc(before).Where(p => !usedAfter.Contains(p) && everyone.UsersAt(p).Count > 0).ToList();
            if (dropped.Count > 0)
                yield return "No field of the version uses " + PositionText(dropped) + " any more; its team members stay on the team (unassign_team removes them).";
        }

        /// <summary>
        /// Reads the version, builds the change, validates it, saves (or dry-runs). Nothing to change = 'unchanged'. A problem on an edited element = 'invalid' with problems (and warnings); nothing is written.
        /// </summary>
        public static async Task<JsObject> EditAsync(ToolContext ctx, string file, Action<StructureEdit> build)
        {
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            IReadOnlyDictionary<string, bool> positions = TemplateValidator.PositionsOf(await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false));
            List<TemplateProblem> before = VersionStructureValidator.Validate(doc, VersionStructureValidator.SavedPositions(doc), positions);
            return await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                var edit = new StructureEdit(session, extras);
                build(edit);
                if (session.Dirty.Count == 0) return;
                Func<string, ISet<string>?> saved = VersionStructureValidator.SavedPositions(session.Base);
                List<TemplateProblem> after = VersionStructureValidator.Validate(session.Working, id => saved(id) ?? (edit.Exempt.TryGetValue(id, out ISet<string>? e) ? e : null), positions);
                HashSet<string> touched = TemplateWriter.Touched(session.Dirty);
                List<TemplateProblem> added = VersionStructureValidator.NewProblems(before, after);
                // the validator's cycle rule is the one for CHOOSING dependencies; any other edit is judged by the deadlock it would really cause, as in the page
                bool choosesDependencies = ctx.Args.Has("dependsOn");
                List<TemplateProblem> errors = after.Where(p => touched.Contains(p.Element) && (p.Code == TemplateValidator.MixedCycle
                    ? choosesDependencies && added.Contains(p)
                    : edit.Primary.Contains(p.Element) || added.Contains(p))).ToList();
                errors.AddRange(DependencyCycles.Problems(session.Base, session.Working));
                var warnings = new JsArray(edit.Warnings.Items);
                foreach (JsValue w in added.Where(p => !errors.Contains(p) && !touched.Contains(p.Element)).Select(p => (JsValue)Js.Obj(("at", p.Element), ("code", p.Code), ("message", p.Message)))) warnings.Add(w);
                foreach (string w in TeamWarnings(session.Base, session.Working, UserRules.ActiveCheck(ctx.Gate.UsersDoc))) warnings.Add(w);
                if (errors.Count > 0)
                    throw ToolFailure.Invalid("The change would leave the structure invalid; nothing was written.", Js.Obj(("problems", new JsArray(errors.Select(p => (JsValue)p.ToJs()))), ("warnings", warnings)));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }
    }
}
