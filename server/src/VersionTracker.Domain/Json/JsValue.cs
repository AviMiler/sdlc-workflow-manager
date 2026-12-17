// JSON value model with JavaScript semantics: null, boolean, number (double), string, array and an object whose key order follows JS (array-index keys ascending first, then insertion order). C# null stands for JS undefined.
using System;
using System.Collections.Generic;

namespace VersionTracker.Domain.Json
{
    /// <summary>The JSON value kinds.</summary>
    public enum JsKind { Null, Boolean, Number, String, Array, Object }

    /// <summary>Base of every JSON value. A C# <c>null</c> reference means JS <c>undefined</c> (absent).</summary>
    public abstract class JsValue
    {
        /// <summary>The value kind.</summary>
        public abstract JsKind Kind { get; }

        /// <summary>Wraps a string.</summary>
        public static implicit operator JsValue(string value) => new JsString(value);

        /// <summary>Wraps a number.</summary>
        public static implicit operator JsValue(double value) => new JsNumber(value);

        /// <summary>Wraps a boolean.</summary>
        public static implicit operator JsValue(bool value) => JsBoolean.Of(value);
    }

    /// <summary>JSON null.</summary>
    public sealed class JsNull : JsValue
    {
        /// <summary>The single null value.</summary>
        public static readonly JsNull Instance = new JsNull();

        private JsNull() { }

        /// <inheritdoc />
        public override JsKind Kind => JsKind.Null;
    }

    /// <summary>JSON true/false.</summary>
    public sealed class JsBoolean : JsValue
    {
        /// <summary>true.</summary>
        public static readonly JsBoolean True = new JsBoolean(true);

        /// <summary>false.</summary>
        public static readonly JsBoolean False = new JsBoolean(false);

        private JsBoolean(bool value) { Value = value; }

        /// <summary>The boolean.</summary>
        public bool Value { get; }

        /// <inheritdoc />
        public override JsKind Kind => JsKind.Boolean;

        /// <summary>The shared instance for a boolean.</summary>
        public static JsBoolean Of(bool value) => value ? True : False;
    }

    /// <summary>A JS number (IEEE double; NaN and infinities serialize as null, like JSON.stringify).</summary>
    public sealed class JsNumber : JsValue
    {
        /// <summary>Creates a number.</summary>
        public JsNumber(double value) { Value = value; }

        /// <summary>The number.</summary>
        public double Value { get; }

        /// <inheritdoc />
        public override JsKind Kind => JsKind.Number;
    }

    /// <summary>A JS string (UTF-16, may hold lone surrogates like JS).</summary>
    public sealed class JsString : JsValue
    {
        /// <summary>Creates a string.</summary>
        public JsString(string value) { Value = value ?? throw new ArgumentNullException(nameof(value)); }

        /// <summary>The string.</summary>
        public string Value { get; }

        /// <inheritdoc />
        public override JsKind Kind => JsKind.String;
    }

    /// <summary>A JS array. Elements are never C# null (an undefined slot is stored as JsNull, which is how JSON.stringify writes it).</summary>
    public sealed class JsArray : JsValue
    {
        /// <summary>Creates an empty array.</summary>
        public JsArray() { Items = new List<JsValue>(); }

        /// <summary>Creates an array over the given items.</summary>
        public JsArray(IEnumerable<JsValue> items) { Items = new List<JsValue>(items); }

        /// <summary>The elements, in order.</summary>
        public List<JsValue> Items { get; }

        /// <inheritdoc />
        public override JsKind Kind => JsKind.Array;

        /// <summary>Element count.</summary>
        public int Count => Items.Count;

        /// <summary>Element at an index.</summary>
        public JsValue this[int index] => Items[index];

        /// <summary>Appends an element (undefined becomes JsNull).</summary>
        public void Add(JsValue? value) => Items.Add(value ?? JsNull.Instance);
    }

    /// <summary>A JS object: own properties in JS enumeration order (array-index keys ascending, then the rest by insertion).</summary>
    public sealed class JsObject : JsValue
    {
        private readonly Dictionary<string, JsValue> map = new Dictionary<string, JsValue>(StringComparer.Ordinal);
        private readonly List<string> insertion = new List<string>();
        private List<string>? ordered;

        /// <inheritdoc />
        public override JsKind Kind => JsKind.Object;

        /// <summary>Number of own properties.</summary>
        public int Count => map.Count;

        /// <summary>Own keys in JS order (what Object.keys returns).</summary>
        public IReadOnlyList<string> Keys => ordered ??= OrderKeys();

        /// <summary>True if the object has the own property.</summary>
        public bool Has(string key) => map.ContainsKey(key);

        /// <summary>The own property value, or C# null (undefined) when absent.</summary>
        public JsValue? Get(string key) => map.TryGetValue(key, out JsValue? v) ? v : null;

        /// <summary>Sets a property; a new key goes to the end of the insertion order, an existing key keeps its place. Setting undefined removes the key (JSON never holds it).</summary>
        public void Set(string key, JsValue? value)
        {
            if (value is null) { Remove(key); return; }
            if (!map.ContainsKey(key)) { insertion.Add(key); ordered = null; }
            map[key] = value;
        }

        /// <summary>Deletes a property. Returns false when it was absent.</summary>
        public bool Remove(string key)
        {
            if (!map.Remove(key)) return false;
            insertion.Remove(key);
            ordered = null;
            return true;
        }

        /// <summary>True for a canonical array index ("0".."4294967294"), the keys JS enumerates first in ascending order.</summary>
        public static bool IsArrayIndex(string key)
        {
            if (key.Length == 0 || key.Length > 10) return false;
            if (key.Length > 1 && key[0] == '0') return false;
            foreach (char c in key) if (c < '0' || c > '9') return false;
            return ulong.Parse(key, System.Globalization.CultureInfo.InvariantCulture) <= 4294967294UL;
        }

        private List<string> OrderKeys()
        {
            var indexKeys = new List<string>();
            var rest = new List<string>();
            foreach (string k in insertion) (IsArrayIndex(k) ? indexKeys : rest).Add(k);
            indexKeys.Sort((a, b) => ulong.Parse(a, System.Globalization.CultureInfo.InvariantCulture).CompareTo(ulong.Parse(b, System.Globalization.CultureInfo.InvariantCulture)));
            indexKeys.AddRange(rest);
            return indexKeys;
        }
    }
}
