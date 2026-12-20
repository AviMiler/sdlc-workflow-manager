// Parity: the component library model (normalize, environmentsOf, nextOrder, newComponent, cloneComponent, newSection, newField, newStatus, newEnvironment, newEnvironmentsDoc, templateUseCount, and the general-info rules fieldProblems / defaultConfig / typeLabel / isBaseId) matches the JS implementation case by case, with the random values the JS run recorded (fixture: tools/parity/componentCases.js, run under TZ=Asia/Jerusalem).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Components
{
    public sealed class ComponentParityTests
    {
        private const string File = "components";
        private const string T0 = "2026-11-30T09:00:00.000Z";
        private const string T1 = "2026-11-30T09:10:00.000Z";
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה כהן");

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        /// <summary>An input the JS run called with undefined is recorded as {undefinedInput:true}.</summary>
        private static JsValue? Defined(JsValue? v) => v is JsObject o && o.Has("undefinedInput") ? null : v;

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            JsValue? A(string k) => c.Get(k);
            string fn = Js.AsString(c.Get("fn"))!;
            var rand = new Queue<double>((c.Get("rand") as JsArray)?.Items.Select(Js.ToNumber) ?? Enumerable.Empty<double>());
            JsValue? Doc() => Js.DeepClone(((JsObject)Parity.Load(File).Get("docs")!).Get(Js.AsString(A("docName"))!));
            Parity.Check(c, () => fn switch
            {
                "normalize" => (JsValue?)ComponentLibrary.Normalize(Doc()) ?? JsNull.Instance,
                "environmentsOf" => ComponentLibrary.EnvironmentsOf(Doc()),
                "nextOrder" => new JsNumber(ComponentLibrary.NextOrder(Defined(A("input")))),
                "newComponent" => ComponentLibrary.NewComponent(Js.AsString(Js.Get(A("input"), "kind")) ?? "undefined", Js.AsString(Js.Get(A("input"), "name")), Js.AsString(Js.Get(A("input"), "description")), Dana, T0, rand.Dequeue),
                "cloneComponent" => ComponentLibrary.CloneComponent(Doc()!, Dana, T1, rand.Dequeue),
                "newSection" => Part(ComponentLibrary.NewSection(Doc()!, Js.AsString(Defined(A("label"))), rand.Dequeue)),
                "newField" => Part(ComponentLibrary.NewField(Doc()!, Js.AsString(A("label")), Js.AsString(A("type"))!, Defined(A("config")) as JsObject, rand.Dequeue)),
                "newStatus" => ComponentLibrary.NewStatus(Js.AsString(Defined(A("label"))), Js.Truthy(Defined(A("done"))), rand.Dequeue),
                "newEnvironment" => Part(ComponentLibrary.NewEnvironment(A("docName") is JsString ? Doc() : null, Js.AsString(A("label")), rand.Dequeue)),
                "newEnvironmentsDoc" => ComponentLibrary.NewEnvironmentsDoc(),
                "templateUseCount" => new JsNumber(ComponentLibrary.TemplateUseCount(Templates(Js.Truthy(A("noEntries"))), Js.AsString(A("componentId"))!)),
                "fieldProblems" => Js.StringArray(ComponentForm.FieldProblems(A("content")!)),
                "defaultConfig" => ComponentForm.DefaultConfig(Js.AsString(A("type"))!),
                "typeLabel" => new JsString(ComponentForm.TypeLabel(Js.AsString(A("type"))!)),
                "isBaseId" => JsBoolean.Of(ComponentForm.IsBaseId(Js.AsString(A("id"))!)),
                "constants" => Constants(),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Empty(rand);
        }

        private static JsValue Part(NewPart p) => Js.Obj(("id", p.Id), ("content", p.Content));

        /// <summary>The same template entries the generator built (rebuilt here: the fixture records the answer, not the input list).</summary>
        private static IEnumerable<(string State, JsObject? Doc)> Templates(bool none)
        {
            if (none) return Enumerable.Empty<(string, JsObject?)>();
            JsObject El(JsValue content) => ElementModel.NewElement(content, Dana, T0);
            JsObject Tpl(string id, JsValue? def, JsValue? comps)
            {
                var d = Js.Obj(("id", id));
                if (def is not null) d.Set("def", def);
                if (comps is not null) d.Set("components", comps);
                return d;
            }
            JsObject Entry(bool hidden) => El(Js.Obj(("order", 10), ("hidden", hidden)));
            return new (string, JsObject?)[]
            {
                ("ok", Tpl("tpl_a", El(Js.Obj(("name", "א"), ("hidden", false))), Js.Obj(("cmp_plan0001", Entry(false)), ("cmp_form0001", Entry(true))))),
                ("ok", Tpl("tpl_b", El(Js.Obj(("name", "ב"), ("hidden", true))), Js.Obj(("cmp_plan0001", Entry(false))))),
                ("ok", Tpl("tpl_c", El(Js.Obj(("name", "ג"))), Js.Obj(("cmp_plan0001", El(Js.Obj(("order", 10))))))),
                ("corrupt", Tpl("tpl_d", El(Js.Obj(("name", "ד"))), Js.Obj(("cmp_plan0001", Entry(false))))),
                ("ok", Tpl("tpl_e", El(Js.Obj(("name", "ה"))), new JsArray(new JsValue[] { 1 }))),
                ("ok", Tpl("tpl_f", null, null)),
                ("ok", null),
                ("ok", null)
            };
        }

        private static JsValue Constants() => Js.Obj(
            ("EXTRA_TYPES", Js.StringArray(ComponentCatalog.ExtraTypes)),
            ("BASE", Js.Obj(("PURPOSE", ComponentForm.BaseIds[0].Id), ("LINKS", ComponentForm.BaseIds[1].Id), ("RISKS", ComponentForm.BaseIds[2].Id))),
            ("GROUPS", new JsArray(ComponentForm.Groups.Select(g => (JsValue)Js.Obj(("id", g.Id), ("label", g.Label))))),
            ("DEFAULT_STATUSES", new JsArray(ComponentLibrary.DefaultStatuses.Select(s => (JsValue)Js.Obj(("label", s.Label), ("done", s.Done))))));
    }
}
