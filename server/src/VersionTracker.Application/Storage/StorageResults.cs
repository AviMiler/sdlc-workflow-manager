// Requests and results of StorageService, each with the exact JS-shaped object the former js/core/storage.js returns (the API sends these unchanged).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Application.Authorization;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Merge;

namespace VersionTracker.Application.Storage
{
    /// <summary>save(path, {base, dirty, actor, resolutions?, requireNoteOnOverride?}). RequireNoteOnOverride: C# null = not given (then the document's rules decide).</summary>
    public sealed record SaveRequest(JsValue? Base, JsObject Dirty, Actor Actor, JsObject? Resolutions = null, JsValue? RequireNoteOnOverride = null, bool ViaMcp = false);

    /// <summary>The result of save (checkSave: 'ok' instead of 'saved', never 'failed' after a write): status 'saved' | 'conflicts' | 'edit' | 'needs-note' | 'forbidden' | 'missing' | 'corrupt' | 'readonly' | 'failed'.</summary>
    public sealed class SaveResult
    {
        /// <summary>The status.</summary>
        public string Status { get; init; } = "";
        /// <summary>forbidden: verdict reason.</summary>
        public string? Reason { get; init; }
        /// <summary>forbidden: denied paths.</summary>
        public JsArray? Denied { get; init; }
        /// <summary>edit / needs-note: the paths.</summary>
        public IReadOnlyList<string>? Paths { get; init; }
        /// <summary>conflicts / edit: the conflicts.</summary>
        public IReadOnlyList<Conflict>? Conflicts { get; init; }
        /// <summary>saved: the document now on disk (the base when nothing was dirty).</summary>
        public JsValue? Doc { get; init; }
        /// <summary>saved: applied changes.</summary>
        public IReadOnlyList<Applied>? Applied { get; init; }
        /// <summary>saved: paths resolved with "theirs".</summary>
        public IReadOnlyList<string>? Dropped { get; init; }
        /// <summary>conflicts / edit / needs-note: the freshly read document.</summary>
        public JsObject? Fresh { get; init; }
        /// <summary>Error text.</summary>
        public string? Error { get; init; }
        /// <summary>saved / failed: attempts used.</summary>
        public int? Attempts { get; init; }

        /// <summary>The JS object (key order of every shape storage.js builds).</summary>
        public JsObject ToJs() => Js.Obj(
            ("status", Status), ("reason", S(Reason)), ("denied", Denied), ("paths", Paths is null ? null : Js.StringArray(Paths)),
            ("conflicts", Conflicts is null ? null : MergeOutcome.ConflictsJs(Conflicts)), ("doc", Doc), ("applied", Applied is null ? null : MergeOutcome.AppliedJs(Applied)),
            ("dropped", Dropped is null ? null : Js.StringArray(Dropped)), ("fresh", Fresh), ("error", S(Error)), ("attempts", Attempts is null ? null : new JsNumber(Attempts.Value)));

        /// <summary>A forbidden result from a verdict.</summary>
        public static SaveResult Forbidden(Verdict v) => new SaveResult { Status = "forbidden", Reason = v.Reason, Denied = v.DeniedJs(), Error = v.Error };

        internal static JsValue? S(string? s) => s is null ? null : new JsString(s);
    }

    /// <summary>The result of createDocument (checkCreate: 'ok' instead of 'created'): status 'created' | 'exists' | 'failed' | 'forbidden'.</summary>
    public sealed record CreateResult(string Status, string? Reason = null, JsArray? Denied = null, string? Error = null)
    {
        /// <summary>{status, reason?, denied?, error?}.</summary>
        public JsObject ToJs() => Js.Obj(("status", Status), ("reason", SaveResult.S(Reason)), ("denied", Denied), ("error", SaveResult.S(Error)));
    }

    /// <summary>The result of writeVerified (and the internal write + read-back): {ok, status?:'forbidden', state?, reason?, denied?, error?}.</summary>
    public sealed record WriteResult(bool Ok, string? Status = null, string? State = null, string? Reason = null, JsArray? Denied = null, string? Error = null)
    {
        /// <summary>{ok, status, state, reason, denied, error} (undefined parts omitted).</summary>
        public JsObject ToJs() => Js.Obj(("ok", Ok), ("status", SaveResult.S(Status)), ("state", SaveResult.S(State)), ("reason", SaveResult.S(Reason)), ("denied", Denied), ("error", SaveResult.S(Error)));
    }

    /// <summary>The result of delete (checkDelete: 'ok' instead of 'deleted'): status 'deleted' | 'conflict' (changed since read) | 'missing' | 'failed' | 'forbidden'.</summary>
    public sealed record DeleteResult(string Status, string? Reason = null, JsArray? Denied = null, string? Error = null)
    {
        /// <summary>{status, reason?, denied?, error?}.</summary>
        public JsObject ToJs() => Js.Obj(("status", Status), ("reason", SaveResult.S(Reason)), ("denied", Denied), ("error", SaveResult.S(Error)));
    }

    /// <summary>The result of migrate: status 'migrated' | 'current' | 'missing' | 'corrupt' | 'failed'.</summary>
    public sealed record MigrateResult(string Status, string? Error = null)
    {
        /// <summary>{status, error?}.</summary>
        public JsObject ToJs() => Js.Obj(("status", Status), ("error", SaveResult.S(Error)));
    }

    /// <summary>What a client already holds for one file of a folder: {file: [lastModified, size]}.</summary>
    public sealed record KnownFile(double LastModified, double Size);

    /// <summary>One read file of a folder: {file, path, state, doc?, error?, lastModified, size}.</summary>
    public sealed record LoadDirEntry(string File, string Path, string State, JsObject? Doc, string? Error, long LastModified, long Size)
    {
        /// <summary>The JS entry object.</summary>
        public JsObject ToJs() => Js.Obj(("file", File), ("path", Path), ("state", State), ("doc", Doc), ("error", SaveResult.S(Error)), ("lastModified", LastModified), ("size", Size));
    }

    /// <summary>loadDir for a client with a cache: only the new or changed files are read and returned; unchanged = known files still there and unchanged. A known file in neither list is gone.</summary>
    public sealed record LoadDirResult(IReadOnlyList<LoadDirEntry> Entries, IReadOnlyList<string> Unchanged)
    {
        /// <summary>{entries, unchanged}.</summary>
        public JsObject ToJs() => Js.Obj(("entries", new JsArray(Entries.Select(e => (JsValue)e.ToJs()))), ("unchanged", Js.StringArray(Unchanged)));
    }
}
