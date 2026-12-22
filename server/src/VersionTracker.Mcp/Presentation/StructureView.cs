// get_version_structure output (docs/MCP_STAGE4B_PLAN.md §2): the structure tab of a version as the builder shows it with "הצג מוסתרים" on: every stage and field in order, hidden ones marked, the rev of each element the structure tools take, who performs each field, the target dates, the positions nobody is assigned to, and the structure's current problems.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>The version structure view.</summary>
    public static class StructureView
    {
        private static JsValue Rev(JsValue? el) => Js.Get(el, "rev") ?? JsNull.Instance;

        /// <summary>One field with its revs, performers, whether it holds a value and who is waiting for it.</summary>
        public static JsObject Field(JsValue item, TeamIndex team)
        {
            JsObject f = Present.Field(item);
            if (FieldTypeCatalog.IsDisplayOnly(Js.Get(Js.Get(item, "def"), "type"))) { f.Set("displayOnly", true); return f; }
            f.Set("hasValue", FieldState.IsFilled(item));
            f.Set("waitingForStaffing", Js.StringArray(TeamRules.WaitingFor(item, team)));
            JsValue? origin = Js.Get(item, "origin");
            if (origin is JsObject) f.Set("fromTemplate", true);
            return f;
        }

        /// <summary>One stage with its fields (hidden included).</summary>
        public static JsObject Stage(JsValue stage, TeamIndex team)
        {
            JsValue? def = Js.Get(stage, "def");
            return Js.Obj(
                ("id", Js.Get(stage, "id")), ("rev", Rev(def)), ("title", Js.Get(def, "title")), ("description", Js.Get(def, "description") ?? new JsString("")),
                ("order", Js.Get(def, "order")), ("hidden", Js.Truthy(Js.Get(def, "hidden"))), ("targetDate", VersionState.StageTarget(stage) is string target ? new JsString(target) : JsNull.Instance),
                ("dependsOn", Js.Get(def, "dependsOn") ?? new JsArray()), ("fromTemplate", Js.Get(stage, "origin") is JsObject),
                ("fields", new JsArray(StructureOps.ItemsOf(stage).Select(i => (JsValue)Field(i, team)))));
        }

        /// <summary>The whole structure: rules, stages in order, unstaffed positions, fields without valid performers, current problems; candidates = dependency candidates for the id asked for (or null).</summary>
        public static JsObject Of(JsObject doc, string file, IReadOnlyDictionary<string, bool> positions, string? candidatesFor, System.Func<string, bool>? isActiveUser = null)
        {
            TeamIndex team = TeamRules.TeamIndexOf(doc);
            TeamIndex staffing = TeamRules.ActiveIndex(team, isActiveUser);
            JsValue? rules = doc.Get("rules");
            var output = Js.Obj(
                ("status", "ok"), ("file", file),
                ("rules", rules is JsObject ? Js.Obj(("rev", Rev(rules)), ("value", ElementModel.ContentOf(rules))) : JsNull.Instance),
                ("stages", new JsArray(StructureOps.StagesOf(doc).Select(s => (JsValue)Stage(s, staffing)))),
                ("unstaffedPositions", Js.StringArray(team.DamagedMap ? new List<string>() : TeamRules.UnstaffedPositions(doc, staffing))),
                ("fieldsWithoutPerformers", new JsArray(TeamRules.ItemsWithoutPerformers(doc).Select(x => (JsValue)x))),
                ("problems", new JsArray(VersionStructureValidator.Validate(doc, VersionStructureValidator.SavedPositions(doc), positions).Select(p => (JsValue)p.ToJs()))));
            if (candidatesFor is not null)
            {
                List<Candidate> list = candidatesFor.StartsWith("stg_", System.StringComparison.Ordinal) ? StructureOps.StageCandidates(doc, candidatesFor) : StructureOps.ItemCandidates(doc, candidatesFor);
                output.Set("dependencyCandidates", Js.Obj(("for", candidatesFor), ("candidates", new JsArray(list.Select(c => (JsValue)Js.Obj(("id", c.Id), ("label", c.Label)))))));
            }
            return output;
        }
    }
}
