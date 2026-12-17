// The authorizer contract (port of the Authorizer typedef in js/core/storage.js): check runs after the fresh read and before the merge (save) or before any whole-file write; finalize runs on the merged document before it is written.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Application.Authorization
{
    /// <summary>Raw, unauthorized access the authorizer uses to read and list on its own.</summary>
    public interface IAuthorizerIo
    {
        /// <summary>Classified read (same as StorageService.ReadJsonAsync).</summary>
        Task<ReadOutcome> ReadJsonAsync(string path);

        /// <summary>Raw folder listing.</summary>
        Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir);
    }

    /// <summary>What check is shown. Op: 'save' | 'create' | 'write' | 'remove'. Save carries Dirty + Fresh; create/write/remove carry Doc.</summary>
    public sealed record AuthorizationRequest(string Op, string Path, Actor? Actor, JsObject? Dirty, JsObject? Fresh, JsValue? Doc, IAuthorizerIo Io);

    /// <summary>What finalize is shown (op 'save'): the fresh and the merged document.</summary>
    public sealed record FinalizeRequest(string Op, string Path, Actor? Actor, JsObject Fresh, JsObject Merged, IAuthorizerIo Io);

    /// <summary>The single permission enforcement point. Phase A installs <see cref="AllowAllAuthorizer"/>; phase B plugs the real one in here, StorageService unchanged.</summary>
    public interface IAuthorizer
    {
        /// <summary>Runs after the fresh read and before the merge (save), or before a create/write/remove.</summary>
        Task<Verdict> CheckAsync(AuthorizationRequest request);

        /// <summary>Runs on the merged document before it is written (save only).</summary>
        Task<Verdict> FinalizeAsync(FinalizeRequest request);
    }
}
