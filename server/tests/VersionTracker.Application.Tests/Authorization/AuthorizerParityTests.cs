// Parity: PermissionAuthorizer check/finalize give the JS verdicts (ok, reason, denied with paths/objects/reasons/cause, error text) for every authorizer call the JS permission tests made (perm-authorizer.json), the phase-B2 ones included, replaying the files the JS hook read and the folders it listed.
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
    /// <summary>Answers reads and listings from what the JS hook read and listed (any other file is missing, any other folder not found).</summary>
    internal sealed class ReplayIo : IAuthorizerIo
    {
        private readonly JsObject reads;
        private readonly JsObject lists;

        public ReplayIo(JsObject reads, JsObject? lists)
        {
            this.reads = reads;
            this.lists = lists ?? new JsObject();
        }

        public Task<ReadOutcome> ReadJsonAsync(string path)
        {
            JsValue? r = reads.Get(path);
            if (r is null) return Task.FromResult(new ReadOutcome("missing"));
            return Task.FromResult(new ReadOutcome(Js.AsString(Js.Get(r, "state"))!, Js.Get(r, "doc") as JsObject, Js.AsString(Js.Get(r, "error"))));
        }

        public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir)
        {
            JsValue? l = lists.Get(dir);
            if (l is null) throw new DocumentNotFoundException(dir);
            JsValue? thrown = Js.Get(l, "throws");
            if (thrown is not null) throw Js.IsString(Js.Get(thrown, "name"), "NotFoundError") ? new DocumentNotFoundException(dir) : new InvalidOperationException(Js.AsString(Js.Get(thrown, "message")));
            IReadOnlyList<DirectoryEntry> entries = JsProps.Items(Js.Get(l, "value")).Select(e => new DirectoryEntry(Js.AsString(Js.Get(e, "name"))!, Js.AsString(Js.Get(e, "kind"))!,
                (long)Js.ToNumber(Js.Get(e, "lastModified")), (long)Js.ToNumber(Js.Get(e, "size")))).ToList();
            return Task.FromResult(entries);
        }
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
            int compared = 0, b2 = 0;
            for (int i = 0; i < cases.Count; i++)
            {
                var c = (JsObject)Parity.Resolve(File, cases[i])!;
                string fn = Js.AsString(c.Get("fn"))!;
                var req = (JsObject)c.Get("req")!;
                var io = new ReplayIo((JsObject)c.Get("reads")!, c.Get("lists") as JsObject);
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
                try
                {
                    Parity.Check(c, () => thrown is not null ? throw thrown : verdict!.ToJs(), "#" + i + " " + fn + " " + op + " " + path);
                    compared++;
                    if (Js.Truthy(c.Get("b2"))) b2++;
                }
                catch (XunitException e) { failures.Add(e.Message); }
            }
            output.WriteLine(File + ": " + cases.Count + " cases, " + compared + " identical (" + b2 + " of them phase-B2 logic)");
            if (failures.Count > 0) throw new XunitException(failures.Count + " mismatch(es):\n" + string.Join("\n\n", failures.Take(15)));
        }
    }
}
