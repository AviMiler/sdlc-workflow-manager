// Golden restore (docs/MCP_STAGE8_PLAN.md §4, the reverse direction): a cancelled version in the archive (its copy carrying a component snapshot) restored with restore_archived_version (status active, fixed clock and id seed) gives a live file that must equal server/tests/parity/mcp-golden/versions/sample-restored-version.json byte for byte; the archive copy it came from is written next to it (sample-archive-copy.json). tests/mcpArchive.test.js then runs the page's own archive.restoreVersion on the copy and checks it produces the same live document. VT_UPDATE_GOLDEN=1 rewrites both files.
using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenArchiveTests
    {
        private const string StatusAt = "2026-01-05T08:00:00.000Z";

        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "versions");
        }

        // the server stamps what it writes with its own clock: every stamp but the fixed ones becomes a fixed later one
        private static string Stamped(string text) => Regex.Replace(text, "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + "|" + Regex.Escape(StatusAt) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");

        [Fact]
        public async Task RestoredVersionMatchesTheGoldenFiles()
        {
            Stage3World w = await Stage3World.CreateAsync(Stage3World.Dana);
            await using McpHost h = w.H;
            JsObject doc = w.Doc();
            ((JsObject)doc.Get("meta")!).Set("status", ElementModel.NewElement(Js.Obj(("value", "cancelled")), McpHost.Dana, StatusAt));
            doc.Set("componentSnapshot", Js.Obj(("at", StatusAt), ("environments", new JsArray()), ("components", new JsObject())));
            string archive = "archive/2026/" + w.File;
            h.WriteFile(archive, doc);
            File.Delete(Path.Combine(h.Data, "versions", w.File));
            string copyText = Stamped(h.FileText(archive));

            await h.OkAsync("restore_archived_version", Js.Obj(("path", archive), ("status", "active")), "saved");
            string liveText = Stamped(w.Text());

            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-archive-copy.json"), copyText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-restored-version.json"), liveText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "versions");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-archive-copy.json")), copyText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-restored-version.json")), liveText);
        }
    }
}
