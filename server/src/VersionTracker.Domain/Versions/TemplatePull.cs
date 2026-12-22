// Pulling what a template gained into an existing version (port of pullDiff and applyPull in js/model/versions.js): the template stages and fields the version lacks, and adding the chosen ones to an editing session.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>A template stage the version lacks, with the template fields it would bring.</summary>
    public sealed record PullStage(JsObject Stage, IReadOnlyList<JsObject> Items);

    /// <summary>A template field the version lacks, in a stage the version already has (VersionStageId).</summary>
    public sealed record PullItem(string VersionStageId, JsObject Stage, JsObject Item);

    /// <summary>pullDiff's result.</summary>
    public sealed record PullDiff(IReadOnlyList<PullStage> Stages, IReadOnlyList<PullItem> Items)
    {
        /// <summary>Nothing to pull.</summary>
        public bool IsEmpty => Stages.Count == 0 && Items.Count == 0;

        /// <summary>{stages:[{stage, items}], items:[{versionStageId, stage, item}], isEmpty} as the JS returns it.</summary>
        public JsObject ToJs() => Js.Obj(
            ("stages", new JsArray(Stages.Select(s => (JsValue)Js.Obj(("stage", s.Stage), ("items", new JsArray(s.Items)))))),
            ("items", new JsArray(Items.Select(i => (JsValue)Js.Obj(("versionStageId", i.VersionStageId), ("stage", i.Stage), ("item", i.Item))))),
            ("isEmpty", IsEmpty));
    }

    /// <summary>What to pull: template stage ids and template field ids. ItemIds null = "all visible fields of the selected stages".</summary>
    public sealed record PullSelection(IReadOnlyList<string>? StageIds, IReadOnlyList<string>? ItemIds);

    /// <summary>A chosen field that was not added (reason 'no-performers' | 'dependency-cycle' | 'stage-not-selected').</summary>
    public sealed record PullSkip(string Id, string Reason);

    /// <summary>applyPull's result.</summary>
    public sealed record PullResult(List<string> AddedStages, List<string> AddedItems, List<PullSkip> Skipped)
    {
        /// <summary>{addedStages, addedItems, skipped:[{id, reason}]}.</summary>
        public JsObject ToJs() => Js.Obj(("addedStages", Js.StringArray(AddedStages)), ("addedItems", Js.StringArray(AddedItems)),
            ("skipped", new JsArray(Skipped.Select(s => (JsValue)Js.Obj(("id", s.Id), ("reason", s.Reason))))));
    }

    /// <summary>Same behaviour as pullDiff / applyPull in js/model/versions.js.</summary>
    public static class TemplatePull
    {
        private static bool Hidden(JsValue? node) => Js.Truthy(Js.Get(Js.Get(node, "def"), "hidden"));

        private static string Id(JsValue? node) => Js.ToJsString(Js.Get(node, "id"));

        /// <summary>pullDiff: stages whose id is in no version stage origin, and fields whose id is in no version field origin (in version stages that exist). Template-hidden stages and fields are left out unless includeHidden.</summary>
        public static PullDiff Diff(JsObject versionDoc, JsObject tplDoc, bool includeHidden = false)
        {
            var knownStages = new Dictionary<string, JsValue>(System.StringComparer.Ordinal);
            var knownItems = new HashSet<string>(System.StringComparer.Ordinal);
            foreach (JsValue s in Js.ArrayOrEmpty(versionDoc.Get("stages"), "versionDoc.stages").Items)
            {
                JsValue? origin = Js.Get(s, "origin");
                if (Js.Truthy(origin) && Js.Truthy(Js.Get(origin, "templateStageId"))) knownStages[Js.ToJsString(Js.Get(origin, "templateStageId"))] = s;
                foreach (JsValue i in Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items)
                {
                    JsValue? io = Js.Get(i, "origin");
                    if (Js.Truthy(io) && Js.Truthy(Js.Get(io, "templateItemId"))) knownItems.Add(Js.ToJsString(Js.Get(io, "templateItemId")));
                }
            }
            var stages = new List<PullStage>();
            var items = new List<PullItem>();
            foreach (JsValue t in Js.ArrayOrEmpty(tplDoc.Get("stages"), "tplDoc.stages").Items)
            {
                var ts = (JsObject)t;
                if (Hidden(ts) && !includeHidden) continue;
                List<JsObject> visible = Js.ArrayOrEmpty(ts.Get("items"), "stage.items").Items.Where(i => includeHidden || !Hidden(i)).Select(i => (JsObject)i).ToList();
                if (!knownStages.TryGetValue(Id(ts), out JsValue? vs))
                {
                    stages.Add(new PullStage(ts, visible));
                    continue;
                }
                foreach (JsObject i in visible.Where(i => !knownItems.Contains(Id(i)))) items.Add(new PullItem(Id(vs), ts, i));
            }
            return new PullDiff(stages, items);
        }

        /// <summary>The document as it would be with one more field in a stage (a read-only view, for the cycle check).</summary>
        private static JsObject WithField(JsObject doc, string stageId, JsObject item) => Js.Obj(("stages", new JsArray(Js.ArrayOrEmpty(doc.Get("stages"), "doc.stages").Items.Select(s =>
        {
            if (Id(s) != stageId) return s;
            var stage = new JsObject();
            Js.AssignInto(stage, s);
            stage.Set("items", new JsArray(Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items.Append(item)));
            return (JsValue)stage;
        }))));

        /// <summary>Adds one chosen template field to a stage of the version, unless it cannot be taken. before = the version as it was when the pull started.</summary>
        private static void AddField(EditSession session, JsObject before, string versionStageId, JsObject source, Actor actor, string now, PullResult result)
        {
            if (TeamRules.PerformersSpecOf(source).Damaged)
            {
                result.Skipped.Add(new PullSkip(Id(source), "no-performers"));
                return;
            }
            JsObject item = VersionFactory.ItemFromTemplate(source, actor, now, VersionFactory.PerformersOf(source));
            if (DependencyCycles.NewDeadlock(before, WithField(session.Working, versionStageId, item)).Count > 0)
            {
                result.Skipped.Add(new PullSkip(Id(source), "dependency-cycle"));
                return;
            }
            session.AddItem(versionStageId, item);
            result.AddedItems.Add(Id(source));
        }

        /// <summary>
        /// applyPull: adds the selected template stages / fields to a version session as whole new elements (ids and origin links kept); nothing existing is touched. Fields of a selected new stage are all
        /// added (the visible ones) unless ItemIds is given. A field whose performers are missing or invalid is not copied ('no-performers'), nor one whose addition would close a dependency cycle ('dependency-cycle'); a chosen field of an unselected new stage is 'stage-not-selected'.
        /// </summary>
        public static PullResult Apply(EditSession session, JsObject tplDoc, PullSelection selection, Actor actor, string now)
        {
            IReadOnlyList<string> stageIds = selection.StageIds ?? new string[0];
            IReadOnlyList<string>? itemIds = selection.ItemIds;
            PullDiff diff = Diff(session.Working, tplDoc, true);
            var result = new PullResult(new List<string>(), new List<string>(), new List<PullSkip>());
            var before = (JsObject)Js.DeepClone(session.Working)!;
            foreach (PullStage ps in diff.Stages)
            {
                string stageId = Id(ps.Stage);
                if (!stageIds.Contains(stageId))
                {
                    foreach (JsObject i in ps.Items.Where(i => itemIds is not null && itemIds.Contains(Id(i)))) result.Skipped.Add(new PullSkip(Id(i), "stage-not-selected"));
                    continue;
                }
                session.AddStage(VersionFactory.StageFromTemplate(ps.Stage, actor, now));
                result.AddedStages.Add(stageId);
                foreach (JsObject i in ps.Items.Where(i => itemIds is not null ? itemIds.Contains(Id(i)) : !Hidden(i))) AddField(session, before, stageId, i, actor, now, result);
            }
            foreach (PullItem pi in diff.Items)
            {
                if (itemIds is null || !itemIds.Contains(Id(pi.Item))) continue;
                AddField(session, before, pi.VersionStageId, pi.Item, actor, now, result);
            }
            return result;
        }
    }
}
