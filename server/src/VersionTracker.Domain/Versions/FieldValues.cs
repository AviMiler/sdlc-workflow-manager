// Field values as the version page writes and judges them (port of mergeData in js/model/versionEdit.js and valueProblem in js/model/fieldTypes.js): merging the keys of one edit into a value's data, and why a typed text or number value is kept but does not complete its field.
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Versions
{
    /// <summary>The reason a stored value does not complete its field: the page's Hebrew text (parity-tested), an English text for the agent, and Uncertain when the text pattern is outside what the server can evaluate exactly (then there is no reason).</summary>
    public sealed record ValueProblem(string Hebrew, string English, bool Uncertain)
    {
        /// <summary>No problem.</summary>
        public static readonly ValueProblem None = new ValueProblem("", "", false);

        /// <summary>True when there is a reason.</summary>
        public bool Any => Hebrew.Length > 0;
    }

    /// <summary>mergeData and valueProblem.</summary>
    public static class FieldValues
    {
        /// <summary>isEmptyEntry: undefined, null, "" or [] (a key given such a value is removed by a merge).</summary>
        public static bool IsEmptyEntry(JsValue? v) => v is null || v is JsNull || (v is JsString s && s.Value.Length == 0) || (v is JsArray a && a.Count == 0);

        /// <summary>mergeData: a copy of data where the keys of partial replace the old ones and a key whose new value is empty is removed.</summary>
        public static JsObject MergeData(JsValue? data, JsObject partial)
        {
            var output = new JsObject();
            if (data is JsObject d) foreach (string k in d.Keys) output.Set(k, d.Get(k));
            foreach (string k in partial.Keys)
            {
                if (IsEmptyEntry(partial.Get(k))) output.Remove(k);
                else output.Set(k, partial.Get(k));
            }
            return output;
        }

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        private static bool IsNum(JsValue? n) => n is JsNumber x && !double.IsNaN(x.Value) && !double.IsInfinity(x.Value);

        private static double Num(JsValue? n) => ((JsNumber)n!).Value;

        private static string Text(JsValue? n) => Js.ToJsString(n);

        /// <summary>valueProblem(item): range, mustEqual and text-pattern problems of a typed value (same rules as the types' `complete`); None when fine, empty or another type.</summary>
        public static ValueProblem ProblemOf(JsValue item)
        {
            JsValue? def = Js.Get(item, "def");
            JsValue? value = Js.Get(item, "value");
            JsValue cfg = Js.Or(Js.Get(def, "config"), new JsObject())!;
            JsValue data = Js.Or(Js.Truthy(value) ? Js.Get(value, "data") : null, new JsObject())!;
            string type = Js.ToJsString(Js.Get(def, "type"));
            if (type == "text")
            {
                JsValue? text = Js.Get(data, "text");
                if (!NonBlank(text)) return ValueProblem.None;
                try
                {
                    return JsPattern.Matches(Js.Get(cfg, "pattern"), ((JsString)text!).Value) ? ValueProblem.None
                        : new ValueProblem("הטקסט לא תואם לתבנית הנדרשת", "The text does not match the field's required pattern, so the field is not complete.", false);
                }
                catch (UncertainRuleException)
                {
                    return new ValueProblem("", "", true);
                }
            }
            JsValue? number = Js.Get(data, "number");
            if (type != "number" || !IsNum(number)) return ValueProblem.None;
            double n = Num(number);
            JsValue? min = Js.Get(cfg, "min"), max = Js.Get(cfg, "max"), mustEqual = Js.Get(cfg, "mustEqual");
            if (IsNum(mustEqual) && n != Num(mustEqual)) return new ValueProblem("הערך חייב להיות " + Text(mustEqual), "The value must be " + Text(mustEqual) + ".", false);
            if (IsNum(min) && IsNum(max) && (n < Num(min) || n > Num(max)))
                return new ValueProblem("הערך מחוץ לטווח " + Text(min) + "–" + Text(max) + ", ולכן השדה לא הושלם", "The value is outside the range " + Text(min) + " to " + Text(max) + ", so the field is not complete.", false);
            if (IsNum(min) && n < Num(min)) return new ValueProblem("הערך קטן מהמינימום " + Text(min) + ", ולכן השדה לא הושלם", "The value is below the minimum " + Text(min) + ", so the field is not complete.", false);
            if (IsNum(max) && n > Num(max)) return new ValueProblem("הערך גדול מהמקסימום " + Text(max) + ", ולכן השדה לא הושלם", "The value is above the maximum " + Text(max) + ", so the field is not complete.", false);
            return ValueProblem.None;
        }
    }
}
