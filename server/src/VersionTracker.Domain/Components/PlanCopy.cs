// Copying a deployment plan from another version (port of js/model/componentPlanCopy.js): what a source version offers for a target plan (records matched by component, section and column id), the preview counts and notes, the new records (new ids, statuses reset, order continuing the target's), and applying them to an edit session ("append" or "replace": the existing records are hidden, never deleted). Never writes to the source.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Components
{
    /// <summary>The preview and the records to add.</summary>
    public sealed record CopyPlan(JsObject Preview, List<NewPart> Adds);

    /// <summary>The result of applying a copy to a session.</summary>
    public sealed record CopyApplied(int Added, int Hidden);

    /// <summary>Same behaviour as js/model/componentPlanCopy.js.</summary>
    public static class PlanCopy
    {
        /// <summary>sourceCount: the visible records the version holds for the plan component (0 when none).</summary>
        public static int SourceCount(JsValue? srcDoc, string cmpId) => PlanRecords.Records(srcDoc, cmpId).Count;

        /// <summary>
        /// plan: the preview {total, sections:[{id,label,count}], skippedRecords, skippedCells, clearedPeople, damaged, removedInSource} and the records to add, per section in the source's order, numbered 1..n by their order.
        /// knownUser: true for a registered user (an unknown responsible is cleared).
        /// </summary>
        public static CopyPlan Plan(JsValue? srcDoc, JsValue? targetDoc, string cmpId, JsObject def, Func<string, bool> knownUser, Func<double>? rng = null)
        {
            var live = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            foreach (JsObject s in LibraryIndex.VisibleSections(def))
                live[Js.AsString(s.Get("id"))!] = new HashSet<string>(PlanRecords.ColumnsOf(s).Select(c => c.Key), StringComparer.Ordinal);
            List<PlanRecord> all = PlanRecords.Records(srcDoc, cmpId, true);
            int skippedRecords = 0, skippedCells = 0, clearedPeople = 0;
            var adds = new List<NewPart>();
            var baseOrder = new Dictionary<string, double>(StringComparer.Ordinal);
            var counts = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (PlanRecord r in all.Where(x => !x.Hidden))
            {
                if (!live.TryGetValue(r.SectionId, out HashSet<string>? cols)) { skippedRecords++; continue; }
                var cells = new JsObject();
                foreach (string k in r.Cells.Keys)
                {
                    if (cols.Contains(k)) cells.Set(k, r.Cells.Get(k));
                    else skippedCells++;
                }
                string? responsible = r.Responsible;
                if (responsible is not null && !knownUser(responsible)) { responsible = null; clearedPeople++; }
                if (!baseOrder.ContainsKey(r.SectionId)) baseOrder[r.SectionId] = PlanRecords.Records(targetDoc, cmpId, true, r.SectionId).Aggregate(0.0, (m, x) => Math.Max(m, x.Order));
                counts[r.SectionId] = (counts.TryGetValue(r.SectionId, out int c) ? c : 0) + 1;
                adds.Add(new NewPart(IdFactory.NewId("rec", rng), Js.Obj(("sectionId", r.SectionId), ("cells", cells), ("responsible", responsible is null ? JsNull.Instance : new JsString(responsible)), ("status", new JsObject()),
                    ("order", baseOrder[r.SectionId] + 10 * counts[r.SectionId]), ("hidden", false))));
            }
            var sections = new JsArray();
            foreach (JsObject s in LibraryIndex.VisibleSections(def))
            {
                string id = Js.AsString(s.Get("id"))!;
                if (counts.TryGetValue(id, out int n) && n > 0) sections.Add(Js.Obj(("id", id), ("label", s.Get("label")), ("count", n)));
            }
            JsObject preview = Js.Obj(("total", adds.Count), ("sections", sections), ("skippedRecords", skippedRecords), ("skippedCells", skippedCells), ("clearedPeople", clearedPeople),
                ("damaged", PlanRecords.SkippedCount(srcDoc, cmpId)), ("removedInSource", all.Count(r => r.Hidden)));
            return new CopyPlan(preview, adds);
        }

        /// <summary>apply: puts the copy into a session (nothing is saved here): the new records, and for "replace" the existing visible records of the plan marked hidden.</summary>
        public static CopyApplied Apply(EditSession session, string cmpId, CopyPlan copy, string mode)
        {
            int hidden = 0;
            if (mode == "replace")
            {
                foreach (PlanRecord r in PlanRecords.Records(session.Working, cmpId))
                {
                    string path = PlanRecords.Path(cmpId, r.Id);
                    JsObject content = PlanRecords.Read(r.Id, (JsObject)session.Get(path)!).Content();
                    content.Set("hidden", true);
                    session.Set(path, content);
                    hidden++;
                }
            }
            foreach (NewPart n in copy.Adds) session.Set(PlanRecords.Path(cmpId, n.Id), n.Content);
            return new CopyApplied(copy.Adds.Count, hidden);
        }
    }
}
