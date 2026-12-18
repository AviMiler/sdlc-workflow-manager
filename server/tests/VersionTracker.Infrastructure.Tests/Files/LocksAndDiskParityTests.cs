// The per-path lock serializes same-path holders (case-insensitively) and concurrent saves through StorageService never need a retry; real-disk byte compatibility: browser-written files round-trip byte for byte, and storage scenarios over FileDocumentStore leave exactly the file texts the JS storage leaves.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Storage;
using VersionTracker.Application.Time;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Infrastructure.Files;
using VersionTracker.Tests.Shared;
using VersionTracker.Tests.Shared.Storage;
using Xunit;

namespace VersionTracker.Infrastructure.Tests.Files
{
    /// <summary>A FileDocumentStore over a temp folder that a scenario can poke at (no fault injection).</summary>
    internal sealed class FileScenarioStore : IScenarioStore
    {
        private readonly FileDocumentStore inner;
        private readonly List<string> order = new List<string>();

        public FileScenarioStore(string dir) { inner = new FileDocumentStore(dir); Dir = dir; }

        public string Dir { get; }

        private void Track(string path) { if (!order.Contains(path)) order.Add(path); }

        public void Put(string path, string text) { inner.WriteAsync(path, text).GetAwaiter().GetResult(); Track(path); }
        public void RemoveDirect(string path) { inner.RemoveAsync(path).GetAwaiter().GetResult(); order.Remove(path); }
        public void SetFaults(JsValue? faults) { if (faults is not null) throw new NotSupportedException("no fault injection on disk"); }

        public IReadOnlyList<(string Path, string Text)> Files() =>
            order.Where(p => File.Exists(Path.Combine(Dir, p))).Select(p =>
            {
                byte[] bytes = File.ReadAllBytes(Path.Combine(Dir, p));
                Assert.False(bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF, "no BOM");
                return (p, Encoding.UTF8.GetString(bytes));
            }).ToList();

        public Task<StoredText> ReadAsync(string path) => inner.ReadAsync(path);
        public async Task WriteAsync(string path, string text) { await inner.WriteAsync(path, text); Track(path); }
        public async Task<bool> CreateIfAbsentAsync(string path, string text) { bool c = await inner.CreateIfAbsentAsync(path, text); if (c) Track(path); return c; }
        public async Task RemoveAsync(string path) { await inner.RemoveAsync(path); order.Remove(path); }
        public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => inner.ListAsync(dir);
        public Task<bool> ExistsAsync(string path) => inner.ExistsAsync(path);
        public Task EnsureFolderAsync(string dir) => inner.EnsureFolderAsync(dir);
    }

    public sealed class LocksAndDiskParityTests : IDisposable
    {
        private readonly string dir = Path.Combine(Path.GetTempPath(), "vt-disk-" + Guid.NewGuid().ToString("N"));

        public LocksAndDiskParityTests() { Directory.CreateDirectory(dir); }

        public void Dispose() { Directory.Delete(dir, true); }

        [Fact]
        public async Task SamePathWaitsOtherPathsDoNot()
        {
            var locks = new PathLocks();
            IDisposable first = await locks.AcquireAsync("versions/a.json");
            Task<IDisposable> second = locks.AcquireAsync("VERSIONS/A.json");
            Task<IDisposable> other = locks.AcquireAsync("versions/b.json");
            await Task.Delay(50);
            Assert.False(second.IsCompleted);
            Assert.True(other.IsCompleted);
            first.Dispose();
            (await second).Dispose();
            (await other).Dispose();
            Assert.Equal(0, locks.ActiveCount);
        }

        [Fact]
        public async Task ConcurrentSavesToOneFileAreQueuedAndNeverRetry()
        {
            var store = new FileDocumentStore(dir);
            var storage = new StorageService(store, new AllowAllAuthorizer(), new PathLocks(), new SystemClock());
            var meta = new JsObject();
            for (int i = 0; i < 12; i++) meta.Set("f" + i, ElementModel.NewElement(Js.Obj(("value", "")), new Actor("usr_seed0001", "s"), "2026-01-01T00:00:00.000Z"));
            var doc = Js.Obj(("schemaVersion", 3), ("id", "ver_x"), ("meta", meta), ("rules", Js.Obj(("rev", 1), ("requireNoteOnOverride", false))), ("stages", new JsArray()));
            Assert.Equal("created", (await storage.CreateDocumentAsync("versions/x.json", doc, null)).Status);

            SaveRequest RequestFor(int i)
            {
                JsObject entry = Js.Obj(("baseRev", 1), ("newContent", Js.Obj(("value", "v" + i))), ("note", ""));
                return new SaveRequest(null, Js.Obj(("meta.f" + i, entry)), new Actor("usr_u" + i, "u" + i));
            }
            SaveResult[] results = await Task.WhenAll(Enumerable.Range(0, 12).Select(i => Task.Run(() => storage.SaveAsync("versions/x.json", RequestFor(i)))));

            Assert.All(results, r => Assert.Equal("saved", r.Status));
            Assert.All(results, r => Assert.Equal(1, r.Attempts));
            JsObject final = (await storage.ReadJsonAsync("versions/x.json")).Doc!;
            for (int i = 0; i < 12; i++) Assert.Equal("v" + i, Js.AsString(Js.Get(Js.Get(final.Get("meta"), "f" + i), "value")));
        }

        public static IEnumerable<object[]> BrowserTexts => Parity.Rows("json", "kind", "stringify");

        [Theory]
        [MemberData(nameof(BrowserTexts))]
        public async Task BrowserWrittenFileRoundTripsByteForByte(int index, string label)
        {
            string pretty = Js.AsString(Parity.Case("json", index).Get("pretty"))!;
            JsValue parsed = JsonReader.Parse(pretty);
            if (parsed is not JsObject) return; // only documents are files
            string file = Path.Combine(dir, "versions", "doc.json");
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            byte[] browserBytes = new UTF8Encoding(false).GetBytes(pretty);
            File.WriteAllBytes(file, browserBytes);

            var store = new FileDocumentStore(dir);
            string text = (await store.ReadAsync("versions/doc.json")).Text;
            await store.WriteAsync("versions/doc.json", JsonWriter.ToFileText(JsonReader.Parse(text)));
            Assert.Equal(browserBytes, File.ReadAllBytes(file));
            Assert.NotNull(label);
        }

        public static IEnumerable<object[]> DiskScenarios()
        {
            var names = new HashSet<string>
            {
                "save applies, writes, verifies", "two clients, different elements", "conflict, then mine, theirs and edit resolutions", "override notes",
                "unknown fields, key order and Hebrew survive a save", "registration adds a user", "template root rev", "createDocument", "remove", "migrate",
                "ensureConfig on an empty folder, then again", "ensureConfig keeps a corrupt settings file", "nothing new to write",
                "real authorizer: side lists and component paths of a version", "real authorizer: the component lock of a released version holds in every mode",
                "real authorizer: library files and templates with a component list", "real authorizer: version creation from a template",
                "real authorizer: archive and restore moves", "real authorizer: initializePermissions"
            };
            JsArray cases = Parity.CasesOf("storage");
            for (int i = 0; i < cases.Count; i++)
            {
                string name = Js.AsString(Js.Get(cases[i], "name"))!;
                if (names.Contains(name)) yield return new object[] { i, name };
            }
        }

        [Theory]
        [MemberData(nameof(DiskScenarios))]
        public async Task ScenarioOnDiskLeavesTheSameBytesAsJs(int index, string label)
        {
            JsObject scenario = Parity.Case("storage", index);
            JsValue? expect = scenario.Get("expect");
            ScenarioOutcome outcome = await ScenarioRunner.RunAsync(scenario, new FileScenarioStore(dir));
            JsArray expectedResults = (JsArray)Js.Get(expect, "results")!;
            for (int i = 0; i < expectedResults.Count; i++) Parity.Same(expectedResults[i], Parity.NormalizeParseErrors(outcome.Results[i]), label + " / op " + i);
            Parity.Same(Js.Get(expect, "files"), outcome.Files, label + " / files on disk");
        }
    }
}
