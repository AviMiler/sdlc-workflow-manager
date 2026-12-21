// FieldInput.Config: a given doneOptions entry must name an existing option (by id or label); it is an error, not silently dropped.
using System;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools;
using VersionTracker.Mcp.Tools.Templates;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class FieldInputDoneOptionsTests
    {
        private static JsObject Given(string done) => Js.Obj(("options", new JsArray(new JsValue[] { Js.Obj(("label", "A")), Js.Obj(("label", "B")) })), ("doneOptions", Js.StringArray(new[] { done })));

        [Fact]
        public void UnknownDoneOptionIsAnError() =>
            Assert.Throws<ToolFailure>(() => FieldInput.Config("select", Given("C"), null, () => 0.5));

        [Fact]
        public void DoneOptionByLabelStillResolves()
        {
            JsObject cfg = FieldInput.Config("select", Given("B"), null, () => 0.5);
            Assert.Single(((JsArray)cfg.Get("doneOptions")!).Items);
        }
    }
}
