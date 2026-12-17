// Parity: the C# JSON reader/writer produce exactly what JSON.parse / JSON.stringify(x) / JSON.stringify(x, null, 2) produce in Node (escaping, Hebrew, lone surrogates, numbers, key order, duplicates, invalid input).
using System.Collections.Generic;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Json
{
    public sealed class JsonParityTests
    {
        public static IEnumerable<object[]> Stringify => Parity.Rows("json", "kind", "stringify");
        public static IEnumerable<object[]> ParseCases => Parity.Rows("json", "kind", "parse");
        public static IEnumerable<object[]> Invalid => Parity.Rows("json", "kind", "invalid");

        [Theory]
        [MemberData(nameof(Stringify))]
        public void StringifyMatchesJs(int index, string label)
        {
            JsObject c = Parity.Case("json", index);
            JsValue value = c.Get("value")!;
            Assert.Equal(Js.AsString(c.Get("pretty")), JsonWriter.Stringify(value, 2));
            Assert.Equal(Js.AsString(c.Get("compact")), JsonWriter.Stringify(value));
            Assert.NotNull(label);
        }

        [Theory]
        [MemberData(nameof(ParseCases))]
        public void ParseThenStringifyMatchesJs(int index, string label)
        {
            JsObject c = Parity.Case("json", index);
            Assert.Equal(Js.AsString(c.Get("pretty")), JsonWriter.Stringify(JsonReader.Parse(Js.AsString(c.Get("text"))!), 2));
            Assert.NotNull(label);
        }

        [Theory]
        [MemberData(nameof(Invalid))]
        public void InvalidTextIsRejectedLikeJs(int index, string label)
        {
            JsObject c = Parity.Case("json", index);
            bool rejected;
            try { JsonReader.Parse(Js.AsString(c.Get("text"))!); rejected = false; }
            catch (JsonParseException) { rejected = true; }
            Assert.Equal(Js.Truthy(c.Get("rejected")), rejected);
            Assert.NotNull(label);
        }
    }
}
