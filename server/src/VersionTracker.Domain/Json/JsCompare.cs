// JavaScript relational comparison (a < b) over JSON values, as the ported date and sort rules use it: two strings compare by UTF-16 code units; otherwise both sides become numbers (objects and arrays first become their string form) and NaN compares false.
using System;

namespace VersionTracker.Domain.Json
{
    /// <summary>a &lt; b, a &lt;= b and the (a &lt; b ? -1 : a &gt; b ? 1 : 0) comparator, with JS semantics.</summary>
    public static class JsCompare
    {
        private static JsValue? Primitive(JsValue? v) => v is JsObject || v is JsArray ? new JsString(Js.ToJsString(v)) : v;

        /// <summary>a &lt; b.</summary>
        public static bool Less(JsValue? a, JsValue? b)
        {
            JsValue? x = Primitive(a), y = Primitive(b);
            if (x is JsString xs && y is JsString ys) return string.CompareOrdinal(xs.Value, ys.Value) < 0;
            double p = Js.ToNumber(x), q = Js.ToNumber(y);
            return p < q;
        }

        /// <summary>a &lt;= b (false when either side is NaN).</summary>
        public static bool LessOrEqual(JsValue? a, JsValue? b)
        {
            JsValue? x = Primitive(a), y = Primitive(b);
            if (x is JsString xs && y is JsString ys) return string.CompareOrdinal(xs.Value, ys.Value) <= 0;
            double p = Js.ToNumber(x), q = Js.ToNumber(y);
            return p <= q;
        }

        /// <summary>(a &lt; b ? -1 : a &gt; b ? 1 : 0).</summary>
        public static int Cmp(JsValue? a, JsValue? b) => Less(a, b) ? -1 : Less(b, a) ? 1 : 0;

        /// <summary>The same comparator over C# strings.</summary>
        public static int Cmp(string a, string b) => Math.Sign(string.CompareOrdinal(a, b));
    }
}
