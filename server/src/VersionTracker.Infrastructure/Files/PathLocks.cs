// In-process per-path lock (IPathLocks): one holder per document path at a time, case-insensitive like the Windows file system; idle entries are dropped.
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;

namespace VersionTracker.Infrastructure.Files
{
    /// <summary>Serializes operations on the same path within this server process.</summary>
    public sealed class PathLocks : IPathLocks
    {
        private readonly Dictionary<string, Entry> entries = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);

        private sealed class Entry
        {
            public readonly SemaphoreSlim Gate = new SemaphoreSlim(1, 1);
            public int Users;
        }

        /// <summary>Paths currently held or waited for (for tests).</summary>
        public int ActiveCount { get { lock (entries) return entries.Count; } }

        /// <inheritdoc />
        public async Task<IDisposable> AcquireAsync(string path)
        {
            Entry e;
            lock (entries)
            {
                if (!entries.TryGetValue(path, out Entry? found)) { found = new Entry(); entries[path] = found; }
                e = found;
                e.Users++;
            }
            try
            {
                await e.Gate.WaitAsync().ConfigureAwait(false);
            }
            catch
            {
                Leave(path, e);
                throw;
            }
            return new Releaser(this, path, e);
        }

        private void Leave(string path, Entry e)
        {
            lock (entries)
            {
                e.Users--;
                if (e.Users == 0) entries.Remove(path);
            }
        }

        private sealed class Releaser : IDisposable
        {
            private readonly PathLocks owner;
            private readonly string path;
            private Entry? entry;

            public Releaser(PathLocks owner, string path, Entry entry)
            {
                this.owner = owner;
                this.path = path;
                this.entry = entry;
            }

            public void Dispose()
            {
                Entry? e = Interlocked.Exchange(ref entry, null);
                if (e is null) return;
                e.Gate.Release();
                owner.Leave(path, e);
            }
        }
    }
}
