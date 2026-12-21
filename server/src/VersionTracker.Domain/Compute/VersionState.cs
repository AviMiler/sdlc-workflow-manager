// Version-level computed state (port of js/model/compute.js, SPEC §6): lifecycle, stage target date and lateness, stage state, progress, the dashboard state of a version (blocked fields, late stages, planned date passed), the stage it is in now, which stages are passed, and its health under the template's risk rule. Results are the JS-shaped objects the page computes.
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Compute
{
    /// <summary>Same behaviour as compute.js.</summary>
    public static class VersionState
    {
        private static readonly Regex Ymd = new Regex(@"^[0-9]{4}-[0-9]{2}-[0-9]{2}\z", RegexOptions.CultureInvariant);

        /// <summary>ACTIVE_VALUE: the stored status that means "active".</summary>
        public const string ActiveValue = "planning";

        /// <summary>isActiveStatus: anything but released / cancelled.</summary>
        public static bool IsActiveStatus(JsValue? status) => !Js.IsString(status, "released") && !Js.IsString(status, "cancelled");

        /// <summary>lifecycleOf: on_hold / released / cancelled as stored, anything else 'active'.</summary>
        public static string LifecycleOf(JsValue? status) =>
            status is JsString s && (s.Value == "on_hold" || s.Value == "released" || s.Value == "cancelled") ? s.Value : "active";

        /// <summary>isOnHold: still active, but never late.</summary>
        public static bool IsOnHold(JsValue? status) => Js.IsString(status, "on_hold");

        /// <summary>visibleStages: non-hidden stages by def.order (stable; missing order last).</summary>
        public static List<JsValue> VisibleStages(JsValue doc) => ReleaseGate.VisibleStages(doc);

        /// <summary>visibleValueItems: visible fields with a value (display-only excluded).</summary>
        public static List<JsValue> VisibleValueItems(JsValue stage) =>
            Js.ArrayOrEmpty(Js.Get(stage, "items"), "stage.items").Items
                .Where(i => !Js.Truthy(Js.Get(Js.Get(i, "def"), "hidden")) && !ItemCompletion.IsDisplayOnly(Js.Get(Js.Get(i, "def"), "type"))).ToList();

        private static bool IsHidden(JsValue stage) => Js.Truthy(Js.Get(Js.Get(stage, "def"), "hidden"));

        /// <summary>stageTarget: def.targetDate when it is "YYYY-MM-DD", else null.</summary>
        public static string? StageTarget(JsValue? stage)
        {
            JsValue? def = Js.Truthy(stage) ? Js.Get(stage, "def") : null;
            JsValue? t = Js.Truthy(def) ? Js.Get(def, "targetDate") : null;
            return t is JsString s && Ymd.IsMatch(s.Value) ? s.Value : null;
        }

        /// <summary>stageState: hidden; done (every counted field complete, at least one); blocked; in_progress; not_started.</summary>
        public static string StageState(JsValue stage)
        {
            if (IsHidden(stage)) return "hidden";
            List<JsValue> items = VisibleValueItems(stage);
            List<JsValue> counted = items.Where(FieldState.IsCounted).ToList();
            if (counted.Count > 0 && counted.All(FieldState.IsComplete)) return "done";
            if (items.Any(FieldState.IsBlocked)) return "blocked";
            if (items.Any(FieldState.IsFilled)) return "in_progress";
            return "not_started";
        }

        /// <summary>isStageOverdue: a visible stage past its target date that is not done.</summary>
        public static bool IsStageOverdue(JsValue stage, string now)
        {
            string? t = StageTarget(stage);
            if (t is null || string.CompareOrdinal(t, ComputeDates.TodayStr(now)) >= 0) return false;
            string state = StageState(stage);
            return state != "done" && state != "hidden";
        }

        /// <summary>isVersionStageOverdue: IsStageOverdue, except that nothing in an on-hold version is late.</summary>
        public static bool IsVersionStageOverdue(JsValue doc, JsValue stage, string now) =>
            !IsOnHold(MetaValue(Js.Get(doc, "meta"), "status")) && IsStageOverdue(stage, now);

        private static JsObject ProgressOf(IEnumerable<JsValue> stages)
        {
            int done = 0, total = 0;
            foreach (JsValue s in stages)
            {
                foreach (JsValue i in Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items.Where(FieldState.IsCounted))
                {
                    total++;
                    if (FieldState.IsComplete(i)) done++;
                }
            }
            double percent = total == 0 ? 0 : done == total ? 100 : System.Math.Min(99, JsRound((double)done / total * 100));
            return Js.Obj(("done", done), ("total", total), ("percent", percent));
        }

        /// <summary>Math.round: halves round up.</summary>
        private static double JsRound(double x) => System.Math.Floor(x + 0.5);

        /// <summary>versionProgress: {done, total, percent} over the visible stages.</summary>
        public static JsObject VersionProgress(JsValue doc) => ProgressOf(VisibleStages(doc));

        /// <summary>stageProgress: the same for one stage.</summary>
        public static JsObject StageProgress(JsValue stage) => ProgressOf(new[] { stage });

        /// <summary>versionState: {progress, stages:[{id,title,state}], blockedItems, overdueStages, pastDue, hasAlert}.</summary>
        public static JsObject Of(JsValue doc, string now)
        {
            var blocked = new JsArray();
            var overdue = new JsArray();
            var stages = new JsArray();
            foreach (JsValue s in Js.ArrayOrEmpty(Js.Get(doc, "stages"), "doc.stages").Items)
            {
                string state = StageState(s);
                if (state != "hidden")
                {
                    foreach (JsValue i in VisibleValueItems(s))
                    {
                        if (FieldState.IsBlocked(i)) blocked.Add(Js.Obj(("stageId", Js.Get(s, "id")), ("itemId", Js.Get(i, "id")), ("label", Js.Get(Js.Get(i, "def"), "label"))));
                    }
                    if (IsVersionStageOverdue(doc, s, now))
                    {
                        overdue.Add(Js.Obj(("stageId", Js.Get(s, "id")), ("itemId", JsNull.Instance), ("label", Js.Get(Js.Get(s, "def"), "title")), ("targetDate", StageTarget(s) is string t ? new JsString(t) : (JsValue)JsNull.Instance)));
                    }
                }
                stages.Add(Js.Obj(("id", Js.Get(s, "id")), ("title", Js.Get(Js.Get(s, "def"), "title")), ("state", state)));
            }
            JsValue? meta = Js.Get(doc, "meta");
            JsValue? planned = MetaValue(meta, "plannedRelease");
            JsValue? status = MetaValue(meta, "status");
            bool pastDue = Js.Truthy(planned) && JsCompare.Less(planned, new JsString(ComputeDates.TodayStr(now))) && IsActiveStatus(status) && !IsOnHold(status);
            return Js.Obj(("progress", VersionProgress(doc)), ("stages", stages), ("blockedItems", blocked), ("overdueStages", overdue), ("pastDue", pastDue),
                ("hasAlert", blocked.Count > 0 || overdue.Count > 0 || pastDue));
        }

        /// <summary>`meta &amp;&amp; meta[key] &amp;&amp; meta[key].value` (JS short-circuit result).</summary>
        private static JsValue? MetaValue(JsValue? meta, string key)
        {
            if (!Js.Truthy(meta)) return meta;
            JsValue? el = Js.Get(meta, key);
            return Js.Truthy(el) ? Js.Get(el, "value") : el;
        }

        private static int CountedVisible(JsValue s) => VisibleValueItems(s).Count(FieldState.IsCounted);

        /// <summary>stagePassed: done, or without a counted field.</summary>
        public static bool StagePassed(JsValue s) => StageState(s) == "done" || CountedVisible(s) == 0;

        /// <summary>stageForNow: {id, title, index (1-based), total, allDone} for the first visible stage not passed (the last when all are), or null without visible stages.</summary>
        public static JsObject? StageForNow(JsValue doc)
        {
            List<JsValue> stages = VisibleStages(doc);
            if (stages.Count == 0) return null;
            int at = stages.FindIndex(s => !StagePassed(s));
            int i = at == -1 ? stages.Count - 1 : at;
            return Js.Obj(("id", Js.Get(stages[i], "id")), ("title", Js.Get(Js.Get(stages[i], "def"), "title")), ("index", i + 1), ("total", stages.Count), ("allDone", at == -1));
        }

        /// <summary>lastStageDone: the last visible stage is passed (false without visible stages).</summary>
        public static bool LastStageDone(JsValue doc)
        {
            List<JsValue> stages = VisibleStages(doc);
            return stages.Count > 0 && StagePassed(stages[stages.Count - 1]);
        }

        /// <summary>stageDoneMap: 'last' and, per visible stage, its template stage id (else its own id; the first wins) -> passed.</summary>
        public static JsObject StageDoneMap(JsValue doc)
        {
            List<JsValue> stages = VisibleStages(doc);
            var output = new JsObject();
            if (stages.Count == 0) return output;
            output.Set("last", StagePassed(stages[stages.Count - 1]));
            foreach (JsValue s in stages)
            {
                JsValue? origin = Js.Get(s, "origin");
                JsValue? key = Js.Or(Js.And(origin, () => Js.Get(origin, "templateStageId")), () => Js.Get(s, "id"));
                string k = JsProps.Key(key);
                if (!output.Has(k)) output.Set(k, StagePassed(s));
            }
            return output;
        }

        /// <summary>
        /// versionHealth: released/cancelled as is; on_hold; late (planned date passed or a late stage); risk (a blocked field when the rule counts it, or any soon rule firing: a release from
        /// today through today+days while that rule's stage is not done); else ok. v = {status, plannedRelease, pastDue, blockedCount, overdueCount, stageDone, lastStageDone}.
        /// </summary>
        public static string Health(JsValue v, string now, JsValue? rule)
        {
            JsValue? status = Js.Get(v, "status");
            if (Js.IsString(status, "released") || Js.IsString(status, "cancelled")) return ((JsString)status!).Value;
            if (Js.IsString(status, "on_hold")) return "on_hold";
            if (Js.Truthy(Js.Get(v, "pastDue")) || Js.ToNumber(Js.Or(Js.Get(v, "overdueCount"), new JsNumber(0))) > 0) return "late";
            JsObject r = RiskRules.OrDefault(rule);
            string today = ComputeDates.TodayStr(now);
            JsValue? plannedRaw = Js.Get(v, "plannedRelease");
            JsValue? planned = Ymd.IsMatch(Js.ToJsString(Js.Or(plannedRaw, new JsString("")))) && JsCompare.LessOrEqual(new JsString(today), plannedRaw) ? plannedRaw : null;
            JsValue? stageDone = Js.Get(v, "stageDone");
            bool? Done(string stage)
            {
                if (Js.Truthy(stageDone) && stageDone is JsObject map && map.Get(stage) is JsBoolean b) return b.Value;
                return stage == "last" ? Js.StrictEquals(Js.Get(v, "lastStageDone"), JsBoolean.True) : (bool?)null;
            }
            bool soon = planned is not null && ((JsArray)r.Get("soonRules")!).Items.Any(x =>
                Done(((JsString)Js.Get(x, "stage")!).Value) == false && JsCompare.LessOrEqual(planned, new JsString(ComputeDates.AddDays(today, (int)((JsNumber)Js.Get(x, "days")!).Value))));
            bool blockedRisk = Js.Truthy(r.Get("blocked")) && Js.ToNumber(Js.Or(Js.Get(v, "blockedCount"), new JsNumber(0))) > 0;
            return blockedRisk || soon ? "risk" : "ok";
        }

        /// <summary>healthOfDoc: versionHealth of the saved document under the rule.</summary>
        public static string HealthOfDoc(JsValue doc, string now, JsValue? rule)
        {
            JsObject st = Of(doc, now);
            return Health(HealthInput(doc, st), now, rule);
        }

        /// <summary>The versionHealth input of a document and its versionState.</summary>
        public static JsObject HealthInput(JsValue doc, JsObject st)
        {
            JsValue? meta = Js.Get(doc, "meta");
            return Js.Obj(("status", Js.Get(Js.Get(meta, "status"), "value")), ("plannedRelease", Js.Get(Js.Get(meta, "plannedRelease"), "value")), ("pastDue", st.Get("pastDue")),
                ("blockedCount", ((JsArray)st.Get("blockedItems")!).Count), ("overdueCount", ((JsArray)st.Get("overdueStages")!).Count), ("stageDone", StageDoneMap(doc)));
        }
    }
}
