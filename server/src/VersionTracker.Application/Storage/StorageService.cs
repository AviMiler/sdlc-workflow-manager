// Storage over IDocumentStore (port of the former js/core/storage.js): classified reads, the save algorithm (fresh read, merge, write, read-back verify, up to 3 attempts), createDocument, writeVerified, remove, delete (permanent, against the document stamp), migrate, loadDir, the dry runs checkSave/checkCreate/checkWrite/checkDelete (server only, for the MCP), with the authorizer hooks where storage.js calls them and a per-path lock around every write operation.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Time;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Merge;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Application.Storage
{
    /// <summary>The storage API the server exposes; same behaviour and result shapes as createStorage in the former js/core/storage.js.</summary>
    public sealed class StorageService : IAuthorizerIo
    {
        private readonly IDocumentStore store;
        private readonly IAuthorizer authorizer;
        private readonly IPathLocks locks;
        private readonly IClock clock;
        private readonly int maxAttempts;
        private readonly int concurrency;

        /// <summary>Creates the service. maxAttempts and concurrency default to the JS values (3 and 8).</summary>
        public StorageService(IDocumentStore store, IAuthorizer authorizer, IPathLocks locks, IClock clock, int maxAttempts = 3, int concurrency = 8)
        {
            this.store = store;
            this.authorizer = authorizer;
            this.locks = locks;
            this.clock = clock;
            this.maxAttempts = maxAttempts;
            this.concurrency = concurrency;
        }

        /// <summary>Reads and classifies a JSON file. Never throws for IO problems (missing / unreadable); a path outside the data contract still throws.</summary>
        public async Task<ReadOutcome> ReadJsonAsync(string path)
        {
            string text;
            try
            {
                text = (await store.ReadAsync(path).ConfigureAwait(false)).Text;
            }
            catch (DocumentNotFoundException)
            {
                return ReadOutcome.Missing();
            }
            catch (Exception e) when (e is not InvalidDocumentPathException)
            {
                return ReadOutcome.Unreadable(e.Message);
            }
            return SchemaRules.Classify(text, SchemaRules.MaxVersionFor(path));
        }

        /// <summary>Raw folder listing (rejects with DocumentNotFoundException for a missing folder).</summary>
        public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => store.ListAsync(dir);

        /// <summary>True for an existing document or folder.</summary>
        public Task<bool> ExistsAsync(string path) => store.ExistsAsync(path);

        private Task<Verdict> AuthorizeAsync(string op, string path, JsValue? doc, Actor? actor, bool viaMcp) =>
            authorizer.CheckAsync(new AuthorizationRequest(op, path, actor, null, null, doc, this, viaMcp));

        /// <summary>Writes (or creates) and re-reads without asking the authorizer.</summary>
        private async Task<WriteResult> WriteRawAsync(string path, JsValue doc, bool createOnly)
        {
            string text = JsonWriter.ToFileText(doc);
            try
            {
                if (createOnly) await store.CreateIfAbsentAsync(path, text).ConfigureAwait(false);
                else await store.WriteAsync(path, text).ConfigureAwait(false);
            }
            catch (Exception e) when (e is not InvalidDocumentPathException)
            {
                return new WriteResult(false, Error: e.Message);
            }
            ReadOutcome back = await ReadJsonAsync(path).ConfigureAwait(false);
            if (back.IsOk && ElementModel.ContentEquals(back.Doc, doc)) return new WriteResult(true);
            return new WriteResult(false, State: back.State, Error: "Verification failed: content on disk differs from what was written");
        }

        /// <summary>Writes a JSON document and re-reads it to confirm the content landed. Authorized (op 'write').</summary>
        public async Task<WriteResult> WriteVerifiedAsync(string path, JsValue doc, Actor? actor, bool viaMcp = false)
        {
            using IDisposable held = await locks.AcquireAsync(path).ConfigureAwait(false);
            Verdict v = await AuthorizeAsync("write", path, doc, actor, viaMcp).ConfigureAwait(false);
            if (!v.Ok) return new WriteResult(false, "forbidden", null, v.Reason, v.DeniedJs(), v.Error);
            return await WriteRawAsync(path, doc, false).ConfigureAwait(false);
        }

        /// <summary>Creates a new file only if nothing exists at path (a corrupt file counts as existing). Authorized (op 'create') after the exists check.</summary>
        public async Task<CreateResult> CreateDocumentAsync(string path, JsValue doc, Actor? actor, bool viaMcp = false)
        {
            using IDisposable held = await locks.AcquireAsync(path).ConfigureAwait(false);
            if (await store.ExistsAsync(path).ConfigureAwait(false)) return new CreateResult("exists");
            Verdict v = await AuthorizeAsync("create", path, doc, actor, viaMcp).ConfigureAwait(false);
            if (!v.Ok) return new CreateResult("forbidden", v.Reason, v.DeniedJs(), v.Error);
            WriteResult w = await WriteRawAsync(path, doc, true).ConfigureAwait(false);
            if (w.Ok) return new CreateResult("created");
            if (w.State == "ok") return new CreateResult("exists");
            return new CreateResult("failed", Error: w.Error);
        }

        /// <summary>The save algorithm: fresh read, element-level merge, write, read-back verify; up to maxAttempts. Nothing is written on conflicts, missing notes or an 'edit' resolution. The request is never mutated.</summary>
        public async Task<SaveResult> SaveAsync(string path, SaveRequest req)
        {
            if (req.Dirty.Count == 0) return new SaveResult { Status = "saved", Doc = req.Base, Applied = Array.Empty<Applied>(), Dropped = Array.Empty<string>(), Attempts = 0 };
            using IDisposable held = await locks.AcquireAsync(path).ConfigureAwait(false);
            string lastError = "Unknown error";

            for (int attempt = 1; attempt <= maxAttempts; attempt++)
            {
                ReadOutcome r = await ReadJsonAsync(path).ConfigureAwait(false);
                if (r.State == "missing") return new SaveResult { Status = "missing", Error = "File no longer exists: " + path };
                if (r.State == "corrupt") return new SaveResult { Status = "corrupt", Error = r.Error };
                if (r.State == "newer") return new SaveResult { Status = "readonly", Error = "File uses a newer schemaVersion; opened read-only" };
                if (r.State == "unreadable") { lastError = r.Error ?? lastError; continue; }

                JsObject fresh = r.Doc!;
                Verdict verdict = await authorizer.CheckAsync(new AuthorizationRequest("save", path, req.Actor, req.Dirty, fresh, null, this, req.ViaMcp)).ConfigureAwait(false);
                if (!verdict.Ok) return SaveResult.Forbidden(verdict);
                bool requireNote = req.RequireNoteOnOverride is not null
                    ? Js.Truthy(req.RequireNoteOnOverride)
                    : Js.Truthy(fresh.Get("meta")) && Js.Truthy(fresh.Get("rules")) && !Js.StrictEquals(Js.Get(fresh.Get("rules"), "requireNoteOnOverride"), JsBoolean.False);
                MergeOutcome m = MergeRules.MergeDirty(fresh, req.Dirty, new MergeContext(req.Actor, clock.NowIso(), requireNote, req.Resolutions));

                if (m.EditPaths.Count > 0) return new SaveResult { Status = "edit", Paths = m.EditPaths, Conflicts = m.Conflicts, Fresh = fresh };
                if (m.Conflicts.Count > 0) return new SaveResult { Status = "conflicts", Conflicts = m.Conflicts, Fresh = fresh };
                if (m.NeedsNote.Count > 0) return new SaveResult { Status = "needs-note", Paths = m.NeedsNote, Fresh = fresh };

                if (!m.Applied.Any(a => !a.Already)) return new SaveResult { Status = "saved", Doc = fresh, Applied = m.Applied, Dropped = m.Dropped, Attempts = attempt };

                Verdict final = await authorizer.FinalizeAsync(new FinalizeRequest("save", path, req.Actor, fresh, m.Merged, this)).ConfigureAwait(false);
                if (!final.Ok) return SaveResult.Forbidden(final);

                try
                {
                    await store.WriteAsync(path, JsonWriter.ToFileText(m.Merged)).ConfigureAwait(false);
                }
                catch (Exception e) when (e is not InvalidDocumentPathException)
                {
                    lastError = "Write failed: " + e.Message;
                    continue;
                }
                ReadOutcome back = await ReadJsonAsync(path).ConfigureAwait(false);
                if (!back.IsOk) { lastError = "Verification failed: file is " + back.State + " after write"; continue; }
                VerifyOutcome v = MergeRules.VerifyApplied(back.Doc!, m.Applied, req.Actor.Id);
                if (v.Ok) return new SaveResult { Status = "saved", Doc = back.Doc, Applied = m.Applied, Dropped = m.Dropped, Attempts = attempt };
                lastError = "Verification failed: another write replaced " + string.Join(", ", v.Missing);
            }
            return new SaveResult { Status = "failed", Error = lastError, Attempts = maxAttempts };
        }

        /// <summary>
        /// A dry run of save (docs/MCP_PLAN.md §8): the same fresh read, authorizer check, merge and finalize, stopping before the write.
        /// Returns the save statuses for every outcome that does not write; where save would write (or find nothing to change) the status is 'ok'
        /// with Doc = the document that would be written and Applied. Nothing is written and no lock is taken.
        /// </summary>
        public async Task<SaveResult> CheckSaveAsync(string path, SaveRequest req)
        {
            ReadOutcome r = await ReadJsonAsync(path).ConfigureAwait(false);
            if (r.State == "missing") return new SaveResult { Status = "missing", Error = "File no longer exists: " + path };
            if (r.State == "corrupt") return new SaveResult { Status = "corrupt", Error = r.Error };
            if (r.State == "newer") return new SaveResult { Status = "readonly", Error = "File uses a newer schemaVersion; opened read-only" };
            if (r.State == "unreadable") return new SaveResult { Status = "failed", Error = r.Error };
            JsObject fresh = r.Doc!;
            if (req.Dirty.Count == 0) return new SaveResult { Status = "ok", Doc = fresh, Applied = Array.Empty<Applied>(), Dropped = Array.Empty<string>() };
            Verdict verdict = await authorizer.CheckAsync(new AuthorizationRequest("save", path, req.Actor, req.Dirty, fresh, null, this, req.ViaMcp)).ConfigureAwait(false);
            if (!verdict.Ok) return SaveResult.Forbidden(verdict);
            bool requireNote = req.RequireNoteOnOverride is not null
                ? Js.Truthy(req.RequireNoteOnOverride)
                : Js.Truthy(fresh.Get("meta")) && Js.Truthy(fresh.Get("rules")) && !Js.StrictEquals(Js.Get(fresh.Get("rules"), "requireNoteOnOverride"), JsBoolean.False);
            MergeOutcome m = MergeRules.MergeDirty(fresh, req.Dirty, new MergeContext(req.Actor, clock.NowIso(), requireNote, req.Resolutions));
            if (m.EditPaths.Count > 0) return new SaveResult { Status = "edit", Paths = m.EditPaths, Conflicts = m.Conflicts, Fresh = fresh };
            if (m.Conflicts.Count > 0) return new SaveResult { Status = "conflicts", Conflicts = m.Conflicts, Fresh = fresh };
            if (m.NeedsNote.Count > 0) return new SaveResult { Status = "needs-note", Paths = m.NeedsNote, Fresh = fresh };
            if (!m.Applied.Any(a => !a.Already)) return new SaveResult { Status = "ok", Doc = fresh, Applied = m.Applied, Dropped = m.Dropped };
            Verdict final = await authorizer.FinalizeAsync(new FinalizeRequest("save", path, req.Actor, fresh, m.Merged, this)).ConfigureAwait(false);
            if (!final.Ok) return SaveResult.Forbidden(final);
            return new SaveResult { Status = "ok", Doc = m.Merged, Applied = m.Applied, Dropped = m.Dropped };
        }

        /// <summary>A dry run of createDocument: 'exists' when something is at path, 'forbidden' when the authorizer refuses, else 'ok'. Nothing is written.</summary>
        public async Task<CreateResult> CheckCreateAsync(string path, JsValue doc, Actor? actor, bool viaMcp = false)
        {
            if (await store.ExistsAsync(path).ConfigureAwait(false)) return new CreateResult("exists");
            Verdict v = await AuthorizeAsync("create", path, doc, actor, viaMcp).ConfigureAwait(false);
            return v.Ok ? new CreateResult("ok") : new CreateResult("forbidden", v.Reason, v.DeniedJs(), v.Error);
        }

        /// <summary>A dry run of writeVerified (op 'write', as for a restore): 'forbidden' (with the verdict) when the authorizer refuses, else ok. Nothing is written and no lock is taken.</summary>
        public async Task<WriteResult> CheckWriteAsync(string path, JsValue doc, Actor? actor, bool viaMcp = false)
        {
            Verdict v = await AuthorizeAsync("write", path, doc, actor, viaMcp).ConfigureAwait(false);
            return v.Ok ? new WriteResult(true) : new WriteResult(false, "forbidden", null, v.Reason, v.DeniedJs(), v.Error);
        }

        /// <summary>Lists and reads every *.json in a folder. Files whose lastModified+size match `known` are not re-read and come back by name in Unchanged. A missing folder gives an empty result.</summary>
        public async Task<LoadDirResult> LoadDirAsync(string dir, IReadOnlyDictionary<string, KnownFile>? known)
        {
            IReadOnlyList<DirectoryEntry> list;
            try
            {
                list = await store.ListAsync(dir).ConfigureAwait(false);
            }
            catch (DocumentNotFoundException)
            {
                return new LoadDirResult(Array.Empty<LoadDirEntry>(), Array.Empty<string>());
            }
            List<DirectoryEntry> files = list.Where(f => f.Kind == "file" && f.Name.EndsWith(".json", StringComparison.OrdinalIgnoreCase)).ToList();
            var entries = new LoadDirEntry?[files.Count];
            var unchanged = new string?[files.Count];
            using (var gate = new SemaphoreSlim(Math.Max(1, concurrency)))
            {
                await Task.WhenAll(files.Select(async (f, i) =>
                {
                    await gate.WaitAsync().ConfigureAwait(false);
                    try
                    {
                        if (known is not null && known.TryGetValue(f.Name, out KnownFile? hit) && hit.LastModified == f.LastModified && hit.Size == f.Size)
                        {
                            unchanged[i] = f.Name;
                            return;
                        }
                        string path = dir + "/" + f.Name;
                        ReadOutcome r = await ReadJsonAsync(path).ConfigureAwait(false);
                        if (r.State == "missing") return;
                        entries[i] = new LoadDirEntry(f.Name, path, r.State, r.Doc, r.Error, f.LastModified, f.Size);
                    }
                    finally
                    {
                        gate.Release();
                    }
                })).ConfigureAwait(false);
            }
            return new LoadDirResult(
                entries.Where(e => e is not null).Select(e => e!).OrderBy(e => e.File, StringComparer.Ordinal).ToList(),
                unchanged.Where(n => n is not null).Select(n => n!).OrderBy(n => n, StringComparer.Ordinal).ToList());
        }

        /// <summary>Removes a file. Authorized (op 'remove', shown the document about to go). Throws ForbiddenException when refused, DocumentNotFoundException when absent.</summary>
        public async Task RemoveAsync(string path, Actor? actor, bool viaMcp = false)
        {
            using IDisposable held = await locks.AcquireAsync(path).ConfigureAwait(false);
            ReadOutcome r = await ReadJsonAsync(path).ConfigureAwait(false);
            if (r.State != "missing")
            {
                Verdict v = await AuthorizeAsync("remove", path, r.Doc, actor, viaMcp).ConfigureAwait(false);
                if (!v.Ok) throw new ForbiddenException(string.IsNullOrEmpty(v.Error) ? "Not allowed to remove " + path : v.Error!, v);
            }
            await store.RemoveAsync(path).ConfigureAwait(false);
        }

        /// <summary>
        /// Permanently deletes a document the caller has seen: refused as 'conflict' when anything in it changed since (Deletion.DocStamp differs from `stamp`), then authorized (op 'delete', which also refuses
        /// a document still in use). dryRun = the same checks without removing ('ok').
        /// </summary>
        public async Task<DeleteResult> DeleteAsync(string path, string stamp, Actor? actor, bool viaMcp = false, bool dryRun = false)
        {
            using IDisposable held = await locks.AcquireAsync(path).ConfigureAwait(false);
            ReadOutcome r = await ReadJsonAsync(path).ConfigureAwait(false);
            if (r.State == "missing") return new DeleteResult("missing");
            if (!r.IsOk) return new DeleteResult("failed", Error: r.Error ?? r.State);
            if (!string.Equals(Deletion.DocStamp(r.Doc!), stamp, StringComparison.Ordinal))
                return new DeleteResult("conflict", Error: "The document changed since it was read");
            Verdict v = await AuthorizeAsync("delete", path, r.Doc, actor, viaMcp).ConfigureAwait(false);
            if (!v.Ok) return new DeleteResult("forbidden", Reason: v.Reason, Denied: v.DeniedJs(), Error: v.Error);
            if (dryRun) return new DeleteResult("ok");
            await store.RemoveAsync(path).ConfigureAwait(false);
            return new DeleteResult("deleted");
        }

        /// <summary>Upgrades a settings/users file to its newest schemaVersion with the fixed upgrade in SchemaRules. Not authorized: it changes no content.</summary>
        public async Task<MigrateResult> MigrateAsync(string path)
        {
            using IDisposable held = await locks.AcquireAsync(path).ConfigureAwait(false);
            ReadOutcome r = await ReadJsonAsync(path).ConfigureAwait(false);
            if (r.State == "missing") return new MigrateResult("missing");
            if (r.State == "corrupt") return new MigrateResult("corrupt", r.Error);
            if (r.State != "ok") return new MigrateResult("failed", string.IsNullOrEmpty(r.Error) ? r.State : r.Error);
            JsObject? up = SchemaRules.Upgrade(path, r.Doc);
            if (up is null) return new MigrateResult("current");
            WriteResult w = await WriteRawAsync(path, up, false).ConfigureAwait(false);
            return w.Ok ? new MigrateResult("migrated") : new MigrateResult("failed", w.Error);
        }
    }
}
