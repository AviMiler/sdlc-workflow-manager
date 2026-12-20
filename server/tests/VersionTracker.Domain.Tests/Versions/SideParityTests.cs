// Parity: the side lists and linked screens of a version (reading with every viewer / scope / hidden filter, damaged entries, next order, new list and new screen with the random values the JS run recorded, stored config, own content, the Hebrew problems) match the JS implementation case by case (fixture: tools/parity/sideCases.js, run under TZ=Asia/Jerusalem).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Versions
{
    public sealed class SideParityTests
    {
        private const string File = "sides";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsValue Strings(IEnumerable<string> items) => Js.StringArray(items);

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            JsValue? A(string k) => c.Get(k);
            string fn = Js.AsString(c.Get("fn"))!;
            var rand = new Queue<double>((c.Get("rand") as JsArray)?.Items.Select(Js.ToNumber) ?? Enumerable.Empty<double>());
            JsObject Doc() => Parity.Doc(File, Js.AsString(A("docName"))!);
            JsValue? Input(string key) => Js.Get(A("input"), key);
            Parity.Check(c, () => fn switch
            {
                "sideLists.list" => new JsArray(SideLists.List(Doc(), Js.StrictEquals(Js.Get(A("options"), "includeHidden"), JsBoolean.True), Js.AsString(Js.Get(A("options"), "viewer")), Js.AsString(Js.Get(A("options"), "scope")) ?? "all").Select(Summary)),
                "sideLists.skippedCount" => new JsNumber(SideLists.SkippedCount(Doc())),
                "sideLists.nextOrder" => new JsNumber(SideListOps.NextOrder(Doc())),
                "sideLists.configFor" => SideListOps.ConfigFor(Js.AsString(A("type")), A("config")),
                "sideLists.newList" => NewList(Doc(), A("input")!, rand),
                "sideLists.contentOf" => SideListOps.ContentOf(A("el")!),
                "sideLists.validate" => Strings(SideListOps.Validate(Js.AsString(Input("name")), Input("type"), Input("config"))),
                "linkedScreens.list" => new JsArray(LinkedScreens.List(Doc(), Js.StrictEquals(A("includeHidden"), JsBoolean.True)).Select(ScreenSummary)),
                "linkedScreens.skippedCount" => new JsNumber(LinkedScreens.SkippedCount(Doc())),
                "linkedScreens.nextOrder" => new JsNumber(LinkedScreens.NextOrder(Doc())),
                "linkedScreens.newScreen" => NewScreen(Doc(), A("input")!, rand),
                "linkedScreens.contentOf" => LinkedScreens.ContentOf(A("el")!),
                "linkedScreens.validate" => Strings(LinkedScreens.Validate(Js.AsString(Input("name")), Js.AsString(Input("url")))),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Empty(rand);
        }

        private static JsValue Summary(SideList s) => Js.Obj(("id", s.Id), ("name", s.Name), ("type", s.Type), ("config", s.Config), ("hidden", s.Hidden), ("order", s.Order), ("owner", s.Owner is null ? JsNull.Instance : new JsString(s.Owner)));

        private static JsValue ScreenSummary(ScreenRow s) => Js.Obj(("id", s.Id), ("name", s.Name), ("url", s.Url), ("hidden", s.Hidden), ("order", s.Order));

        private static JsValue NewList(JsObject doc, JsValue input, Queue<double> rand)
        {
            NewSideList n = SideListOps.NewList(doc, Js.AsString(Js.Get(input, "name")), Js.AsString(Js.Get(input, "type")), Js.Get(input, "config"), Js.AsString(Js.Get(input, "owner")), rand.Dequeue);
            return Js.Obj(("id", n.Id), ("content", n.Content));
        }

        private static JsValue NewScreen(JsObject doc, JsValue input, Queue<double> rand)
        {
            NewScreen n = LinkedScreens.New(doc, Js.AsString(Js.Get(input, "name")), Js.AsString(Js.Get(input, "url")), rand.Dequeue);
            return Js.Obj(("id", n.Id), ("content", n.Content));
        }
    }
}
