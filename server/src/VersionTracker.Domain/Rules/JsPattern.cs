// The text field's `pattern` check (matchesPattern in js/model/fieldTypes.js: new RegExp(pattern).test(text), a pattern JS rejects counts as matching) evaluated with .NET's ECMAScript regex mode only where it is known to agree with JS; anywhere else it reports "uncertain" so the caller can fail closed; InSubset and Compiles let the template validator (docs/MCP_PLAN.md §7) refuse patterns outside that subset.
using System;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Rules
{
    /// <summary>Thrown when the port cannot be sure it gives the JS answer; the release gate then treats the field as not complete (stricter than JS, never looser).</summary>
    public sealed class UncertainRuleException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public UncertainRuleException(string message) : base(message) { }
    }

    /// <summary>JS RegExp test for the patterns of text fields.</summary>
    public static class JsPattern
    {
        private const string SafeEscapes = "dDwWsSbB.\\/^$*+?()[]{}|-tnrfv";

        /// <summary>
        /// matchesPattern(pattern, text): a falsy pattern matches; otherwise the JS answer of new RegExp(pattern).test(text).
        /// Throws <see cref="UncertainRuleException"/> for a non-string pattern, a construct outside the subset where .NET ECMAScript mode equals JS
        /// (escapes other than \d\w\s\b and punctuation, \x/\u forms aside; groups other than (?: (?= (?!; [] [^] and [ inside a class), a pattern .NET rejects,
        /// or a text holding line terminators or non-ASCII white space (where . $ and \s differ).
        /// </summary>
        public static bool Matches(JsValue? pattern, string text)
        {
            if (!Js.Truthy(pattern)) return true;
            if (pattern is not JsString p) throw new UncertainRuleException("non-string pattern");
            if (!IsSafePattern(p.Value)) throw new UncertainRuleException("pattern uses a construct outside the JS-compatible subset");
            if (!IsSafeText(text)) throw new UncertainRuleException("text holds a line terminator or non-ASCII white space");
            Regex re;
            try
            {
                re = new Regex(p.Value, RegexOptions.ECMAScript, TimeSpan.FromSeconds(1));
            }
            catch (ArgumentException)
            {
                throw new UncertainRuleException("pattern rejected by .NET");
            }
            try
            {
                return re.IsMatch(text);
            }
            catch (RegexMatchTimeoutException)
            {
                throw new UncertainRuleException("pattern timed out");
            }
        }

        /// <summary>True when the pattern only uses constructs where .NET's ECMAScript mode and JS agree (whether it compiles aside).</summary>
        public static bool InSubset(string pattern) => IsSafePattern(pattern);

        /// <summary>True when .NET's ECMAScript mode compiles the pattern (inside the subset this equals JS accepting it).</summary>
        public static bool Compiles(string pattern)
        {
            try
            {
                _ = new Regex(pattern, RegexOptions.ECMAScript, TimeSpan.FromSeconds(1));
                return true;
            }
            catch (ArgumentException)
            {
                return false;
            }
        }

        private static bool IsHex(string s, int from, int count)
        {
            if (from + count > s.Length) return false;
            for (int i = from; i < from + count; i++) if (!Uri.IsHexDigit(s[i])) return false;
            return true;
        }

        private static bool IsSafePattern(string s)
        {
            bool inClass = false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c == '\\')
                {
                    if (i + 1 >= s.Length) return false;
                    char e = s[i + 1];
                    if (e == 'x') { if (!IsHex(s, i + 2, 2)) return false; i += 3; continue; }
                    if (e == 'u') { if (!IsHex(s, i + 2, 4)) return false; i += 5; continue; }
                    if (SafeEscapes.IndexOf(e) == -1) return false;
                    i++;
                    continue;
                }
                if (inClass)
                {
                    if (c == '[') return false;
                    if (c == ']') inClass = false;
                    continue;
                }
                if (c == '[')
                {
                    if (i + 1 < s.Length && s[i + 1] == ']') return false;
                    if (i + 2 < s.Length && s[i + 1] == '^' && s[i + 2] == ']') return false;
                    inClass = true;
                    if (i + 1 < s.Length && s[i + 1] == '^') i++;
                    continue;
                }
                if (c == '(' && i + 1 < s.Length && s[i + 1] == '?')
                {
                    if (i + 2 >= s.Length || (s[i + 2] != ':' && s[i + 2] != '=' && s[i + 2] != '!')) return false;
                }
            }
            return true;
        }

        private static bool IsSafeText(string text)
        {
            foreach (char c in text)
            {
                if (c == '\n' || c == '\r' || c == (char)0x2028 || c == (char)0x2029) return false;
                if (c > 0x7f && (c == (char)0xA0 || c == (char)0xFEFF || char.IsWhiteSpace(c))) return false;
            }
            return true;
        }
    }
}
