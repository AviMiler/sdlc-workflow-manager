// Parity: the template layer (field-type catalog, config cleaning/validation, template builders and clone, editing session and structure operations) matches the JS implementation case by case (fixture: tools/parity/templateCases.js); random ids come from the values the JS run recorded.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Templates
{
    public sealed class TemplateParityTests
    {
        private const string File = "templates";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsObject Env => Parity.Doc(File, "env");

        private static Actor Dana => Parity.ActorOf(Env.Get("actor"));

        private static string T0 => Js.AsString(Env.Get("t0"))!;

        private static string T1 => Js.AsString(Env.Get("t1"))!;

        /// <summary>Hands out the case's recorded random values in order; using more than JS did fails the test.</summary>
        private sealed class Recorded
        {
            private readonly List<double> values;

            public Recorded(JsValue? rand) => values = rand is JsArray a ? a.Items.Select(Js.ToNumber).ToList() : new List<double>();

            public int Used { get; private set; }

            public int Count => values.Count;

            public double Next()
            {
                if (Used >= values.Count) throw new XunitException("C# drew more random values than JS (" + values.Count + ")");
                return values[Used++];
            }
        }

        private static JsArray Strings(IEnumerable<string> list) => Js.StringArray(list);

        private static JsObject OkErrors(List<string> errors) => Js.Obj(("ok", errors.Count == 0), ("errors", Strings(errors)));

        private static JsArray Candidates(IEnumerable<Candidate> list) => new JsArray(list.Select(c => (JsValue)Js.Obj(("id", c.Id), ("label", c.Label))));

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            var rng = new Recorded(c.Get("rand"));
            string fn = Js.AsString(c.Get("fn"))!;
            JsValue? A(string k) => c.Get(k);
            string? type = Js.AsString(A("type"));
            Parity.Check(c, () => fn switch
            {
                "catalog" => new JsArray(FieldTypeCatalog.Types.Select(t => (JsValue)Js.Obj(("id", t.Id), ("label", t.Label), ("group", t.Group), ("description", t.Description)))),
                "requirements" => Strings(FieldTypeCatalog.Requirements),
                "defaultConfig" => FieldTypeCatalog.DefaultConfig(type),
                "flags" => Js.Obj(("displayOnly", FieldTypeCatalog.IsDisplayOnly(A("type"))), ("hasEntries", FieldTypeCatalog.Get(type)!.HasEntries), ("isList", FieldTypeCatalog.IsList(A("type")))),
                "clean" => FieldConfigRules.Clean(type, A("config")),
                "validate" => Strings(FieldConfigRules.Validate(type, A("config"))),
                "validateItemDef" => Strings(FieldConfigRules.ValidateItemDef(A("def"))),
                "validateDef" => OkErrors(FieldConfigRules.ValidateDef(A("def"))),
                "riskRuleOrDefault" => Domain.Rules.RiskRules.OrDefault(A("rule")),
                "validateRules" => OkErrors(FieldConfigRules.ValidateRules(A("rules"))),
                "newTemplate" => TemplateFactory.NewTemplate(A("props")!, Dana, T0, rng.Next),
                "newStage" => TemplateFactory.NewStage(A("props")!, Dana, T0, rng.Next),
                "newItem" => TemplateFactory.NewItem(type!, A("props")!, Dana, T0, rng.Next, null, Js.Truthy(A("withValue"))),
                "nextOrder" => new JsNumber(TemplateFactory.NextOrder(((JsArray)A("list")!).Items)),
                "cloneTemplate" => TemplateFactory.CloneTemplate(Parity.Doc(File, Js.AsString(A("docName"))!), Dana, T1, rng.Next),
                "ops" => RunOps(Parity.Doc(File, Js.AsString(A("docName"))!), (JsArray)A("steps")!, rng),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Equal(rng.Count, rng.Used);
        }

        private static JsObject RunOps(JsObject doc, JsArray steps, Recorded rng)
        {
            var session = new EditSession(doc, Dana, () => T1);
            var results = new JsArray();
            foreach (JsValue step in steps.Items)
            {
                var r = new JsObject();
                try
                {
                    JsValue? v = RunOp(session, Js.AsString(Js.Get(step, "op"))!, (JsObject)Js.Get(step, "args")!, rng);
                    if (v is not null) r.Set("value", v);
                }
                catch (Exception e) when (e is not XunitException)
                {
                    r.Set("throws", Js.Obj(("name", Parity.JsName(e)), ("message", e.Message)));
                }
                results.Items.Add(r);
            }
            return Js.Obj(("results", results), ("dirty", session.Dirty), ("working", session.Working));
        }

        private static JsValue? RunOp(EditSession s, string op, JsObject a, Recorded rng)
        {
            string Str(string k) => Js.ToJsString(a.Get(k));
            JsObject Obj(string k) => (JsObject)a.Get(k)!;
            string? Note() => Js.AsString(a.Get("note"));
            switch (op)
            {
                case "addStage": return new JsString(StructureOps.AddStage(s, Obj("props"), Dana, T1, rng.Next));
                case "addField": return new JsString(StructureOps.AddField(s, Str("stageId"), Str("type"), Obj("props"), Dana, T1, rng.Next));
                case "patchDef": StructureOps.PatchDef(s, Str("kind"), Str("id"), Obj("partial"), Note()); return null;
                case "setHidden": StructureOps.SetHidden(s, Str("kind"), Str("id"), Js.Truthy(a.Get("hidden"))); return null;
                case "deleteField": StructureOps.DeleteField(s, Str("id")); return null;
                case "deleteStage": StructureOps.DeleteStage(s, Str("id")); return null;
                case "moveStageTo": return StructureOps.MoveStageTo(s, Str("id"), Js.ToNumber(a.Get("index"))) ? JsBoolean.True : JsBoolean.False;
                case "moveFieldToStage": return StructureOps.MoveFieldToStage(s, Str("id"), Str("stageId"), Js.ToNumber(a.Get("index"))) ? JsBoolean.True : JsBoolean.False;
                case "duplicateField": return new JsString(StructureOps.DuplicateField(s, Str("id"), Dana, T1, rng.Next));
                case "duplicateStage": return new JsString(StructureOps.DuplicateStage(s, Str("id"), Dana, T1, rng.Next));
                case "stageCandidates": return Candidates(StructureOps.StageCandidates(s.Working, Str("id")));
                case "itemCandidates": return Candidates(StructureOps.ItemCandidates(s.Working, Str("id")));
                case "newDeadlock": return Js.StringArray(DependencyCycles.NewDeadlock(s.Base, s.Working));
                case "set": s.Set(Str("path"), a.Get("content"), Note()); return null;
                case "patch": s.Patch(Str("path"), Obj("partial"), Note()); return null;
                case "remove": s.Remove(Str("path")); return null;
                default: throw new XunitException("unknown op " + op);
            }
        }
    }
}
