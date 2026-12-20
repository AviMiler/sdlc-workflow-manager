// Parity: merging data, the value-problem texts, recording approval decisions and go/no-go votes (over an editing session, with the team in every state), the list-row writers and the web-URL guard match the JS implementation case by case (fixture: tools/parity/valueCases.js, run under TZ=Asia/Jerusalem); the new row's id comes from the values the JS run recorded.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Versions
{
    public sealed class FieldValueParityTests
    {
        private const string File = "values";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה כהן");
        private const string T1 = "2026-11-30T09:10:00.000Z";

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            JsValue? A(string k) => c.Get(k);
            string fn = Js.AsString(c.Get("fn"))!;
            var rand = new Queue<double>((c.Get("rand") as JsArray)?.Items.Select(Js.ToNumber) ?? Enumerable.Empty<double>());
            Parity.Check(c, () => fn switch
            {
                "mergeData" => FieldValues.MergeData(A("data"), (JsObject)A("partial")!),
                "valueProblem" => new JsString(FieldValues.ProblemOf(A("item")!).Hebrew),
                "applyDecision" => ApplyDecision(Parity.Doc(File, "decision-" + Js.AsString(A("variant"))), c),
                "applyDecisionOver" => ApplyDecision((JsObject)Js.DeepClone(A("doc"))!, c, true),
                "newRow" => NewRow(c, rand),
                "nextOrder" => new JsNumber(ListRowOps.NextOrder(A("entries"))),
                "rowContent" => ListRowOps.RowContent(A("el")!),
                "editRow" => ListRowOps.EditRow(Js.AsString(A("type"))!, A("cfg"), A("data")!, Js.AsString(A("key"))!, A("cell"), Js.AsString(A("nowLocal"))!),
                "localNow" => new JsString(ListRowOps.LocalNow(Js.AsString(A("now"))!)),
                "isWebUrl" => JsBoolean.Of(UrlRules.IsWebUrl(Js.AsString(A("url"))!)),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Empty(rand);
        }

        private static JsValue NewRow(JsObject c, Queue<double> rand)
        {
            NewRowResult r = ListRowOps.NewRow(Js.AsString(c.Get("type"))!, c.Get("cfg"), c.Get("entries"), rand.Dequeue);
            return Js.Obj(("id", r.Id), ("content", r.Content));
        }

        private static JsValue ApplyDecision(JsObject doc, JsObject c, bool withWorking = false)
        {
            string userId = Js.AsString(c.Get("userId"))!;
            string itemId = Js.AsString(c.Get("itemId"))!;
            var session = new EditSession(doc, new Actor(userId, "x"), () => T1);
            JsObject input = (JsObject)c.Get("input")!;
            DecisionResult r = Decisions.Apply(session, itemId, userId, new DecisionInput(Js.AsString(input.Get("entryKey")), Js.AsString(input.Get("decision")), Js.AsString(input.Get("vote")), Js.AsString(input.Get("comment"))));
            JsObject result = Js.Obj(("ok", r.Ok), ("reason", r.Reason is null ? null : new JsString(r.Reason)));
            JsObject output = Js.Obj(("result", result), ("dirty", session.Dirty));
            if (withWorking) output.Set("working", DocumentPathsValue(session.Working, itemId));
            return output;
        }

        private static JsValue? DocumentPathsValue(JsObject working, string itemId) => Js.Get(VersionTracker.Domain.Paths.DocumentPaths.FindItem(working, itemId)!.Item, "value");
    }
}
