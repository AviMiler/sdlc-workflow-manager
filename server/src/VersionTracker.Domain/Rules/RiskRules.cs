// The shape of a template's risk rule (port of isSoonRule / isRiskRule / riskRuleOrDefault in js/model/compute.js and riskRuleOf in templates.js): exactly {blocked:boolean, soonRules:[{stage, days 0-60}]}, at most 10 rules, one per stage; an invalid rule (or a hidden template) reads as the whole default.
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

        /// <summary>DEFAULT_RISK_RULE's soon-rule days (HEALTH_SOON_DAYS).</summary>
        public const int DefaultSoonDays = 7;

        /// <summary>riskRuleOrDefault: a fresh copy of the rule when valid, else the default {blocked:true, soonRules:[{stage:'last', days:7}]} as a whole.</summary>
        public static JsObject OrDefault(JsValue? rule)
        {
            if (!IsRiskRule(rule)) return Js.Obj(("blocked", true), ("soonRules", new JsArray(new JsValue[] { Js.Obj(("stage", "last"), ("days", DefaultSoonDays)) })));
            var soon = ((JsArray)Js.Get(rule, "soonRules")!).Items.Select(r => (JsValue)Js.Obj(("stage", Js.Get(r, "stage")), ("days", Js.Get(r, "days"))));
            return Js.Obj(("blocked", Js.Get(rule, "blocked")), ("soonRules", new JsArray(soon)));
        }

        /// <summary>templates.riskRuleOf: the rule of a template document (its riskRule element's content), the default for a hidden template or one without a valid rule.</summary>
        public static JsObject OfTemplate(JsValue? doc)
        {
            JsValue? def = doc is JsObject d ? d.Get("def") : null;
            JsValue? el = doc is JsObject o && !(Js.Truthy(def) && Js.Truthy(Js.Get(def, "hidden"))) ? o.Get("riskRule") : null;
            return OrDefault(el is JsObject ? Elements.ElementModel.ContentOf(el) : null);
        }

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
