// Unit tests for the JSON model pieces parity cannot carry through a JSON file: NaN/Infinity, undefined, JS operators.
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Domain.Tests.Json
{
    public sealed class JsonModelTests
    {
        [Fact]
        public void NonFiniteNumbersSerializeAsNullAndUndefinedAsNothing()
        {
            var o = Js.Obj(("a", double.NaN), ("b", double.PositiveInfinity), ("c", null), ("d", 1));
            Assert.Equal("{\"a\":null,\"b\":null,\"d\":1}", JsonWriter.Stringify(o));
            Assert.Null(JsonWriter.Stringify(null));
            Assert.Equal("null", JsonWriter.Stringify(Js.DeepClone(new JsNumber(double.NaN))));
        }

        [Fact]
        public void ArrayIndexKeysComeFirstLikeJs()
        {
            var o = new JsObject();
            o.Set("b", 1);
            o.Set("10", 1);
            o.Set("2", 1);
            o.Set("01", 1);
            o.Set("4294967295", 1);
            Assert.Equal(new[] { "2", "10", "b", "01", "4294967295" }, o.Keys);
        }

        [Fact]
        public void OperatorsFollowJs()
        {
            Assert.False(Js.Truthy(new JsString("")));
            Assert.False(Js.Truthy(new JsNumber(double.NaN)));
            Assert.True(Js.Truthy(new JsObject()));
            Assert.Equal("31", Js.AsString(Js.PlusOne(new JsString("3"))));
            Assert.Equal(1, ((JsNumber)Js.PlusOne(JsNull.Instance)).Value);
            Assert.True(double.IsNaN(((JsNumber)Js.PlusOne(null)).Value));
            Assert.True(Js.StrictEquals(null, null));
            Assert.False(Js.StrictEquals(null, JsNull.Instance));
            Assert.Throws<JsTypeError>(() => Js.Get(null, "x"));
            Assert.Equal("", Js.Trim(" \t\u00a0\u3000\ufeff\u2028"));
            Assert.Equal("\u0085", Js.Trim("\u0085"));
        }
    }
}
