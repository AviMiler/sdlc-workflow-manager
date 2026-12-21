// Catalog-control enforcement of the template validator (P3 of docs/MCP_QA_REPORT_2026-12-20.md): each bad config is a field-config problem, valid ones are not.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Templates
{
    public sealed class ConfigControlRulesTests
    {
        private static readonly Dictionary<string, bool> Positions = new Dictionary<string, bool> { ["qa"] = false, ["dev"] = false, ["ops"] = true };

        private static List<string> Run(string type, JsObject config)
        {
            JsObject doc = Parity.Doc("templates", "sample");
            var item = Paths.DocumentPaths.FindItem(doc, "itm_00000004")!.Item;
            ((JsObject)Js.Get(item, "access")!).Set("performers", new JsString("all"));
            JsObject def = (JsObject)Js.Get(item, "def")!;
            def.Set("type", type);
            def.Set("config", config);
            var library = new Dictionary<string, ComponentInfo> { ["cmp_aaaaaaaa"] = new ComponentInfo(false, true), ["cmp_bbbbbbbb"] = new ComponentInfo(false, true) };
            JsObject other = (JsObject)Js.Get(Paths.DocumentPaths.FindItem(doc, "itm_00000010")!.Item, "access")!;
            other.Set("performers", new JsString("all"));
            return TemplateValidator.Validate(doc, Positions, library).Where(p => p.Element == "item:itm_00000004.def").Select(p => p.Code).ToList();
        }

        private static JsArray Opts(params string[] ids) => new JsArray(ids.Select(i => (JsValue)Js.Obj(("id", i), ("label", i))));

        [Fact] public void NegativeMaxFailedIsRejected() => Assert.Contains("field-config", Run("testResults", Js.Obj(("maxFailed", -1))));
        [Fact] public void FractionalMaxFailedIsRejected() => Assert.Contains("field-config", Run("testResults", Js.Obj(("maxFailed", 1.5))));
        [Fact] public void ZeroMaxFailedIsValid() => Assert.DoesNotContain("field-config", Run("testResults", Js.Obj(("maxFailed", 0))));
        [Fact] public void UnknownToneIsRejected() => Assert.Contains("field-config", Run("info", Js.Obj(("text", "x"), ("tone", "loud"))));
        [Fact] public void WarningToneIsValid() => Assert.DoesNotContain("field-config", Run("info", Js.Obj(("text", "x"), ("tone", "warning"))));
        [Fact] public void MultiselectMinAboveOptionCountIsRejected() => Assert.Contains("field-config", Run("multiselect", Js.Obj(("options", Opts("a", "b")), ("min", 3))));
        [Fact] public void MultiselectMinWithinOptionsIsValid() => Assert.DoesNotContain("field-config", Run("multiselect", Js.Obj(("options", Opts("a", "b")), ("min", 2))));
        [Fact] public void TextareaZeroRowsIsRejected() => Assert.Contains("field-config", Run("textarea", Js.Obj(("rows", 0))));
        [Fact] public void TextareaFourRowsIsValid() => Assert.DoesNotContain("field-config", Run("textarea", Js.Obj(("rows", 4))));
        [Fact] public void UnknownPersonRoleIsRejected() => Assert.Contains("field-config", Run("person", Js.Obj(("role", "nobody"))));
        [Fact] public void HiddenPersonRoleIsRejected() => Assert.Contains("field-config", Run("person", Js.Obj(("role", "ops"))));
        [Fact] public void KnownOrNullPersonRoleIsValid()
        {
            Assert.DoesNotContain("field-config", Run("person", Js.Obj(("role", "qa"))));
            Assert.DoesNotContain("field-config", Run("person", Js.Obj(("role", JsNull.Instance))));
        }
        [Fact] public void NumberWithNullBoundsIsValid() => Assert.DoesNotContain("field-config", Run("number", Js.Obj(("min", JsNull.Instance), ("max", 5))));
    }
}
