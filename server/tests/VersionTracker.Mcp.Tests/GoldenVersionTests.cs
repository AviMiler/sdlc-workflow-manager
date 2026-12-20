// Golden version (docs/MCP_STAGE2_PLAN.md §4, the reverse direction): a version built through create_version from the sample-release template with a fixed clock, id seed and team must equal server/tests/parity/mcp-golden/versions/sample-release-version.json byte for byte; tests/mcpVersions.test.js then checks in JS that the page reads it (schema, the authorizer's create rules, the same document and dashboard row as the page's own createVersionFromTemplate). VT_UPDATE_GOLDEN=1 rewrites the file.
using System;
using System.IO;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenVersionTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "versions");
        }

        [Fact]
        public async Task CreatedVersionMatchesTheGoldenFile()
        {
            await using McpHost h = await McpHost.StartAsync(seed: 1);
            JsObject tpl = await h.OkAsync("create_template", TemplateToolTests.SampleRequest(), "created");
            JsObject r = await h.OkAsync("create_version", Js.Obj(
                ("productId", "prd_aaaa0001"), ("templateId", tpl.Get("templateId")), ("name", "גבייה 4.2"), ("versionNumber", "4.2.0"), ("plannedRelease", "2026-12-24"),
                ("jiraLink", "https://jira.example/EPIC-1"), ("notes", "נוצרה דרך שרת ה-MCP"), ("team", Js.Obj(("qa", Js.StringArray(new[] { "usr_dana0001" }))))), "created");
            string text = h.FileText("versions/" + Js.AsString(r.Get("file")));
            string name = "sample-release-version";
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), name + ".json"), text);
                return;
            }
            Assert.Equal(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "versions", name + ".json")), text);
            // the template it was made from is the stage-1 golden one
            Assert.Equal(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "sample-release.json")), h.FileText("templates/" + Js.AsString(tpl.Get("templateId")) + ".json"));
        }
    }
}
