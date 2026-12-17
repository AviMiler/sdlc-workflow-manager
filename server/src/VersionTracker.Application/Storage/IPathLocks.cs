// Per-path write queue contract: writes to the same document run one after the other (docs/SERVER_PLAN.md §4).
using System;
using System.Threading.Tasks;

namespace VersionTracker.Application.Storage
{
    /// <summary>Serializes operations on one path. Dispose the returned handle to release.</summary>
    public interface IPathLocks
    {
        /// <summary>Waits until no other holder has the path, then holds it.</summary>
        Task<IDisposable> AcquireAsync(string path);
    }
}
