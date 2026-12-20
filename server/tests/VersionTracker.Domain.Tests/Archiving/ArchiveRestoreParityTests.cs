// Parity: archive.isArchiveEligible (statuses, status dates in every ISO form, boundaries, day counts) and the decision of archive.restoreVersion (needs a new status / the live name is taken / what is written and removed, with the exact live document) match the JS implementation case by case (fixture: tools/parity/archiveCases.js, run under TZ=Asia/Jerusalem).
using System;
using System.Collections.Generic;
using VersionTracker.Domain.Archiving;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Archiving
{
    public sealed class ArchiveRestoreParityTests
    {
        private const string File = "archive";
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה כהן");

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            string fn = Js.AsString(c.Get("fn"))!;
            switch (fn)
            {
                case "eligible":
                    Parity.Check(c, () =>
                    {
                        bool? r = ArchiveRestore.IsArchiveEligible(Parity.Resolve(File, c.Get("doc")), Js.AsString(c.Get("now"))!, Js.ToNumber(c.Get("days")), TimeZoneInfo.Local);
                        if (r is null) throw new XunitException("the C# is unsure about a date the fixture expects it to know: " + label);
                        return JsBoolean.Of(r.Value);
                    }, label);
                    break;
                case "restore":
                    Restore(c, label);
                    break;
                default:
                    throw new XunitException("unknown fn " + fn);
            }
        }

        private static void Restore(JsObject c, string label)
        {
            JsObject archived = Parity.Doc(File, Js.AsString(c.Get("docName"))!);
            string archivePath = Js.AsString(c.Get("archivePath"))!;
            JsValue? live = Parity.Resolve(File, c.Get("liveDoc"));
            RestorePlan plan = ArchiveRestore.Plan(archived, archivePath, Js.AsString(c.Get("liveState"))!, live is JsNull ? null : live, Js.AsString(c.Get("now"))!, Js.ToNumber(c.Get("days")), Dana, Js.AsString(c.Get("status")), TimeZoneInfo.Local);
            var writes = new JsArray();
            if (plan.Status == "restore" && plan.Write) writes.Add(Js.Obj(("path", plan.Dest), ("doc", plan.Doc)));
            var removes = new JsArray();
            if (plan.Status == "restore") removes.Add(archivePath);
            JsObject actual = Js.Obj(("status", plan.Status == "restore" ? "restored" : plan.Status));
            if (plan.Status == "restore") actual.Set("path", plan.Dest);
            actual.Set("writes", writes);
            actual.Set("removes", removes);
            Parity.Same(Parity.Resolve(File, c.Get("value")), actual, label);
        }
    }
}
