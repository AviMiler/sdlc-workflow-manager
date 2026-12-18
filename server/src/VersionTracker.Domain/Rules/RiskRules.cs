// The shape of a template's risk rule (port of isSoonRule / isRiskRule in js/model/compute.js): exactly {blocked:boolean, soonRules:[{stage, days 0-60}]}, at most 10 rules, one per stage.
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Rules
{
    /// <summary>Risk rule validation.</summary>
    public static class RiskRules
    {
        /// <summary>The most soon-rules a risk rule may hold.</summary>
        public const int MaxSoonRules = 10;

        /// <summary>The largest "days" of a soon-rule.</summary>
        public const int MaxSoonDays = 60;

        /// <summary>isSoonRule: exactly {stage: non-empty string, days: integer 0-60}.</summary>
        public static bool IsSoonRule(JsValue? r)
        {
            if (r is not JsObject o || o.Count != 2 || !o.Has("stage") || !o.Has("days")) return false;
            return o.Get("stage") is JsString s && s.Value.Length > 0 && o.Get("days") is JsNumber d && System.Math.Floor(d.Value) == d.Value && d.Value >= 0 && d.Value <= MaxSoonDays;
        }

        /// <summary>isRiskRule: exactly {blocked:boolean, soonRules:[...]}, every soon-rule valid, at most 10, one per stage.</summary>
        public static bool IsRiskRule(JsValue? rule)
        {
            if (rule is not JsObject o || o.Count != 2 || !o.Has("blocked") || !o.Has("soonRules")) return false;
            if (o.Get("blocked") is not JsBoolean || o.Get("soonRules") is not JsArray rules || rules.Count > MaxSoonRules) return false;
            if (!rules.Items.All(IsSoonRule)) return false;
            return rules.Items.Select(r => ((JsString)((JsObject)r).Get("stage")!).Value).Distinct().Count() == rules.Count;
        }
    }
}
