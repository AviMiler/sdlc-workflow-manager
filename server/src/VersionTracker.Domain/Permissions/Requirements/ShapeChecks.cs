// Small JS-shaped content predicates the side-list and component rules share (the has / onlyKeys / allKeys / isNum / isBool / nonBlank / isId helpers of the former js/model/permissionsRequiredSideLists.js and permissionsRequiredComponents.js, removed 2026-12-21).
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Same behaviour as the JS helpers of the same names.</summary>
    public static class ShapeChecks
    {
        /// <summary>has(o, k): an own key of a plain object or array.</summary>
        public static bool Has(JsValue? o, string key) => JsProps.Has(o, key);

        /// <summary>onlyKeys: a plain object whose keys are all in the list.</summary>
        public static bool OnlyKeys(JsValue? c, params string[] keys) => c is JsObject o && o.Keys.All(keys.Contains);

        /// <summary>allKeys: onlyKeys, and every listed key present.</summary>
        public static bool AllKeys(JsValue? c, params string[] keys) => OnlyKeys(c, keys) && keys.All(k => ((JsObject)c!).Has(k));

        /// <summary>isNum / isFiniteNumber: typeof number and finite.</summary>
        public static bool IsFiniteNumber(JsValue? v) => v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value);

        /// <summary>isBool: typeof boolean.</summary>
        public static bool IsBool(JsValue? v) => v is JsBoolean;

        /// <summary>isOptionalBool(c, k): the key is absent or a boolean.</summary>
        public static bool IsOptionalBool(JsValue? c, string key) => !Has(c, key) || Js.Get(c, key) is JsBoolean;

        /// <summary>nonBlank(s, max): a string, not blank after trim, at most max UTF-16 units (200 by default).</summary>
        public static bool NonBlank(JsValue? s, int max = 200) => s is JsString str && Js.Trim(str.Value).Length > 0 && str.Value.Length <= max;

        /// <summary>IDS.isId(v, prefix): a string "&lt;prefix&gt;_&lt;8 base36&gt;".</summary>
        public static bool IsId(JsValue? v, string prefix) => v is JsString s && IdFactory.IsId(s.Value, prefix);

        /// <summary>JSON.stringify(v).length (UTF-16 units of the compact JSON text).</summary>
        public static int JsonLength(JsValue? v) => (JsonWriter.Stringify(v) ?? "").Length;
    }
}
