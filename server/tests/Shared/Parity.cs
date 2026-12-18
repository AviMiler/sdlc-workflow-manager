// Shared test helper: loads the parity fixtures written by tools/parity/generate.js (resolving interned {"$doc"} references), enumerates their cases for xUnit theories, and compares C# results with the JS ones as JSON.stringify(x, null, 2) text.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Tests.Shared
{
    /// <summary>Parity fixture access.</summary>
    public static class Parity
    {
        private static readonly Dictionary<string, JsObject> Cache = new Dictionary<string, JsObject>();

        /// <summary>The whole fixture file server/tests/parity/&lt;name&gt;.json (copied next to the test assembly).</summary>
        public static JsObject Load(string name)
        {
            lock (Cache)
            {
                if (!Cache.TryGetValue(name, out JsObject? f))
                {
                    string path = Path.Combine(AppContext.BaseDirectory, "parity", name + ".json");
                    f = (JsObject)JsonReader.Parse(File.ReadAllText(path));
                    Cache[name] = f;
                }
                return f;
            }
        }

        /// <summary>The cases array of a fixture.</summary>
        public static JsArray CasesOf(string name) => (JsArray)Load(name).Get("cases")!;

        /// <summary>One case.</summary>
        public static JsObject Case(string name, int index) => (JsObject)CasesOf(name)[index];

        /// <summary>A named input document of a fixture (deep copy).</summary>
        public static JsObject Doc(string name, string docName) => (JsObject)Js.DeepClone(((JsObject)Load(name).Get("docs")!).Get(docName))!;

        /// <summary>xUnit member data: (index, label) for every case, optionally filtered by a field value.</summary>
        public static IEnumerable<object[]> Rows(string name, string? field = null, string? value = null)
        {
            JsArray cases = CasesOf(name);
            for (int i = 0; i < cases.Count; i++)
            {
                var c = (JsObject)cases[i];
                if (field is not null && !Js.IsString(c.Get(field), value!)) continue;
                yield return new object[] { i, Label(c) };
            }
        }

        private static string Label(JsObject c)
        {
            var parts = new List<string>();
            foreach (string k in new[] { "fn", "op", "kind", "name", "docName", "path" })
            {
                JsValue? v = c.Get(k);
                if (v is JsString s) parts.Add(s.Value.Length > 60 ? s.Value.Substring(0, 60) : s.Value);
            }
            return string.Join(" | ", parts);
        }

        /// <summary>JSON.stringify(v, null, 2), or "&lt;undefined&gt;".</summary>
        public static string Pretty(JsValue? v) => JsonWriter.Stringify(v, 2) ?? "<undefined>";

        /// <summary>Fails with both texts when the C# value does not serialize exactly like the JS one.</summary>
        public static void Same(JsValue? expected, JsValue? actual, string what)
        {
            string e = Pretty(expected), a = Pretty(actual);
            if (e == a) return;
            int at = 0;
            while (at < e.Length && at < a.Length && e[at] == a[at]) at++;
            int from = Math.Max(0, at - 200);
            throw new XunitException(what + " differs at char " + at + "\n--- JS ---\n" + Cut(e, from) + "\n--- C# ---\n" + Cut(a, from));
        }

        private static string Cut(string s, int from) => s.Substring(from, Math.Min(600, s.Length - from));

        /// <summary>A copy with every "JSON parse failed: ..." text reduced to its prefix (the engine's wording is not part of the contract; generate.js does the same).</summary>
        public static JsValue? NormalizeParseErrors(JsValue? v)
        {
            switch (v)
            {
                case JsString s: return s.Value.StartsWith("JSON parse failed: ", StringComparison.Ordinal) ? new JsString("JSON parse failed: <engine message>") : s;
                case JsArray a: return new JsArray(a.Items.Select(x => NormalizeParseErrors(x)!));
                case JsObject o:
                    var copy = new JsObject();
                    foreach (string k in o.Keys) copy.Set(k, NormalizeParseErrors(o.Get(k)));
                    return copy;
                default: return v;
            }
        }

        /// <summary>The JS error name a C# exception stands for (TypeError for JsTypeError, else Error).</summary>
        public static string JsName(Exception e) => e is JsTypeError ? "TypeError" : "Error";

        /// <summary>
        /// Runs a C# computation against a case holding either "value" or "throws". A thrown 'Error' must match name and message;
        /// a 'TypeError' only by name (V8 and C# word them differently).
        /// </summary>
        public static void Check(JsObject c, Func<JsValue?> run, string what = "result")
        {
            JsValue? throws = c.Get("throws");
            JsValue? actual;
            try
            {
                actual = run();
            }
            catch (Exception e) when (e is not XunitException)
            {
                if (throws is null) throw new XunitException("C# threw but JS returned " + Pretty(c.Get("value")) + ": " + e);
                Assert.Equal(Js.AsString(Js.Get(throws, "name")), JsName(e));
                if (Js.IsString(Js.Get(throws, "name"), "Error")) Assert.Equal(Js.AsString(Js.Get(throws, "message")), e.Message);
                return;
            }
            if (throws is not null) throw new XunitException("JS threw " + Pretty(throws) + " but C# returned " + Pretty(actual));
            Same(c.Get("value"), actual, what);
        }

        /// <summary>A copy of v with every {"$doc": key} reference replaced (recursively) by the fixture's docs[key] (generate.js interns large objects that way).</summary>
        public static JsValue? Resolve(string name, JsValue? v)
        {
            switch (v)
            {
                case JsObject o when o.Count == 1 && o.Get("$doc") is JsString key:
                    return Resolve(name, ((JsObject)Load(name).Get("docs")!).Get(key.Value));
                case JsObject o:
                    var copy = new JsObject();
                    foreach (string k in o.Keys) copy.Set(k, Resolve(name, o.Get(k)));
                    return copy;
                case JsArray a: return new JsArray(a.Items.Select(x => Resolve(name, x)!));
                default: return v;
            }
        }

        /// <summary>An actor from a JS {id, name} object.</summary>
        public static Actor ActorOf(JsValue? v) => new Actor(Js.AsString(Js.Get(v, "id"))!, Js.AsString(Js.Get(v, "name")));

        /// <summary>A strings array as a C# list.</summary>
        public static List<string> Strings(JsValue? v) => ((JsArray)v!).Items.Select(x => Js.AsString(x)!).ToList();
    }
}
