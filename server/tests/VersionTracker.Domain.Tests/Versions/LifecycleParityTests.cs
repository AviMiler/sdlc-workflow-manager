// Parity: the lifecycle moves of the "⋯" menu and the status change through the release gate (blocked / confirm / ok, over an editing session) match the JS implementation case by case (fixture: tools/parity/lifecycleCases.js, run under TZ=Asia/Jerusalem).
using System.Collections.Generic;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Versions
{
    public sealed class LifecycleParityTests
    {
        private const string File = "lifecycle";
        private const string T1 = "2026-11-30T09:10:00.000Z";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            string fn = Js.AsString(c.Get("fn"))!;
            Parity.Check(c, () => fn switch
            {
                "lifecycleMoves" => new JsArray(new List<JsValue>(System.Linq.Enumerable.Select(Lifecycle.Moves(c.Get("status")), m => (JsValue)m.ToJs()))),
                "changeStatus" => ChangeStatus(c),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
        }

        private static JsValue ChangeStatus(JsObject c)
        {
            var session = new EditSession(Parity.Doc(File, Js.AsString(c.Get("docName"))!), new Actor("usr_dana0001", "דנה כהן"), () => T1);
            StatusChange r = Lifecycle.ChangeStatus(session, Js.AsString(c.Get("to"))!, Js.Truthy(c.Get("confirmed")), Js.AsString(c.Get("note")));
            JsObject result = Js.Obj(("ok", r.Ok), ("reason", r.Reason is null ? null : new JsString(r.Reason)), ("gate", r.Gate.ToJs()));
            return Js.Obj(("result", result), ("dirty", session.Dirty), ("status", Js.Get(Js.Get(session.Working.Get("meta"), "status"), "value")));
        }
    }
}
