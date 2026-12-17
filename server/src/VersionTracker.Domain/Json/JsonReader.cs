// JSON text -> JsValue with the semantics of JavaScript's JSON.parse (strict grammar, duplicate keys: last value wins at the first key's position, numbers as doubles).
using System;
using System.Globalization;
using System.Text;

namespace VersionTracker.Domain.Json
{
    /// <summary>Thrown when text is not valid JSON (what JSON.parse would reject).</summary>
    public sealed class JsonParseException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public JsonParseException(string message) : base(message) { }
    }

    /// <summary>The JSON.parse equivalent.</summary>
    public static class JsonReader
    {
        /// <summary>Deepest nesting accepted (protects the server stack; real documents are far shallower).</summary>
        public const int MaxDepth = 512;

        /// <summary>Parses JSON text. Throws <see cref="JsonParseException"/> on invalid input.</summary>
        public static JsValue Parse(string text)
        {
            if (text is null) throw new ArgumentNullException(nameof(text));
            var p = new Parser(text);
            p.SkipWs();
            JsValue v = p.ParseValue(0);
            p.SkipWs();
            if (p.Pos < text.Length) throw p.Error("Unexpected non-whitespace character after JSON");
            return v;
        }

        private sealed class Parser
        {
            private readonly string s;
            public int Pos;

            public Parser(string text) { s = text; }

            public JsonParseException Error(string what) => new JsonParseException(what + " at position " + Pos.ToString(CultureInfo.InvariantCulture));

            public void SkipWs()
            {
                while (Pos < s.Length)
                {
                    char c = s[Pos];
                    if (c == ' ' || c == '\t' || c == '\n' || c == '\r') Pos++;
                    else break;
                }
            }

            public JsValue ParseValue(int depth)
            {
                if (depth > MaxDepth) throw Error("JSON nesting too deep");
                if (Pos >= s.Length) throw Error("Unexpected end of JSON input");
                char c = s[Pos];
                switch (c)
                {
                    case '{': return ParseObject(depth);
                    case '[': return ParseArray(depth);
                    case '"': return new JsString(ParseString());
                    case 't': Literal("true"); return JsBoolean.True;
                    case 'f': Literal("false"); return JsBoolean.False;
                    case 'n': Literal("null"); return JsNull.Instance;
                    default:
                        if (c == '-' || (c >= '0' && c <= '9')) return ParseNumber();
                        throw Error("Unexpected token '" + c + "'");
                }
            }

            private void Literal(string word)
            {
                if (Pos + word.Length > s.Length || string.CompareOrdinal(s, Pos, word, 0, word.Length) != 0) throw Error("Unexpected token");
                Pos += word.Length;
            }

            private JsObject ParseObject(int depth)
            {
                var obj = new JsObject();
                Pos++; // {
                SkipWs();
                if (Pos < s.Length && s[Pos] == '}') { Pos++; return obj; }
                while (true)
                {
                    SkipWs();
                    if (Pos >= s.Length) throw Error("Unexpected end of JSON input");
                    if (s[Pos] != '"') throw Error("Expected property name or '}'");
                    string key = ParseString();
                    SkipWs();
                    if (Pos >= s.Length || s[Pos] != ':') throw Error("Expected ':' after property name");
                    Pos++;
                    SkipWs();
                    obj.Set(key, ParseValue(depth + 1));
                    SkipWs();
                    if (Pos >= s.Length) throw Error("Unexpected end of JSON input");
                    if (s[Pos] == ',') { Pos++; continue; }
                    if (s[Pos] == '}') { Pos++; return obj; }
                    throw Error("Expected ',' or '}' after property value");
                }
            }

            private JsArray ParseArray(int depth)
            {
                var arr = new JsArray();
                Pos++; // [
                SkipWs();
                if (Pos < s.Length && s[Pos] == ']') { Pos++; return arr; }
                while (true)
                {
                    SkipWs();
                    arr.Add(ParseValue(depth + 1));
                    SkipWs();
                    if (Pos >= s.Length) throw Error("Unexpected end of JSON input");
                    if (s[Pos] == ',') { Pos++; continue; }
                    if (s[Pos] == ']') { Pos++; return arr; }
                    throw Error("Expected ',' or ']' after array element");
                }
            }

            private string ParseString()
            {
                Pos++; // opening quote
                StringBuilder? sb = null;
                int runStart = Pos;
                while (true)
                {
                    if (Pos >= s.Length) throw Error("Unterminated string in JSON");
                    char c = s[Pos];
                    if (c == '"')
                    {
                        string tail = s.Substring(runStart, Pos - runStart);
                        Pos++;
                        return sb is null ? tail : sb.Append(tail).ToString();
                    }
                    if (c < 0x20) throw Error("Bad control character in string literal");
                    if (c != '\\') { Pos++; continue; }
                    sb ??= new StringBuilder();
                    sb.Append(s, runStart, Pos - runStart);
                    Pos++;
                    if (Pos >= s.Length) throw Error("Unterminated string in JSON");
                    char e = s[Pos];
                    switch (e)
                    {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u':
                            if (Pos + 4 >= s.Length) throw Error("Bad Unicode escape");
                            int code = 0;
                            for (int i = 1; i <= 4; i++)
                            {
                                int h = HexValue(s[Pos + i]);
                                if (h < 0) throw Error("Bad Unicode escape");
                                code = code * 16 + h;
                            }
                            sb.Append((char)code);
                            Pos += 4;
                            break;
                        default: throw Error("Bad escaped character");
                    }
                    Pos++;
                    runStart = Pos;
                }
            }

            private static int HexValue(char c)
            {
                if (c >= '0' && c <= '9') return c - '0';
                if (c >= 'a' && c <= 'f') return c - 'a' + 10;
                if (c >= 'A' && c <= 'F') return c - 'A' + 10;
                return -1;
            }

            private JsNumber ParseNumber()
            {
                int start = Pos;
                if (s[Pos] == '-') Pos++;
                if (Pos >= s.Length) throw Error("No number after minus sign");
                if (s[Pos] == '0') Pos++;
                else if (s[Pos] >= '1' && s[Pos] <= '9') { while (Pos < s.Length && IsDigit(s[Pos])) Pos++; }
                else throw Error("No number after minus sign");
                if (Pos < s.Length && s[Pos] == '.')
                {
                    Pos++;
                    if (Pos >= s.Length || !IsDigit(s[Pos])) throw Error("Unterminated fractional number");
                    while (Pos < s.Length && IsDigit(s[Pos])) Pos++;
                }
                if (Pos < s.Length && (s[Pos] == 'e' || s[Pos] == 'E'))
                {
                    Pos++;
                    if (Pos < s.Length && (s[Pos] == '+' || s[Pos] == '-')) Pos++;
                    if (Pos >= s.Length || !IsDigit(s[Pos])) throw Error("Exponent part is missing a number");
                    while (Pos < s.Length && IsDigit(s[Pos])) Pos++;
                }
                string literal = s.Substring(start, Pos - start);
                return new JsNumber(double.Parse(literal, NumberStyles.Float, CultureInfo.InvariantCulture));
            }

            private static bool IsDigit(char c) => c >= '0' && c <= '9';
        }
    }
}
