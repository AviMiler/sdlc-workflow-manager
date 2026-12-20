// Template validator (docs/MCP_PLAN.md §7): each rule reports a problem on the element it belongs to, over the sample template of the template parity fixture.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Templates
{
    public sealed class TemplateValidatorTests
    {
        // sample: stg_00000001 (תכנון: itm_00000004 text, itm_00000005 approval, itm_00000006 heading), stg_00000002 (פיתוח: itm_00000007 table,
        // itm_00000008 hidden date, itm_00000009 select, itm_00000010 task with damaged performers), stg_00000003 hidden; components aaaa, bbbb visible, cccc removed
        private static JsObject Sample() => Parity.Doc("templates", "sample");

        private static readonly Dictionary<string, bool> Positions = new Dictionary<string, bool> { ["qa"] = false, ["dev"] = false, ["ops"] = true };

        private static Dictionary<string, ComponentInfo> Library() => new Dictionary<string, ComponentInfo>
        {
            ["cmp_aaaaaaaa"] = new ComponentInfo("form", false, true),
            ["cmp_bbbbbbbb"] = new ComponentInfo("list", false, true)
        };

        private static List<string> Run(JsObject doc, Dictionary<string, ComponentInfo>? library = null) =>
            TemplateValidator.Validate(doc, Positions, library ?? Library()).Select(p => p.Element + " " + p.Code).ToList();

        private static JsObject ItemDef(JsObject doc, string id) => (JsObject)Js.Get(Paths.DocumentPaths.FindItem(doc, id)!.Item, "def")!;

        private static void SetPerformers(JsObject doc, string id, JsValue performers) =>
            ((JsObject)Js.Get(Paths.DocumentPaths.FindItem(doc, id)!.Item, "access")!).Set("performers", performers);

        [Fact]
        public void SampleOnlyFlagsTheDamagedPerformers()
        {
            Assert.Equal(new[] { "item:itm_00000010.access performers" }, Run(Sample()));
        }

        [Fact]
        public void PositionsMustExistAndBeVisible()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", Js.StringArray(new[] { "nope", "ops" }));
            Assert.Equal(new[] { "item:itm_00000010.access unknown-position", "item:itm_00000010.access hidden-position" }, Run(doc));
        }

        [Fact]
        public void PositionsOfReadsPositionsThenRoles()
        {
            var v2 = Js.Obj(("positions", Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "qa")), Js.Obj(("id", "old"), ("hidden", true)) })))));
            Assert.Equal(new Dictionary<string, bool> { ["qa"] = false, ["old"] = true }, TemplateValidator.PositionsOf(v2));
            var v1 = Js.Obj(("roles", Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "dev")) })))));
            Assert.Equal(new Dictionary<string, bool> { ["dev"] = false }, TemplateValidator.PositionsOf(v1));
            Assert.Empty(TemplateValidator.PositionsOf(null));
        }

        [Fact]
        public void ValueFieldNeedsPerformersAndDisplayFieldHasNone()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            ((JsObject)Paths.DocumentPaths.FindItem(doc, "itm_00000004")!.Item).Remove("access");
            ((JsObject)Paths.DocumentPaths.FindItem(doc, "itm_00000006")!.Item).Set("access", ElementModel.NewElement(Js.Obj(("performers", "all")), new Actor("usr_dana0001", "x"), "2026-01-01T00:00:00.000Z"));
            ItemDef(doc, "itm_00000006").Set("requirement", "block");
            Assert.Equal(new[] { "item:itm_00000004.access performers-missing", "item:itm_00000006.def requirement", "item:itm_00000006.access performers" }, Run(doc));
        }

        [Fact]
        public void NameRulesAndIdsAreChecked()
        {
            JsObject doc = Sample();
            ((JsObject)doc.Get("def")!).Set("name", "  ");
            ((JsObject)doc.Get("rules")!).Set("releaseGate", "never");
            doc.Set("id", "tpl_BAD");
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            Assert.Equal(new[] { " template-id", "def template-name", "rules rules" }, Run(doc));
        }

        [Fact]
        public void RiskRuleMustBeValidAndNameTemplateStages()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            JsObject risk = (JsObject)doc.Get("riskRule")!;
            risk.Set("soonRules", new JsArray(new JsValue[] { Js.Obj(("stage", "stg_zzzzzzzz"), ("days", 3)) }));
            Assert.Equal(new[] { "riskRule risk-rule-stage" }, Run(doc));
            risk.Set("blocked", "yes");
            Assert.Equal(new[] { "riskRule risk-rule" }, Run(doc));
        }

        [Fact]
        public void DependenciesMustNameVisibleTargetsWithoutCycles()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            // stage on a hidden stage; field on a hidden field; field on a display-only field; a cycle 4 -> 5 -> 4
            JsObject s1 = (JsObject)Js.Get(((JsArray)doc.Get("stages")!)[1], "def")!;
            s1.Set("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", "stg_00000003"), ("mode", "warn")) }));
            ItemDef(doc, "itm_00000009").Set("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", "itm_00000008"), ("mode", "warn")), Js.Obj(("itemId", "itm_00000006"), ("mode", "sometimes")) }));
            ItemDef(doc, "itm_00000004").Set("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", "itm_00000005"), ("mode", "block")) }));
            List<string> got = Run(doc);
            Assert.Contains("stage:stg_00000001.def dependency", got);
            Assert.Contains("item:itm_00000009.def dependency-mode", got);
            Assert.Equal(2, got.Count(x => x == "item:itm_00000009.def dependency"));
            Assert.Contains("item:itm_00000004.def dependency", got);
            Assert.Contains("item:itm_00000005.def dependency", got);
        }

        [Fact]
        public void FieldConfigProblemsAndThePatternDeviation()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            ((JsObject)ItemDef(doc, "itm_00000004").Get("config")!).Set("pattern", "(?<year>\\d{4})");
            ((JsObject)ItemDef(doc, "itm_00000009").Get("config")!).Set("options", new JsArray());
            List<TemplateProblem> problems = TemplateValidator.Validate(doc, Positions, Library());
            // stored stage order: stg_00000002 first
            Assert.Equal(new[] { "item:itm_00000009.def", "item:itm_00000004.def" }, problems.Select(p => p.Element));
            Assert.Equal(FieldConfigRules.UnsupportedPattern, problems[1].Message);
        }

        [Fact]
        public void PatternValidityAndSubset()
        {
            Assert.Empty(FieldConfigRules.Validate("text", Js.Obj(("pattern", "^[0-9]{3}$"))));
            Assert.Equal(new[] { FieldConfigRules.InvalidPattern }, FieldConfigRules.Validate("text", Js.Obj(("pattern", "("))));
            Assert.Equal(new[] { FieldConfigRules.UnsupportedPattern }, FieldConfigRules.Validate("text", Js.Obj(("pattern", "\\p{L}"))));
            Assert.Equal(new[] { FieldConfigRules.UnsupportedPattern }, FieldConfigRules.Validate("text", Js.Obj(("pattern", 5))));
        }

        [Fact]
        public void ComponentsMustExistBeVisibleAndHoldOneForm()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            Assert.Equal(new[] { "component:cmp_bbbbbbbb component-missing" }, Run(doc, new Dictionary<string, ComponentInfo> { ["cmp_aaaaaaaa"] = new ComponentInfo("form", false, true) }));
            Assert.Equal(new[] { "component:cmp_bbbbbbbb component-hidden" }, Run(doc, new Dictionary<string, ComponentInfo> { ["cmp_aaaaaaaa"] = new ComponentInfo("form", false, true), ["cmp_bbbbbbbb"] = new ComponentInfo("list", true, true) }));
            Assert.Equal(new[] { "component:cmp_bbbbbbbb component-form" }, Run(doc, new Dictionary<string, ComponentInfo> { ["cmp_aaaaaaaa"] = new ComponentInfo("form", false, true), ["cmp_bbbbbbbb"] = new ComponentInfo("form", false, true) }));
            Assert.Equal(new[] { "component:cmp_aaaaaaaa component-missing" }, Run(doc, new Dictionary<string, ComponentInfo> { ["cmp_aaaaaaaa"] = new ComponentInfo(null, false, false), ["cmp_bbbbbbbb"] = new ComponentInfo("list", false, true) }));
        }

        [Fact]
        public void StageShapeIsChecked()
        {
            JsObject doc = Sample();
            SetPerformers(doc, "itm_00000010", new JsString("all"));
            JsObject s3 = (JsObject)Js.Get(((JsArray)doc.Get("stages")!)[2], "def")!;
            s3.Set("title", "");
            s3.Set("order", "x");
            Assert.Equal(new[] { "stage:stg_00000003.def stage-title", "stage:stg_00000003.def order" }, Run(doc));
        }
    }
}
