// Pull-only right of a version manager (SPEC 5.2ב / 5.4): finds the stage / field additions of a version save that are faithful copies of what the version's template gained, and lets the manager tier stand in for version.structure.edit on exactly those paths.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>The template-pull rule.</summary>
    public static class TemplatePullRule
    {
        private const string StructureObject = "version.structure.edit";
        private const string StagePrefix = "stage:";
        private const string ItemPrefix = "item:";

        /// <summary>The requirements this rule may widen: version.structure.edit on a whole stage / field path.</summary>
        private static bool IsCandidate(Requirement r) =>
            (r.Path.StartsWith(StagePrefix, System.StringComparison.Ordinal) || r.Path.StartsWith(ItemPrefix, System.StringComparison.Ordinal))
            && r.AnyOf.Count == 1 && r.AnyOf[0] is ObjectAlternative o && o.Object == StructureObject;

        /// <summary>True when the save adds or deletes a stage or field, so the template is worth reading.</summary>
        public static bool Applies(RequiredResult required) => required.Requirements.Any(IsCandidate);

        /// <summary>
        /// Adds the manager tier of the STORED version as an alternative to every addition that matches the template. Nothing else is widened:
        /// edits, deletions, and additions that differ from the template still need version.structure.edit.
        /// </summary>
        public static void Widen(RequiredResult required, JsObject dirty, JsObject fresh, JsObject template)
        {
            HashSet<string> pulled = FaithfulAdds(dirty, fresh, template);
            PermissionScope scope = PermissionRules.ScopeOfVersion(fresh);
            for (int i = 0; i < required.Requirements.Count; i++)
            {
                Requirement r = required.Requirements[i];
                if (!IsCandidate(r) || !pulled.Contains(r.Path)) continue;
                required.Requirements[i] = r with { AnyOf = r.AnyOf.Append(TierAlternative.Manager(scope)).ToList() };
            }
        }

        /// <summary>
        /// The dirty paths that add exactly what a pull from the template would add: a stage or field the pull offers (visible in the template, not yet in the version),
        /// with the template's def and performers, an empty value, and (for a field) the matching version stage, existing or added by the same save.
        /// </summary>
        public static HashSet<string> FaithfulAdds(JsObject dirty, JsObject fresh, JsObject template)
        {
            PullDiff diff = TemplatePull.Diff(fresh, template);
            var result = new HashSet<string>(System.StringComparer.Ordinal);
            // field id -> (the version stage it belongs in, the template field)
            var fields = new Dictionary<string, (string StageId, JsObject Item)>(System.StringComparer.Ordinal);
            foreach (PullItem p in diff.Items) fields[Id(p.Item)] = (p.VersionStageId, p.Item);
            foreach (PullStage ps in diff.Stages)
            {
                string path = StagePrefix + Id(ps.Stage);
                if (!StageMatches(dirty.Get(path), ps.Stage)) continue;
                result.Add(path);
                foreach (JsObject item in ps.Items) fields[Id(item)] = (Id(ps.Stage), item);
            }
            foreach (KeyValuePair<string, (string StageId, JsObject Item)> f in fields)
            {
                string path = ItemPrefix + f.Key;
                if (FieldMatches(dirty.Get(path), f.Value.StageId, f.Value.Item)) result.Add(path);
            }
            return result;
        }

        private static string Id(JsValue? node) => Js.ToJsString(Js.Get(node, "id"));

        /// <summary>The content of a whole-element addition; null for a path the save does not hold, and for any other entry.</summary>
        private static JsObject? Addition(JsValue? entry) => entry is JsObject e && e.Get("baseRev") is JsNull ? e.Get("newContent") as JsObject : null;

        private static bool StageMatches(JsValue? entry, JsObject source)
        {
            JsObject? stage = Addition(entry);
            return stage is not null
                && OnlyKeys(stage, "id", "origin", "def", "items")
                && ElementModel.ContentEquals(stage.Get("id"), source.Get("id"))
                && ElementModel.ContentEquals(stage.Get("origin"), Js.Obj(("templateStageId", source.Get("id"))))
                && ElementHolds(stage.Get("def"), ElementModel.ContentOf(source.Get("def")))
                && stage.Get("items") is JsArray items && items.Items.Count == 0;
        }

        private static bool FieldMatches(JsValue? entry, string stageId, JsObject source)
        {
            JsObject? item = Addition(entry);
            if (item is null || !Js.IsString(Js.Get(entry, "parent"), stageId)) return false;
            // what a pull writes for this template field; only the element content is compared (who and when are the saver's)
            JsObject expected = VersionFactory.ItemFromTemplate(source, new Actor("", ""), "", VersionFactory.PerformersOf(source));
            return item.Keys.OrderBy(k => k, System.StringComparer.Ordinal).SequenceEqual(expected.Keys.OrderBy(k => k, System.StringComparer.Ordinal))
                && ElementModel.ContentEquals(item.Get("id"), expected.Get("id"))
                && ElementModel.ContentEquals(item.Get("origin"), expected.Get("origin"))
                && new[] { "def", "access", "value" }.All(k => !expected.Has(k) || ElementHolds(item.Get(k), ElementModel.ContentOf(expected.Get(k))));
        }

        /// <summary>An element carrying exactly this content (no child entries).</summary>
        private static bool ElementHolds(JsValue? element, JsObject content) =>
            element is JsObject o && !o.Has("entries") && ElementModel.ContentEquals(ElementModel.ContentOf(o), content);

        private static bool OnlyKeys(JsObject o, params string[] keys) => o.Keys.All(keys.Contains);
    }
}
