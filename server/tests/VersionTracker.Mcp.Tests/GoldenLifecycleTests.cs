// Golden released version (docs/MCP_STAGE4_PLAN.md §4, the reverse direction): a version taken through the stage-4 tools (details edited, a stage target date, version rules set to enforce, hold, resume, the blocking field filled, released over the warnings by a page save, as the MCP server has no release tool) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/versions/sample-lifecycle-version.json byte for byte, and get_release_gate's answer on it is written next to it (sample-lifecycle-gate.json); tests/mcpLifecycle.test.js then checks in JS that the page reads the file, sees it released and computes the same gate. VT_UPDATE_GOLDEN=1 rewrites both files.
using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenLifecycleTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "versions");
        }

        [Fact]
        public async Task ReleasedVersionMatchesTheGoldenFiles()
        {
            Stage3World w = await Stage3World.CreateAsync(Stage3World.Dana);
            await using McpHost h = w.H;
            JsObject Args(params (string, JsValue?)[] more) { JsObject a = Js.Obj(("file", w.File)); foreach ((string k, JsValue? v) in more) a.Set(k, v); return a; }
            JsObject version = (JsObject)(await h.OkAsync("get_version", Args())).Get("version")!;
            JsObject details = (JsObject)version.Get("details")!;
            JsValue Rev(string k) => Js.Get(details.Get(k), "rev")!;
            await h.OkAsync("update_version_details", Args(("revs", Js.Obj(("name", Rev("name")), ("plannedRelease", Rev("plannedRelease")), ("notes", Rev("notes")))), ("name", "גבייה 9.0 (שוחררה)"), ("plannedRelease", "2026-12-24"), ("notes", "שוחררה דרך שרת ה-MCP")), "saved");
            JsObject stage = (JsObject)((JsArray)version.Get("stages")!)[0];
            await h.OkAsync("set_stage_target_date", Args(("stageId", stage.Get("id")), ("rev", stage.Get("rev")), ("targetDate", "2026-12-20")), "saved");
            await h.OkAsync("set_version_rules", Args(("rev", Js.Get(version.Get("rules"), "rev")), ("releaseGate", "enforce")), "saved");
            await h.OkAsync("hold_version", Args(), "saved");
            await h.OkAsync("reactivate_version", Args(), "saved");
            Assert.False(Js.Truthy(Js.Get((await h.OkAsync("get_release_gate", Args())).Get("gate"), "allowed"))); // blocked until the field is filled
            await w.SetAsync("task", Js.Obj(("done", true)));
            Assert.Equal("saved", await w.ReleaseInPageAsync(Stage3World.Dana, "גרסה מוכנה"));
            JsObject gate = (JsObject)(await h.OkAsync("get_release_gate", Args())).Get("gate")!;

            // the server stamps what it saves with its own clock: every stamp but the fixed one becomes a fixed later one
            string versionText = Regex.Replace(w.Text(), "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");
            string gateText = JsonWriter.Stringify(gate, 2)!;
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-lifecycle-version.json"), versionText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-lifecycle-gate.json"), gateText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "versions");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-lifecycle-version.json")), versionText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-lifecycle-gate.json")), gateText);
        }
    }
}
