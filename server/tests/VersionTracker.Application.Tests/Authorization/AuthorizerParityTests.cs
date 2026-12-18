// Parity: PermissionAuthorizer check/finalize give the JS verdicts (ok, reason, denied with paths/objects/reasons/cause, error text) for every authorizer call the JS permission tests made (perm-authorizer.json), replaying the files the JS hook read. Phase-B2 cases must be refused with 'not-implemented'; C# may refuse more (counted), never less.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Schema;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Abstractions;
using Xunit.Sdk;

namespace VersionTracker.Application.Tests.Authorization
{
    /// <summary>Answers reads from what the JS hook read (anything else is missing); the B1 authorizer never lists.</summary>
    internal sealed class ReplayIo : IAuthorizerIo
    {
        private readonly JsObject reads;

        public ReplayIo(JsObject reads) { this.reads = reads; }

        public Task<ReadOutcome> ReadJsonAsync(string path)
        {
            JsValue? r = reads.Get(path);
            if (r is null) return Task.FromResult(new ReadOutcome("missing"));
            return Task.FromResult(new ReadOutcome(Js.AsString(Js.Get(r, "state"))!, Js.Get(r, "doc") as JsObject, Js.AsString(Js.Get(r, "error"))));
        }

        public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => throw new InvalidOperationException("the phase B1 authorizer must not list folders (" + dir + ")");
    }

    public sealed class AuthorizerParityTests
    {
        private const string File = "perm-authorizer";
        private readonly ITestOutputHelper output;

        public AuthorizerParityTests(ITestOutputHelper output) { this.output = output; }

        private static Actor? ActorOf(JsValue? v) => v is JsObject ? Parity.ActorOf(v) : null;

        [Fact]
        public async Task VerdictsMatchJs()
        {
            var authorizer = new PermissionAuthorizer();
            JsArray cases = Parity.CasesOf(File);
            var failures = new List<string>();
            int compared = 0, b2 = 0, stricter = 0;
            for (int i = 0; i < cases.Count; i++)
            {
                var c = (JsObject)Parity.Resolve(File, cases[i])!;
                string fn = Js.AsString(c.Get("fn"))!;
                var req = (JsObject)c.Get("req")!;
                var io = new ReplayIo((JsObject)c.Get("reads")!);
                string op = Js.AsString(req.Get("op"))!, path = Js.AsString(req.Get("path"))!;
                Verdict? verdict = null;
                Exception? thrown = null;
                try
                {
                    verdict = fn == "authorize.check"
                        ? await authorizer.CheckAsync(new AuthorizationRequest(op, path, ActorOf(req.Get("actor")), req.Get("dirty") as JsObject, req.Get("fresh") as JsObject, req.Get("doc"), io))
                        : await authorizer.FinalizeAsync(new FinalizeRequest(op, path, ActorOf(req.Get("actor")), (JsObject)req.Get("fresh")!, (JsObject)req.Get("merged")!, io));
                }
                catch (Exception e) { thrown = e; }
                bool refusedB2 = verdict is not null && verdict.Reason == "not-implemented";
                if (Js.Truthy(c.Get("b2")))
                {
                    b2++;
                    if (!refusedB2) failures.Add("#" + i + " " + fn + " " + op + " " + path + ": phase-B2 case not refused (" + (thrown?.Message ?? Parity.Pretty(verdict!.ToJs())) + ")");
                    continue;
                }
                if (refusedB2) { stricter++; continue; }
                try
                {
                    Parity.Check(c, () => thrown is not null ? throw thrown : verdict!.ToJs(), "#" + i + " " + fn + " " + op + " " + path);
                    compared++;
                }
                catch (XunitException e) { failures.Add(e.Message); }
            }
            output.WriteLine(File + ": " + cases.Count + " cases, " + compared + " identical, " + b2 + " phase-B2 refused, " + stricter + " refused by C# only (stricter)");
            if (failures.Count > 0) throw new XunitException(failures.Count + " mismatch(es):\n" + string.Join("\n\n", failures.Take(15)));
        }
    }
}
