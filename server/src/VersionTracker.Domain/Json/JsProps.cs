// JavaScript property-key semantics the permission rules rely on: ToPropertyKey (o[v] with any value), the rules' has() (own property of a plain object or an array, incl. index keys and "length"), and strict indexOf over lists.
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace VersionTracker.Domain.Json
{
    /// <summary>Property access helpers with JS coercion. C# null = undefined.</summary>
    public static class JsProps
    {
        /// <summary>ToPropertyKey(v): the string a value turns into when used as an object key (String(v) for JSON values).</summary>
        public static string Key(JsValue? v) => Js.ToJsString(v);

        /// <summary>The JS rules' has(o, k) = !!o &amp;&amp; typeof o === 'object' &amp;&amp; hasOwnProperty(o, k): own keys of a plain object, or an index / "length" of an array.</summary>
        public static bool Has(JsValue? target, string key) => target switch
        {
            JsObject o => o.Has(key),
            JsArray a => key == "length" || (IsIndex(key, out int i) && i < a.Count),
            _ => false
        };

        /// <summary>has(o, v) with the key coerced from a value.</summary>
        public static bool Has(JsValue? target, JsValue? key) => Has(target, Key(key));

        /// <summary>o[v] with the key coerced from a value (own properties; see <see cref="Js.Get"/>).</summary>
        public static JsValue? Get(JsValue? target, JsValue? key) => Js.Get(target, Key(key));

        /// <summary>list.indexOf(v) !== -1 with ===.</summary>
        public static bool Includes(IEnumerable<JsValue> list, JsValue? v) => list.Any(x => Js.StrictEquals(x, v));

        /// <summary>A list of strings .indexOf(v) !== -1 with === (only a string can match).</summary>
        public static bool Includes(IEnumerable<string> list, JsValue? v) => v is JsString s && list.Contains(s.Value);

        /// <summary>The elements of an array value, or an empty list for anything else.</summary>
        public static IReadOnlyList<JsValue> Items(JsValue? v) => v is JsArray a ? a.Items : (IReadOnlyList<JsValue>)System.Array.Empty<JsValue>();

        private static bool IsIndex(string key, out int index)
        {
            index = -1;
            if (!JsObject.IsArrayIndex(key) || key.Length > 9) return false;
            index = int.Parse(key, CultureInfo.InvariantCulture);
            return true;
        }
    }
}
