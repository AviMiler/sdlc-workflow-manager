// Structure validation of a version before an agent save (docs/MCP_STAGE4B_PLAN.md decisions 4-5): the stage and field rules of the template validator (titles, ids, order, field type / config / requirement, mandatory performers valid for the type and approval kind, dependencies on visible fields and stages without cycles), with the positions already on a saved field exempt from the existence check, and the difference between the problems before and after a change.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>The problems of a version's stages and fields.</summary>
    public static class VersionStructureValidator
    {
        /// <summary>The positions a field already lists in the document as it was read (exempt from the existence check when kept); null for a new or damaged field.</summary>
        public static System.Func<string, ISet<string>?> SavedPositions(JsObject saved) => itemId =>
        {
            FoundItem? f = DocumentPaths.FindItem(saved, itemId);
            if (f is null) return null;
            PerformersSpec spec = TeamRules.PerformersSpecOf(f.Item);
            return spec.Damaged ? null : new HashSet<string>(spec.Positions, System.StringComparer.Ordinal);
        };

        /// <summary>Every problem of the structure of doc; exempt = SavedPositions of the document as read (plus the source's positions for a copy), positions = TemplateValidator.PositionsOf(settings).</summary>
        public static List<TemplateProblem> Validate(JsObject doc, System.Func<string, ISet<string>?> exempt, IReadOnlyDictionary<string, bool> positions)
        {
            var problems = new List<TemplateProblem>();
            void Add(string element, string code, string message) => problems.Add(new TemplateProblem(element, code, message));
            TemplateValidator.ValidateIds(doc, Add);
            TemplateValidator.ValidateStages(doc, positions, exempt, Add);
            return problems;
        }

        /// <summary>The problems of after that were not there before (same element, code and message).</summary>
        public static List<TemplateProblem> NewProblems(IReadOnlyList<TemplateProblem> before, IReadOnlyList<TemplateProblem> after)
        {
            var known = new HashSet<(string, string, string)>(before.Select(p => (p.Element, p.Code, p.Message)));
            return after.Where(p => !known.Contains((p.Element, p.Code, p.Message))).ToList();
        }
    }
}
