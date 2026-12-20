// Parity: creating a version from a template, its file name, the duplicate check, the new-version validation, the pull diff / apply over an editing session and the team-holder filter match the JS implementation case by case (fixture: tools/parity/versionCases.js); random ids come from the values the JS run recorded.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Versions
{
    public sealed class VersionParityTests
    {
        private const string File = "versions";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsObject Env => Parity.Doc(File, "env");

        private static Actor Dana => Parity.ActorOf(Env.Get("actor"));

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

        private static JsObject Template(string name) => Parity.Doc(File, name);

        private static JsObject VersionDoc(string name) => (JsObject)Js.DeepClone(((JsObject)((JsObject)Parity.Load(File).Get("docs")!).Get("versions")!).Get(name))!;

        private static IReadOnlyList<string>? Ids(JsValue? v) => v is JsArray a ? a.Items.Select(x => Js.AsString(x)!).ToList() : null;

        private static JsArray Users(IEnumerable<UserChoice> list) => new JsArray(list.Select(u => (JsValue)u.ToJs()));

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            var rng = new Recorded(c.Get("rand"));
            string fn = Js.AsString(c.Get("fn"))!;
            JsValue? A(string k) => c.Get(k);
            Parity.Check(c, () => fn switch
            {
                "createVersion" => VersionFactory.CreateFromTemplate(Template(Js.AsString(A("docName"))!), (JsObject)A("meta")!, Parity.ActorOf(A("actor")), Js.AsString(A("now"))!, A("picks") as JsObject, rng.Next),
                "versionFileName" => new JsString(VersionFactory.FileName(Js.AsString(A("productId"))!, Js.AsString(A("versionNumber"))!, rng.Next)),
                "findDuplicate" => Dup(A("entries")!, Js.AsString(A("productId"))!, Js.AsString(A("versionNumber"))!),
                "validateNewVersion" => Js.StringArray(VersionFactory.ValidateNewVersion((JsObject)A("input")!)),
                "pullDiff" => TemplatePull.Diff(VersionDoc(Js.AsString(A("versionName"))!), Template(Js.AsString(A("templateName"))!), Js.Truthy(A("includeHidden"))).ToJs(),
                "applyPull" => ApplyPull(c),
                "holders" => Users(TeamHolders.Holders(A("usersDoc"), Js.AsString(A("positionId"))!)),
                "managerCandidates" => Users(TeamHolders.ManagerCandidates(A("usersDoc"), Parity.Strings(A("skip")))),
                "holdsCheck" => new JsArray(((JsArray)A("checks")!).Items.Select(x => (JsValue)(TeamHolders.Holds(A("usersDoc"), Js.AsString(Js.Get(x, "0"))!, Js.AsString(Js.Get(x, "1"))!) ? JsBoolean.True : JsBoolean.False))),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Equal(rng.Count, rng.Used);
        }

        private static JsValue Dup(JsValue entries, string productId, string number)
        {
            List<VersionFileEntry> list = ((JsArray)entries).Items.Select(e => new VersionFileEntry(Js.AsString(Js.Get(e, "file"))!, Js.AsString(Js.Get(e, "state"))!, Js.Get(e, "doc") as JsObject)).ToList();
            string? file = VersionFactory.FindDuplicate(list, productId, number);
            return file is null ? JsNull.Instance : new JsString(file);
        }

        private static JsObject ApplyPull(JsObject c)
        {
            var session = new EditSession(VersionDoc(Js.AsString(c.Get("versionName"))!), Dana, () => T1);
            JsObject sel = (JsObject)c.Get("selection")!;
            PullResult result = TemplatePull.Apply(session, Template(Js.AsString(c.Get("templateName"))!), new PullSelection(Ids(sel.Get("stageIds")), Ids(sel.Get("itemIds"))), Dana, T1);
            return Js.Obj(("result", result.ToJs()), ("dirty", session.Dirty));
        }
    }
}
