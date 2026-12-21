// Runs one declarative storage scenario from server/tests/parity/storage.json against StorageService (+ FolderBootstrap) over any IScenarioStore, recording results, final files and what a scripted authorizer saw (authorizer "real" = PermissionAuthorizer, as the former JS AUTH.createAuthorizer(); op "initialize" = PermissionsSetup, as the former AUTH.initialize), in the same shape storage.json recorded for the former JS storage (frozen since 2026-12-21).
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Bootstrap;
using VersionTracker.Application.Storage;
using VersionTracker.Application.Time;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Tests.Shared.Storage
{
    /// <summary>The JS test clock: T2 + n seconds.</summary>
    public sealed class StepClock : IClock
    {
        private readonly DateTime start;
        private int tick;

        /// <summary>Starts at the given ISO instant.</summary>
        public StepClock(string startIso) { start = DateTime.Parse(startIso, null, System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal); }

        /// <inheritdoc />
        public string NowIso() => SystemClock.Format(start.AddSeconds(++tick));
    }

    /// <summary>A lock that never blocks (scenarios are sequential).</summary>
    public sealed class NoLocks : IPathLocks
    {
        private sealed class Nothing : IDisposable { public void Dispose() { } }

        /// <inheritdoc />
        public Task<IDisposable> AcquireAsync(string path) => Task.FromResult<IDisposable>(new Nothing());
    }

    /// <summary>The C# twin of scriptedAuthorizer in generate.js.</summary>
    public sealed class ScriptedAuthorizer : IAuthorizer
    {
        private readonly JsValue spec;

        /// <summary>What it was shown, as JS objects.</summary>
        public JsArray Seen { get; } = new JsArray();

        /// <summary>Creates it from {deny:[{hook, op?, path?}], verdict}.</summary>
        public ScriptedAuthorizer(JsValue spec) { this.spec = spec; }

        private bool Denied(string hook, string op, string path) =>
            Js.Get(spec, "deny") is JsArray deny && deny.Items.Any(d => Js.IsString(Js.Get(d, "hook"), hook)
                && (Js.Get(d, "op") is null || Js.IsString(Js.Get(d, "op"), op)) && (Js.Get(d, "path") is null || Js.IsString(Js.Get(d, "path"), path)));

        private Verdict SpecVerdict()
        {
            JsValue? v = Js.Get(spec, "verdict");
            List<DeniedItem>? denied = Js.Get(v, "denied") is JsArray d
                ? d.Items.Select(x => new DeniedItem(Js.AsString(Js.Get(x, "path"))!, ((JsArray)Js.Get(x, "objects")!).Items.Select(o => Js.AsString(o)!).ToList(), Js.AsString(Js.Get(x, "reason"))!)).ToList()
                : null;
            return new Verdict(Js.Truthy(Js.Get(v, "ok")), Js.AsString(Js.Get(v, "reason")), denied, Js.AsString(Js.Get(v, "error")));
        }

        private async Task Record(string hook, string op, string path, Actor? actor, JsObject? dirty, JsObject? fresh, JsObject? merged, JsValue? doc, IAuthorizerIo io)
        {
            JsValue? Or0(JsValue? v) => Js.Truthy(v) ? v : JsNull.Instance;
            JsValue? mergedRev = JsNull.Instance;
            if (merged is not null)
            {
                JsValue? meta = merged.Get("meta");
                JsValue? st = Js.Truthy(meta) ? Js.Get(meta, "status") : null;
                mergedRev = Js.Truthy(st) ? Js.Get(st, "rev") : JsNull.Instance;
            }
            var o = Js.Obj(
                ("hook", hook), ("op", op), ("path", path), ("actorId", actor is null ? JsNull.Instance : new JsString(actor.Id)),
                ("dirtyKeys", dirty is null ? JsNull.Instance : Js.StringArray(dirty.Keys)),
                ("freshId", fresh is null ? JsNull.Instance : Or0(fresh.Get("id"))),
                ("mergedRev", mergedRev),
                ("docId", doc is null || doc is JsNull ? JsNull.Instance : Or0(Js.Get(doc, "id"))),
                ("hasDoc", doc is not null),
                ("ioState", (await io.ReadJsonAsync(path)).State),
                ("ioListCount", (await io.ListAsync(path.Split('/')[0])).Count));
            Seen.Add(o);
        }

        /// <inheritdoc />
        public async Task<Verdict> CheckAsync(AuthorizationRequest r)
        {
            await Record("check", r.Op, r.Path, r.Actor, r.Dirty, r.Fresh, null, r.Doc, r.Io);
            return Denied("check", r.Op, r.Path) ? SpecVerdict() : Verdict.Allow;
        }

        /// <inheritdoc />
        public async Task<Verdict> FinalizeAsync(FinalizeRequest r)
        {
            await Record("finalize", r.Op, r.Path, r.Actor, null, r.Fresh, r.Merged, null, r.Io);
            return Denied("finalize", r.Op, r.Path) ? SpecVerdict() : Verdict.Allow;
        }
    }

    /// <summary>What a scenario produced.</summary>
    public sealed record ScenarioOutcome(JsArray Results, JsArray Files, JsArray Seen)
    {
        /// <summary>{results, files, seen} like generate.js's expect.</summary>
        public JsObject ToJs() => Js.Obj(("results", Results), ("files", Files), ("seen", Seen));
    }

    /// <summary>Executes storage scenarios.</summary>
    public static class ScenarioRunner
    {
        /// <summary>The JS fixture time T2.</summary>
        public const string T2 = "2026-11-30T09:20:00.000Z";

        /// <summary>Runs the scenario's ops in order and returns what happened.</summary>
        public static async Task<ScenarioOutcome> RunAsync(JsObject scenario, IScenarioStore store)
        {
            if (scenario.Get("files") is JsArray initial) foreach (JsValue f in initial.Items) store.Put(Js.AsString(((JsArray)f)[0])!, Js.AsString(((JsArray)f)[1])!);
            JsValue? spec = scenario.Get("authorizer");
            IAuthorizer authorizer = Js.IsString(spec, "real") ? new PermissionAuthorizer() : spec is not null ? new ScriptedAuthorizer(spec) : new AllowAllAuthorizer();
            var clock = new StepClock(T2);
            var storage = new StorageService(store, authorizer, new NoLocks(), clock);
            var setup = new PermissionsSetup(storage, clock);
            var bootstrap = new FolderBootstrap(store, storage);
            store.SetFaults(scenario.Get("faults"));

            var results = new JsArray();
            var caches = new List<Dictionary<string, LoadDirEntry>?>();
            foreach (JsValue opv in ((JsArray)scenario.Get("ops")!).Items)
            {
                var op = (JsObject)opv;
                string kind = Js.AsString(op.Get("op"))!;
                string path = Js.AsString(op.Get("path")) ?? "";
                Actor? actor = op.Get("actor") is JsObject a ? Parity.ActorOf(a) : null;
                Dictionary<string, LoadDirEntry>? cacheOut = null;
                JsValue result;
                try
                {
                    switch (kind)
                    {
                        case "readJson": result = (await storage.ReadJsonAsync(path)).ToJs(); break;
                        case "save":
                        {
                            var req = (JsObject)Js.DeepClone(op.Get("req"))!;
                            result = (await storage.SaveAsync(path, new SaveRequest(req.Get("base"), (JsObject)req.Get("dirty")!, Parity.ActorOf(req.Get("actor")), req.Get("resolutions") as JsObject, req.Get("requireNoteOnOverride")))).ToJs();
                            break;
                        }
                        case "createDocument": result = (await storage.CreateDocumentAsync(path, Js.DeepClone(op.Get("doc"))!, actor)).ToJs(); break;
                        case "writeVerified": result = (await storage.WriteVerifiedAsync(path, Js.DeepClone(op.Get("doc"))!, actor)).ToJs(); break;
                        case "remove": await storage.RemoveAsync(path, actor); result = new JsObject(); break;
                        case "migrate": result = (await storage.MigrateAsync(path)).ToJs(); break;
                        case "list": result = new JsArray((await storage.ListAsync(Js.AsString(op.Get("dir"))!)).Select(e => (JsValue)e.ToJs())); break;
                        case "exists": result = JsBoolean.Of(await storage.ExistsAsync(path)); break;
                        case "put": store.Put(path, Js.AsString(op.Get("text"))!); result = JsNull.Instance; break;
                        case "fsRemove": store.RemoveDirect(path); result = JsNull.Instance; break;
                        case "faults": store.SetFaults(op.Get("faults")); result = JsNull.Instance; break;
                        case "initialize": result = (await setup.InitializeAsync(actor!, Js.AsString(op.Get("now"))!)).ToJs(); break;
                        case "ensureConfig": result = (await bootstrap.EnsureConfigAsync(Js.AsString(op.Get("now"))!)).ToJs(); break;
                        case "loadDir":
                        {
                            Dictionary<string, LoadDirEntry>? prev = op.Get("cacheFrom") is JsNumber from ? caches[(int)from.Value] : null;
                            Dictionary<string, KnownFile>? known = prev?.ToDictionary(kv => kv.Key, kv => new KnownFile(kv.Value.LastModified, kv.Value.Size));
                            LoadDirResult r = await storage.LoadDirAsync(Js.AsString(op.Get("dir"))!, known);
                            cacheOut = r.Entries.ToDictionary(e => e.File);
                            foreach (string name in r.Unchanged) cacheOut[name] = prev![name];
                            result = r.ToJs();
                            break;
                        }
                        default: throw new InvalidOperationException("unknown op " + kind);
                    }
                }
                catch (Exception e)
                {
                    string name = e is DocumentNotFoundException ? "NotFoundError" : e is ForbiddenException ? "ForbiddenError" : Parity.JsName(e);
                    JsValue? verdict = e is ForbiddenException fe ? fe.Verdict.ToJs() : null;
                    result = Js.Obj(("throws", Js.Obj(("name", name), ("message", e.Message), ("verdict", verdict))));
                }
                caches.Add(cacheOut);
                results.Add(result);
            }
            var files = new JsArray(store.Files().Select(f => (JsValue)new JsArray(new JsValue[] { f.Path, f.Text })));
            return new ScenarioOutcome(results, files, (authorizer as ScriptedAuthorizer)?.Seen ?? new JsArray());
        }
    }
}
