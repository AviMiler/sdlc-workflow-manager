// Test double of IDocumentStore that behaves exactly like the former tests/helpers/fakeFs.js (removed 2026-12-21; storage.json, recorded over it, is frozen reference data) (insertion-ordered files, lastModified clock from 1000, size = text length, list never throws, exists only for files) with the same fault hooks (afterWrite, failWrite, readError).
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Json;

namespace VersionTracker.Tests.Shared.Storage
{
    /// <summary>A store a scenario can also poke at directly.</summary>
    public interface IScenarioStore : IDocumentStore
    {
        /// <summary>fs.put: writes bypassing hooks and counters.</summary>
        void Put(string path, string text);

        /// <summary>fs.remove (direct).</summary>
        void RemoveDirect(string path);

        /// <summary>Installs fault hooks ({afterWrite:{text,times}, failWrite, readError:{message,times}}); null clears them.</summary>
        void SetFaults(JsValue? faults);

        /// <summary>[path, text] of every file, in JS Map order.</summary>
        IReadOnlyList<(string Path, string Text)> Files();
    }

    /// <summary>The C# twin of the former fakeFs.js.</summary>
    public sealed class ParityDocumentStore : IScenarioStore
    {
        private readonly List<string> order = new List<string>();
        private readonly Dictionary<string, (string Text, long LastModified)> files = new Dictionary<string, (string, long)>();
        private readonly object gate = new object();
        private long clock = 1000;
        private string? afterWriteText;
        private int afterWriteLeft;
        private bool failWrite;
        private string? readErrorMessage;
        private int readErrorLeft;

        /// <summary>Writes through WriteAsync (counted like fs.writeCount).</summary>
        public int WriteCount { get; private set; }

        /// <inheritdoc />
        public void Put(string path, string text)
        {
            lock (gate)
            {
                if (!files.ContainsKey(path)) order.Add(path);
                files[path] = (text, ++clock);
            }
        }

        /// <inheritdoc />
        public void RemoveDirect(string path)
        {
            lock (gate)
            {
                if (!files.Remove(path)) throw new DocumentNotFoundException(path);
                order.Remove(path);
            }
        }

        /// <inheritdoc />
        public void SetFaults(JsValue? faults)
        {
            lock (gate)
            {
                JsValue? aw = faults is null ? null : Js.Get(faults, "afterWrite");
                afterWriteText = aw is null ? null : Js.AsString(Js.Get(aw, "text"));
                afterWriteLeft = aw is null ? 0 : (int)((JsNumber)Js.Get(aw, "times")!).Value;
                failWrite = faults is not null && Js.Truthy(Js.Get(faults, "failWrite"));
                JsValue? re = faults is null ? null : Js.Get(faults, "readError");
                readErrorMessage = re is null ? null : Js.AsString(Js.Get(re, "message"));
                readErrorLeft = re is null ? 0 : (int)((JsNumber)Js.Get(re, "times")!).Value;
            }
        }

        /// <inheritdoc />
        public IReadOnlyList<(string Path, string Text)> Files()
        {
            lock (gate) return order.Select(p => (p, files[p].Text)).ToList();
        }

        /// <inheritdoc />
        public Task<StoredText> ReadAsync(string path)
        {
            lock (gate)
            {
                if (readErrorLeft > 0) { readErrorLeft--; throw new IOException(readErrorMessage); }
                if (!files.TryGetValue(path, out var f)) throw new DocumentNotFoundException(path);
                return Task.FromResult(new StoredText(f.Text, f.LastModified));
            }
        }

        /// <inheritdoc />
        public Task WriteAsync(string path, string text)
        {
            lock (gate)
            {
                if (failWrite) throw new IOException("simulated write failure");
                if (!files.ContainsKey(path)) order.Add(path);
                files[path] = (text, ++clock);
                WriteCount++;
                if (afterWriteLeft > 0) { afterWriteLeft--; Put(path, afterWriteText!); }
            }
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public async Task<bool> CreateIfAbsentAsync(string path, string text)
        {
            lock (gate) { if (files.ContainsKey(path)) return false; }
            await WriteAsync(path, text);
            return true;
        }

        /// <inheritdoc />
        public Task RemoveAsync(string path)
        {
            RemoveDirect(path);
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir)
        {
            lock (gate)
            {
                string prefix = dir.Length > 0 ? dir.TrimEnd('/') + "/" : "";
                var outNames = new List<string>();
                var outMap = new Dictionary<string, DirectoryEntry>();
                foreach (string p in order)
                {
                    if (!p.StartsWith(prefix, System.StringComparison.Ordinal)) continue;
                    string rest = p.Substring(prefix.Length);
                    int slash = rest.IndexOf('/');
                    string name = slash == -1 ? rest : rest.Substring(0, slash);
                    DirectoryEntry e = slash == -1 ? new DirectoryEntry(rest, "file", files[p].LastModified, files[p].Text.Length) : new DirectoryEntry(name, "directory", 0, 0);
                    if (!outMap.ContainsKey(name)) outNames.Add(name);
                    outMap[name] = e;
                }
                return Task.FromResult<IReadOnlyList<DirectoryEntry>>(outNames.Select(n => outMap[n]).ToList());
            }
        }

        /// <inheritdoc />
        public Task<bool> ExistsAsync(string path)
        {
            lock (gate) return Task.FromResult(files.ContainsKey(path));
        }

        /// <inheritdoc />
        public Task EnsureFolderAsync(string dir) => Task.CompletedTask;
    }
}
