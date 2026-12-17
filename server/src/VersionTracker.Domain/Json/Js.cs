// JavaScript operator semantics over JsValue used by the ported rules: truthiness, property get/set (TypeError on undefined/null), strict equality, typeof, String(), v + 1, Object.keys, Object.assign, deep clone (JSON round trip), string trim.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace VersionTracker.Domain.Json
{
    /// <summary>What JavaScript throws as a TypeError (e.g. reading a property of undefined). Message text is V8-like, not guaranteed identical.</summary>
    public sealed class JsTypeError : Exception
    {
        /// <summary>Creates the error.</summary>
        public JsTypeError(string message) : base(message) { }
    }

    /// <summary>JavaScript semantics helpers. C# null = undefined.</summary>
    public static class Js
    {
        /// <summary>Boolean(v).</summary>
        public static bool Truthy(JsValue? v) => v switch
        {
            null => false,
            JsNull _ => false,
            JsBoolean b => b.Value,
            JsNumber n => !(n.Value == 0 || double.IsNaN(n.Value)),
            JsString s => s.Value.Length > 0,
            _ => true
        };

        /// <summary>a || b (b evaluated only when a is falsy).</summary>
        public static JsValue? Or(JsValue? a, Func<JsValue?> b) => Truthy(a) ? a : b();

        /// <summary>a || constant.</summary>
        public static JsValue? Or(JsValue? a, JsValue? b) => Truthy(a) ? a : b;

        /// <summary>a &amp;&amp; b (b evaluated only when a is truthy).</summary>
        public static JsValue? And(JsValue? a, Func<JsValue?> b) => Truthy(a) ? b() : a;

        /// <summary>typeof v (JSON values only).</summary>
        public static string TypeOf(JsValue? v) => v switch
        {
            null => "undefined",
            JsBoolean _ => "boolean",
            JsNumber _ => "number",
            JsString _ => "string",
            _ => "object"
        };

        /// <summary>A non-null, non-array object (the JS isPlain / isObject helpers).</summary>
        public static bool IsPlain(JsValue? v) => v is JsObject;

        /// <summary>target[key] for own data properties (inherited Object.prototype members are not modelled). Throws a TypeError on undefined/null.</summary>
        public static JsValue? Get(JsValue? target, string key)
        {
            switch (target)
            {
                case null: throw new JsTypeError("Cannot read properties of undefined (reading '" + key + "')");
                case JsNull _: throw new JsTypeError("Cannot read properties of null (reading '" + key + "')");
                case JsObject o: return o.Get(key);
                case JsArray a:
                    if (key == "length") return new JsNumber(a.Count);
                    return TryIndex(key, out int i) && i < a.Count ? a[i] : null;
                case JsString s:
                    if (key == "length") return new JsNumber(s.Value.Length);
                    return TryIndex(key, out int j) && j < s.Value.Length ? new JsString(s.Value[j].ToString()) : null;
                default: return null;
            }
        }

        /// <summary>target[key] = value under 'use strict'. Undefined removes the key from an object (JSON never holds it). Throws a TypeError where strict-mode JS would.</summary>
        public static void Set(JsValue? target, string key, JsValue? value)
        {
            switch (target)
            {
                case null: throw new JsTypeError("Cannot set properties of undefined (setting '" + key + "')");
                case JsNull _: throw new JsTypeError("Cannot set properties of null (setting '" + key + "')");
                case JsObject o: o.Set(key, value); return;
                case JsArray a when TryIndex(key, out int i):
                    while (a.Count < i) a.Add(JsNull.Instance);
                    if (i == a.Count) a.Add(value);
                    else a.Items[i] = value ?? JsNull.Instance;
                    return;
                default: throw new JsTypeError("Cannot create property '" + key + "' on " + TypeOf(target) + " (not modelled)");
            }
        }

        /// <summary>Object.prototype.hasOwnProperty.call(target, key) for a plain object (false for anything else).</summary>
        public static bool HasOwn(JsValue? target, string key) => target is JsObject o && o.Has(key);

        /// <summary>Object.keys(v). Throws a TypeError for undefined/null.</summary>
        public static IReadOnlyList<string> OwnKeys(JsValue? v)
        {
            switch (v)
            {
                case null:
                case JsNull _: throw new JsTypeError("Cannot convert undefined or null to object");
                case JsObject o: return o.Keys;
                case JsArray a: return Enumerable.Range(0, a.Count).Select(i => i.ToString(CultureInfo.InvariantCulture)).ToList();
                case JsString s: return Enumerable.Range(0, s.Value.Length).Select(i => i.ToString(CultureInfo.InvariantCulture)).ToList();
                default: return Array.Empty<string>();
            }
        }

        /// <summary>Object.assign(target, source) for one source: copies own enumerable properties (string characters and array elements by index).</summary>
        public static void AssignInto(JsObject target, JsValue? source)
        {
            if (source is null || source is JsNull) return;
            foreach (string k in OwnKeys(source)) target.Set(k, Get(source, k));
        }

        /// <summary>a === b.</summary>
        public static bool StrictEquals(JsValue? a, JsValue? b)
        {
            if (a is null || b is null) return a is null && b is null;
            switch (a)
            {
                case JsNull _: return b is JsNull;
                case JsBoolean xb: return b is JsBoolean yb && xb.Value == yb.Value;
                case JsNumber xn: return b is JsNumber yn && xn.Value == yn.Value;
                case JsString xs: return b is JsString ys && string.Equals(xs.Value, ys.Value, StringComparison.Ordinal);
                default: return ReferenceEquals(a, b);
            }
        }

        /// <summary>a === "literal".</summary>
        public static bool IsString(JsValue? a, string literal) => a is JsString s && string.Equals(s.Value, literal, StringComparison.Ordinal);

        /// <summary>String(v).</summary>
        public static string ToJsString(JsValue? v) => v switch
        {
            null => "undefined",
            JsNull _ => "null",
            JsBoolean b => b.Value ? "true" : "false",
            JsNumber n => JsNumberFormat.ToJsString(n.Value),
            JsString s => s.Value,
            JsArray a => string.Join(",", a.Items.Select(x => x is JsNull ? "" : ToJsString(x))),
            _ => "[object Object]"
        };

        /// <summary>ToNumber(v) as JS relational operators use it.</summary>
        public static double ToNumber(JsValue? v) => v switch
        {
            null => double.NaN,
            JsNull _ => 0,
            JsBoolean b => b.Value ? 1 : 0,
            JsNumber n => n.Value,
            JsString s => StringToNumber(s.Value),
            JsArray _ => StringToNumber(ToJsString(v)),
            _ => double.NaN
        };

        private static double StringToNumber(string s)
        {
            string t = Trim(s);
            if (t.Length == 0) return 0;
            if (t == "Infinity" || t == "+Infinity") return double.PositiveInfinity;
            if (t == "-Infinity") return double.NegativeInfinity;
            if (t.Length > 2 && t[0] == '0' && (t[1] == 'x' || t[1] == 'X'))
                return ulong.TryParse(t.Substring(2), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out ulong h) ? h : double.NaN;
            foreach (char c in t) if (!(char.IsDigit(c) && c < 128) && c != '.' && c != 'e' && c != 'E' && c != '+' && c != '-') return double.NaN;
            return double.TryParse(t, NumberStyles.Float, CultureInfo.InvariantCulture, out double d) ? d : double.NaN;
        }

        /// <summary>v + 1 (number addition, or string concatenation for strings/objects).</summary>
        public static JsValue PlusOne(JsValue? v)
        {
            switch (v)
            {
                case JsString s: return new JsString(s.Value + "1");
                case JsArray _:
                case JsObject _: return new JsString(ToJsString(v) + "1");
                default: return new JsNumber(ToNumber(v) + 1);
            }
        }

        /// <summary>JSON.parse(JSON.stringify(v)): a deep copy; NaN/Infinity become null; undefined stays undefined.</summary>
        public static JsValue? DeepClone(JsValue? v)
        {
            switch (v)
            {
                case null: return null;
                case JsNumber n: return double.IsNaN(n.Value) || double.IsInfinity(n.Value) ? JsNull.Instance : n;
                case JsArray a: return new JsArray(a.Items.Select(x => DeepClone(x)!));
                case JsObject o:
                    var copy = new JsObject();
                    foreach (string k in o.Keys) copy.Set(k, DeepClone(o.Get(k)));
                    return copy;
                default: return v; // null, booleans and strings are immutable
            }
        }

        /// <summary>Array.isArray(v).</summary>
        public static bool IsArray(JsValue? v) => v is JsArray;

        /// <summary>The array behind `(v || [])` used as an array: falsy -> a fresh empty array; an array -> itself; anything else -> TypeError (JS: "x.find is not a function").</summary>
        public static JsArray ArrayOrEmpty(JsValue? v, string what)
        {
            if (!Truthy(v)) return new JsArray();
            if (v is JsArray a) return a;
            throw new JsTypeError(what + " is not an array");
        }

        /// <summary>The string form of a JSON value as a C# string when it is a string, else null.</summary>
        public static string? AsString(JsValue? v) => v is JsString s ? s.Value : null;

        /// <summary>String.prototype.trim: removes JS WhiteSpace and LineTerminator characters from both ends.</summary>
        public static string Trim(string s)
        {
            int start = 0, end = s.Length;
            while (start < end && IsJsWhiteSpace(s[start])) start++;
            while (end > start && IsJsWhiteSpace(s[end - 1])) end--;
            return s.Substring(start, end - start);
        }

        private static bool IsJsWhiteSpace(char c) =>
            c == '\t' || c == '\v' || c == '\f' || c == ' ' || c == (char)0x00A0 || c == (char)0xFEFF || c == '\n' || c == '\r' || c == (char)0x2028 || c == (char)0x2029
            || CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.SpaceSeparator;

        private static bool TryIndex(string key, out int index)
        {
            index = -1;
            if (!JsObject.IsArrayIndex(key) || key.Length > 9) return false;
            index = int.Parse(key, CultureInfo.InvariantCulture);
            return true;
        }

        /// <summary>A JSON array of strings.</summary>
        public static JsArray StringArray(IEnumerable<string> items) => new JsArray(items.Select(s => (JsValue)new JsString(s)));

        /// <summary>Builds an object from (key, value) pairs in order; undefined values are skipped (as JSON.stringify drops them).</summary>
        public static JsObject Obj(params (string Key, JsValue? Value)[] props)
        {
            var o = new JsObject();
            foreach (var (key, value) in props) o.Set(key, value);
            return o;
        }
    }
}
