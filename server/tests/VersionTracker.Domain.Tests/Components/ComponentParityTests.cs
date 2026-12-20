// Parity: the component library model (normalize, environmentsOf, nextOrder, newComponent, cloneComponent, newBlock, newEnvironment, newEnvironmentsDoc, templateUseCount) and the block rules (type checks and labels, newBlockContent, newField, newStatus, visible parts, hasStatus, blockProblems, fieldItem, the type lists) match the JS implementation case by case, with the random values the JS run recorded (fixture: tools/parity/componentCases.js, run under TZ=Asia/Jerusalem).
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
                "newComponent" => ComponentLibrary.NewComponent(Js.AsString(Js.Get(A("input"), "name")), Js.AsString(Js.Get(A("input"), "description")), Dana, T0, rand.Dequeue),
                "cloneComponent" => ComponentLibrary.CloneComponent(Doc(), Dana, T1, rand.Dequeue),
                "newBlock" => Part(ComponentLibrary.NewBlock(Doc(), Js.AsString(A("type")), rand.Dequeue)),
                "newField" => ComponentBlocks.NewField(Js.AsString(A("type"))!, Js.AsString(A("label")), rand.Dequeue),
                "newStatus" => ComponentBlocks.NewStatus(Js.AsString(Defined(A("label"))), rand.Dequeue),
                "newEnvironment" => Part(ComponentLibrary.NewEnvironment(A("docName") is JsString ? Doc() : null, Js.AsString(A("label")), rand.Dequeue)),
                "newEnvironmentsDoc" => ComponentLibrary.NewEnvironmentsDoc(),
                "templateUseCount" => new JsNumber(ComponentLibrary.TemplateUseCount(Templates(Js.Truthy(A("noEntries"))), Js.AsString(A("componentId"))!)),
                "blockProblems" => Js.StringArray(ComponentBlocks.BlockProblems(A("block"))),
                "visibleFields" => new JsArray(ComponentBlocks.VisibleFields(A("block"))),
                "visibleColumns" => new JsArray(ComponentBlocks.VisibleColumns(A("block"))),
                "visibleStatuses" => new JsArray(ComponentBlocks.VisibleStatuses(A("block"))),
                "hasStatus" => JsBoolean.Of(ComponentBlocks.HasStatus(A("block"))),
                "isBlockType" => JsBoolean.Of(ComponentBlocks.IsBlockType(A("type"))),
                "blockLabel" => new JsString(ComponentBlocks.BlockLabel(Js.AsString(A("type")))),
                "newBlockContent" => ComponentBlocks.NewBlockContent(Js.AsString(A("type")), Js.ToNumber(A("order"))),
                "isFieldType" => JsBoolean.Of(ComponentBlocks.IsFieldType(A("type"))),
                "fieldLabel" => new JsString(ComponentBlocks.FieldLabel(Js.AsString(A("type")))),
                "columnLabel" => new JsString(ComponentBlocks.ColumnLabel(Js.AsString(A("kind")))),
                "fieldItem" => ComponentBlocks.FieldItem(A("field")!, A("data") as JsObject),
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
                ("ok", Tpl("tpl_a", El(Js.Obj(("name", "א"), ("hidden", false))), Js.Obj(("cmp_full0001", Entry(false)), ("cmp_empt0001", Entry(true))))),
                ("ok", Tpl("tpl_b", El(Js.Obj(("name", "ב"), ("hidden", true))), Js.Obj(("cmp_full0001", Entry(false))))),
                ("ok", Tpl("tpl_c", El(Js.Obj(("name", "ג"))), Js.Obj(("cmp_full0001", El(Js.Obj(("order", 10))))))),
                ("corrupt", Tpl("tpl_d", El(Js.Obj(("name", "ד"))), Js.Obj(("cmp_full0001", Entry(false))))),
                ("ok", Tpl("tpl_e", El(Js.Obj(("name", "ה"))), new JsArray(new JsValue[] { 1 }))),
                ("ok", Tpl("tpl_f", null, null)),
                ("ok", null),
                ("ok", null)
            };
        }

        private static JsValue Constants() => Js.Obj(
            ("BLOCK_TYPES", new JsArray(ComponentBlocks.BlockTypes.Select(t => (JsValue)Js.Obj(("id", t.Id), ("label", t.Label))))),
            ("FIELD_TYPES", new JsArray(ComponentBlocks.FieldTypes.Select(t => (JsValue)Js.Obj(("id", t.Id), ("label", t.Label), ("renderAs", t.RenderAs))))),
            ("COLUMN_KINDS", new JsArray(ComponentBlocks.ColumnKinds.Select(t => (JsValue)Js.Obj(("id", t.Id), ("label", t.Label))))),
            ("LAYOUTS", new JsArray(ComponentBlocks.Layouts.Select(n => (JsValue)new JsNumber(n)))));
    }
}
