// The records of a deployment plan in a version (port of js/model/componentPlan.js without the CSV and print tables): `componentData.<cmp>.records.<rec>` read in execution order, numbering per section, a new record, the order written by a move (only the moved record), the status of a record per environment, the filters, "done X of Y" per environment and the visible record count of each section.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>One record of a plan: its stored element and normalized content.</summary>
    public sealed record PlanRecord(string Id, JsObject El, string SectionId, JsObject Cells, string? Responsible, JsObject Status, double Order, bool Hidden)
    {
        /// <summary>The content to write for this record (keys in the order the page writes them).</summary>
        public JsObject Content() => Js.Obj(("sectionId", SectionId), ("cells", Js.DeepClone(Cells)), ("responsible", Responsible is null ? JsNull.Instance : new JsString(Responsible)), ("status", Js.DeepClone(Status)), ("order", Order), ("hidden", Hidden));
    }

    /// <summary>The plan filter: responsible '' | 'me' | a user id; env '' (any visible environment) | an env id; status '' | a status id.</summary>
    public sealed record PlanFilter(string Responsible = "", string Env = "", string Status = "")
    {
        /// <summary>isFiltering: any filter is set.</summary>
        public bool IsFiltering => Responsible.Length > 0 || Env.Length > 0 || Status.Length > 0;
    }

    /// <summary>"Done X of Y" for one environment.</summary>
    public sealed record EnvProgress(string Id, string Label, int Done, int Total);

    /// <summary>Same behaviour as js/model/componentPlan.js (the data half).</summary>
    public static class PlanRecords
    {
        /// <summary>The dirty path of a record.</summary>
        public static string Path(string cmpId, string recId) => "cmp:" + cmpId + ".rec:" + recId;

        private static double Num(JsValue? v) => v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : 0;

        /// <summary>mapOf: the stored records map of a component (empty when absent).</summary>
        public static JsObject MapOf(JsValue? doc, string cmpId)
        {
            JsValue? d = Js.Truthy(doc) && Js.Get(doc, "componentData") is JsObject all ? all.Get(cmpId) : null;
            return d is JsObject o && o.Get("records") is JsObject r ? r : new JsObject();
        }

        private static bool Sound(JsObject m, string id) => IdFactory.IsId(id, "rec") && m.Get(id) is JsObject el && IdFactory.IsId(el.Get("sectionId") is JsString s ? s.Value : null, "sec");

        /// <summary>contentOf: a record element's content, normalized.</summary>
        public static PlanRecord Read(string id, JsObject el) => new PlanRecord(id, el, Js.ToJsString(Js.Or(el.Get("sectionId"), new JsString(""))),
            el.Get("cells") is JsObject cells ? (JsObject)Js.DeepClone(cells)! : new JsObject(),
            el.Get("responsible") is JsString r && r.Value.Length > 0 ? r.Value : null,
            el.Get("status") is JsObject st ? (JsObject)Js.DeepClone(st)! : new JsObject(), Num(el.Get("order")), Js.StrictEquals(el.Get("hidden"), JsBoolean.True));

        /// <summary>records: the records in execution order (order, creation time, id); damaged entries skipped; hidden ones and one section on request.</summary>
        public static List<PlanRecord> Records(JsValue? doc, string cmpId, bool includeHidden = false, string? sectionId = null)
        {
            JsObject m = MapOf(doc, cmpId);
            string At(PlanRecord r) => Js.ToJsString(Js.Or(r.El.Get("at"), new JsString("")));
            return m.Keys.Where(id => Sound(m, id)).Select(id => Read(id, (JsObject)m.Get(id)!)).Where(r => includeHidden || !r.Hidden).Where(r => sectionId is null || r.SectionId == sectionId)
                .Select((r, i) => (r, i)).OrderBy(p => p.r.Order).ThenBy(p => At(p.r), StringComparer.Ordinal).ThenBy(p => p.r.Id, StringComparer.Ordinal).ThenBy(p => p.i).Select(p => p.r).ToList();
        }

        /// <summary>skippedCount: records skipped as damaged.</summary>
        public static int SkippedCount(JsValue? doc, string cmpId)
        {
            JsObject m = MapOf(doc, cmpId);
            return m.Keys.Count(id => !Sound(m, id));
        }

        /// <summary>numbers: the execution number of every visible record of one section (1, 2, 3...); hidden records have none.</summary>
        public static Dictionary<string, int> Numbers(IEnumerable<PlanRecord> sectionRecords)
        {
            var output = new Dictionary<string, int>(StringComparer.Ordinal);
            int n = 0;
            foreach (PlanRecord r in sectionRecords) if (!r.Hidden) output[r.Id] = ++n;
            return output;
        }

        /// <summary>newRecord: a new, empty record at the end of the section (not stored).</summary>
        public static NewPart NewRecord(JsValue? doc, string cmpId, string sectionId, Func<double>? rng = null)
        {
            double order = Records(doc, cmpId, true, sectionId).Aggregate(0.0, (m, r) => Math.Max(m, r.Order)) + 10;
            return new NewPart(IdFactory.NewId("rec", rng), Js.Obj(("sectionId", sectionId), ("cells", new JsObject()), ("responsible", JsNull.Instance), ("status", new JsObject()), ("order", order), ("hidden", false)));
        }

        /// <summary>moveOrder: the new order of a record moved to `index` among the visible records of its section (a value between its new neighbours); null when it would not move.</summary>
        public static double? MoveOrder(IReadOnlyList<PlanRecord> visible, string id, int index)
        {
            int from = visible.ToList().FindIndex(r => r.Id == id);
            if (from == -1) return null;
            List<PlanRecord> rest = visible.Where(r => r.Id != id).ToList();
            int to = Math.Max(0, Math.Min(rest.Count, index));
            if (to == from) return null;
            PlanRecord? prev = to - 1 >= 0 ? rest[to - 1] : null;
            PlanRecord? next = to < rest.Count ? rest[to] : null;
            if (prev is not null && next is not null) return (prev.Order + next.Order) / 2;
            if (prev is not null) return prev.Order + 10;
            if (next is not null) return next.Order - 10;
            return null;
        }

        /// <summary>statusOf: the stored status of a record in an environment when the plan still defines it (hidden statuses too), else the default status.</summary>
        public static string? StatusOf(JsObject def, PlanRecord rec, string envId)
        {
            string? s = rec.Status.Get(envId) is JsString v && v.Value.Length > 0 ? v.Value : null;
            if (s is not null && ((JsArray)def.Get("statuses")!).Items.Any(x => Js.IsString(Js.Get(x, "id"), s))) return s;
            return LibraryIndex.DefaultStatus(def);
        }

        /// <summary>isDone: the status is marked "done".</summary>
        public static bool IsDone(JsObject def, string? statusId) => ((JsArray)def.Get("statuses")!).Items.Any(x => Js.IsString(Js.Get(x, "id"), statusId ?? "\0") && Js.Truthy(Js.Get(x, "done")));

        /// <summary>statusLabel: the label of a status ('' for none).</summary>
        public static string StatusLabel(JsObject def, string? statusId) =>
            ((JsArray)def.Get("statuses")!).Items.FirstOrDefault(x => statusId is not null && Js.IsString(Js.Get(x, "id"), statusId)) is JsValue s ? Js.ToJsString(Js.Get(s, "label")) : "";

        /// <summary>matches: the record passes the filter: responsible ('me' = the viewer), and the status in the chosen environment (any visible environment when none is chosen).</summary>
        public static bool Matches(JsObject def, PlanRecord rec, PlanFilter? f, IReadOnlyList<JsObject> envs, string? viewerId)
        {
            if (f is null) return true;
            if (f.Responsible == "me" ? rec.Responsible != (viewerId ?? null) || string.IsNullOrEmpty(viewerId) : f.Responsible.Length > 0 && rec.Responsible != f.Responsible) return false;
            if (f.Status.Length == 0) return true;
            IEnumerable<string> envIds = f.Env.Length > 0 ? new[] { f.Env } : envs.Select(e => Js.AsString(e.Get("id"))!);
            return envIds.Any(e => StatusOf(def, rec, e) == f.Status);
        }

        /// <summary>progress: "done X of Y" per visible environment over the visible records of the visible sections.</summary>
        public static List<EnvProgress> Progress(JsValue? doc, string cmpId, JsObject def, JsArray? environments)
        {
            var live = new HashSet<string>(LibraryIndex.VisibleSections(def).Select(s => Js.AsString(s.Get("id"))!), StringComparer.Ordinal);
            List<PlanRecord> recs = Records(doc, cmpId).Where(r => live.Contains(r.SectionId)).ToList();
            return LibraryIndex.VisibleEnvironments(environments).Select(e => new EnvProgress(Js.AsString(e.Get("id"))!, Js.ToJsString(e.Get("label")), recs.Count(r => IsDone(def, StatusOf(def, r, Js.AsString(e.Get("id"))!))), recs.Count)).ToList();
        }

        /// <summary>sectionCounts: how many visible records each visible section holds.</summary>
        public static List<(string Id, string Label, int Count)> SectionCounts(JsValue? doc, string cmpId, JsObject def) =>
            LibraryIndex.VisibleSections(def).Select(s => (Js.AsString(s.Get("id"))!, Js.ToJsString(s.Get("label")), Records(doc, cmpId, false, Js.AsString(s.Get("id"))).Count)).ToList();

        /// <summary>columnsOf: the visible columns of a section as list_table columns (key = column id).</summary>
        public static List<ListColumn> ColumnsOf(JsObject section) => ListText.ColumnsFor("list_table", Js.Obj(("columns", section.Get("columns"))));
    }
}
