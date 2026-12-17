// JsValue -> JSON text exactly like JavaScript's JSON.stringify(value) / JSON.stringify(value, null, 2): same escaping (non-ASCII and Hebrew kept as is, lone surrogates as \udxxx), same number format, same layout.
using System.Globalization;
using System.Text;

namespace VersionTracker.Domain.Json
{
    /// <summary>The JSON.stringify equivalent.</summary>
    public static class JsonWriter
    {
        /// <summary>JSON.stringify(value, null, indent). Returns null for undefined (a C# null), like JS.</summary>
        /// <param name="value">The value (C# null = undefined).</param>
        /// <param name="indent">Spaces per level; 0 = compact. Files are written with 2.</param>
        public static string? Stringify(JsValue? value, int indent = 0)
        {
            if (value is null) return null;
            var sb = new StringBuilder();
            Write(sb, value, indent > 0 ? new string(' ', indent) : "", "");
            return sb.ToString();
        }

        /// <summary>The text a document file holds: JSON.stringify(doc, null, 2).</summary>
        public static string ToFileText(JsValue doc) => Stringify(doc, 2)!;

        private static void Write(StringBuilder sb, JsValue v, string gap, string indent)
        {
            switch (v)
            {
                case JsNull _: sb.Append("null"); return;
                case JsBoolean b: sb.Append(b.Value ? "true" : "false"); return;
                case JsNumber n: sb.Append(IsFinite(n.Value) ? JsNumberFormat.ToJsString(n.Value) : "null"); return;
                case JsString s: Quote(sb, s.Value); return;
                case JsArray a: WriteArray(sb, a, gap, indent); return;
                case JsObject o: WriteObject(sb, o, gap, indent); return;
            }
        }

        private static bool IsFinite(double d) => !double.IsNaN(d) && !double.IsInfinity(d);

        private static void WriteArray(StringBuilder sb, JsArray a, string gap, string indent)
        {
            if (a.Count == 0) { sb.Append("[]"); return; }
            string inner = indent + gap;
            sb.Append('[');
            for (int i = 0; i < a.Count; i++)
            {
                if (i > 0) sb.Append(',');
                if (gap.Length > 0) sb.Append('\n').Append(inner);
                Write(sb, a[i], gap, inner);
            }
            if (gap.Length > 0) sb.Append('\n').Append(indent);
            sb.Append(']');
        }

        private static void WriteObject(StringBuilder sb, JsObject o, string gap, string indent)
        {
            if (o.Count == 0) { sb.Append("{}"); return; }
            string inner = indent + gap;
            sb.Append('{');
            bool first = true;
            foreach (string key in o.Keys)
            {
                if (!first) sb.Append(',');
                first = false;
                if (gap.Length > 0) sb.Append('\n').Append(inner);
                Quote(sb, key);
                sb.Append(gap.Length > 0 ? ": " : ":");
                Write(sb, o.Get(key)!, gap, inner);
            }
            if (gap.Length > 0) sb.Append('\n').Append(indent);
            sb.Append('}');
        }

        /// <summary>ECMAScript QuoteJSONString: escapes only quote, backslash, control characters and lone surrogates.</summary>
        public static void Quote(StringBuilder sb, string s)
        {
            sb.Append('"');
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '\b': sb.Append("\\b"); continue;
                    case '\t': sb.Append("\\t"); continue;
                    case '\n': sb.Append("\\n"); continue;
                    case '\f': sb.Append("\\f"); continue;
                    case '\r': sb.Append("\\r"); continue;
                    case '"': sb.Append("\\\""); continue;
                    case '\\': sb.Append("\\\\"); continue;
                }
                if (c < 0x20) { AppendUnicodeEscape(sb, c); continue; }
                if (char.IsHighSurrogate(c))
                {
                    if (i + 1 < s.Length && char.IsLowSurrogate(s[i + 1])) { sb.Append(c).Append(s[i + 1]); i++; }
                    else AppendUnicodeEscape(sb, c);
                    continue;
                }
                if (char.IsLowSurrogate(c)) { AppendUnicodeEscape(sb, c); continue; }
                sb.Append(c);
            }
            sb.Append('"');
        }

        private static void AppendUnicodeEscape(StringBuilder sb, char c) =>
            sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
    }
}
