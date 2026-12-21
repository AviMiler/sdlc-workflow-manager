// Parity: the library index, the component list of a version and a component's data in a version (table rows, numbering, new row, status per environment, field values and field items) match the JS implementation case by case (fixture: tools/parity/versionComponentCases.js, run under TZ=Asia/Jerusalem).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Components
{
    public sealed class VersionComponentParityTests
    {
        private const string File = "version-components";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsValue Strings(IEnumerable<string> items) => Js.StringArray(items);

        private static ComponentIndex Lib(string name) =>
            LibraryIndex.FromEntries(((JsArray)Parity.Doc(File, "lib:" + name).Get("entries")!).Items.Select(e => new LibraryFile(Js.AsString(Js.Get(e, "file"))!, Js.AsString(Js.Get(e, "state"))!, Js.Get(e, "doc") as JsObject)));

        private static JsObject Def(string libName, string id) => LibraryIndex.EntryOf(Lib(libName), id)!.Def!;

        private static JsValue Name(string? s) => s is null ? JsNull.Instance : new JsString(s);

        private static JsValue Summary(ComponentRow r) => Js.Obj(("id", r.Id), ("blockId", r.BlockId), ("cells", r.Cells), ("status", r.Status), ("order", r.Order), ("hidden", r.Hidden));

        private static JsObject Block(string id) => ((JsArray)Def("mixed", "cmp_main0001").Get("blocks")!).Items.OfType<JsObject>().First(b => Js.IsString(b.Get("id"), id));

        private static JsValue IndexView(ComponentIndex lib)
        {
            var comps = new JsObject();
            foreach (var p in lib.Components)
            {
                LibraryEntry e = p.Value;
                comps.Set(p.Key, e.State == "ok" ? Js.Obj(("state", "ok"), ("def", e.Def)) : e.State == "damaged" ? Js.Obj(("state", "damaged")) : Js.Obj(("state", e.State), ("name", e.Name)));
            }
            return Js.Obj(("components", comps), ("environments", lib.Environments));
        }

        private static JsValue NewPartView(NewPart n) => Js.Obj(("id", n.Id), ("content", n.Content));

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            JsValue? A(string k) => c.Get(k);
            string fn = Js.AsString(c.Get("fn"))!;
            var rand = new Queue<double>((c.Get("rand") as JsArray)?.Items.Select(Js.ToNumber) ?? Enumerable.Empty<double>());
            JsObject Doc(string key = "docName") => Parity.Doc(File, Js.AsString(A(key))!);
            string Cmp() => Js.AsString(A("cmpId"))!;
            string Str(string k) => Js.AsString(A(k))!;
            bool Flag(string k) => Js.StrictEquals(A(k), JsBoolean.True);
            IReadOnlyList<string> Ids(string k) => ((JsArray)A(k)!).Items.Select(x => Js.AsString(x)!).ToList();
            Parity.Check(c, () => fn switch
            {
                "libraryIndex.fromEntries" => IndexView(Lib(Str("libName"))),
                "libraryIndex.definitions" => Strings(LibraryIndex.Definitions(Lib(Str("libName")), Flag("includeHidden")).Select(d => Js.AsString(d.Get("id"))!)),
                "versionComponents.entries" => new JsArray(VersionComponentList.Entries(Doc(), Flag("includeHidden")).Select(x => (JsValue)Js.Obj(("id", x.Id), ("order", x.Order), ("hidden", x.Hidden)))),
                "versionComponents.nextOrder" => new JsNumber(VersionComponentList.NextOrder(Doc())),
                "versionComponents.idsOf" => Strings(VersionComponentList.IdsOf(Doc())),
                "versionComponents.isLocked" => JsBoolean.Of(VersionComponents.IsLocked(Doc())),
                "versionComponents.tabs" => new JsArray(VersionComponentList.Tabs(Doc(), Lib(Str("libName"))).Select(t => t.State == "ok" ? Js.Obj(("id", t.Id), ("state", "ok"), ("def", t.Def)) : Js.Obj(("id", t.Id), ("state", "unavailable"), ("why", t.Why!), ("name", t.Name!)))),
                "versionComponents.addable" => new JsArray(VersionComponentList.AddableFor(Doc(), Lib(Str("libName")), Ids("templateIds")).Select(x => (JsValue)Js.Obj(("id", x.Id), ("name", x.Name), ("fromTemplate", x.FromTemplate), ("removed", x.Removed)))),
                "versionComponents.suggestion" => VersionComponentList.Suggestion(Doc(), Lib(Str("libName")), Ids("templateIds"), Ids("dismissed")) is { } s ? Js.Obj(("id", s.Id), ("name", s.Name)) : JsNull.Instance,
                "componentData.skippedCount" => new JsNumber(ComponentData.SkippedCount(Doc(), Cmp())),
                "componentData.rows" => new JsArray(ComponentData.Rows(Doc(), Cmp(), Str("blockId"), Flag("includeHidden")).Select(Summary)),
                "componentData.numbers" => NumbersView(ComponentData.Numbers(ComponentData.Rows(Doc(), Cmp(), Str("blockId"), Flag("includeHidden")))),
                "componentData.valueOf" => ComponentData.ValueOf(Doc(), Cmp(), Str("fieldId")),
                "componentData.fieldItem" => ComponentData.FieldItem(Doc(), Cmp(), A("field")!),
                "componentData.statusOf" => Name(ComponentData.StatusOf(Block(Str("statusBlock")), ComponentData.Rows(Doc(), Cmp(), Str("blockId"), true).First(r => r.Id == Str("recId")).Status, Str("envId"))),
                "componentData.statusLabel" => new JsString(ComponentData.StatusLabel(Block(Str("statusBlock")), Js.AsString(A("statusId")))),
                "componentData.newRow" => NewPartView(ComponentData.NewRow(Doc(), Cmp(), Str("blockId"), rand.Dequeue)),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Empty(rand);
        }

        private static JsValue NumbersView(Dictionary<string, int> numbers)
        {
            var o = new JsObject();
            foreach (var p in numbers) o.Set(p.Key, p.Value);
            return o;
        }
    }
}
