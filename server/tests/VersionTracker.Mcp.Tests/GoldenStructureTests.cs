// Golden restructured version (docs/MCP_STAGE4B_PLAN.md §4, the reverse direction): a version taken through the stage-4b tools (a stage with a dependency, fields of several types, an option left out and kept hidden, a field moved with its value, a field and a stage duplicated, a stage moved and fields hidden) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/versions/sample-structure-version.json byte for byte, and get_version_structure's answer on it is written next to it (sample-structure-view.json); tests/mcpStructure.test.js then checks in JS that the page reads the file, shows the same stages and fields in the same order and opens it in its structure tab. VT_UPDATE_GOLDEN=1 rewrites both files.
using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenStructureTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "versions");
        }

        [Fact]
        public async Task RestructuredVersionMatchesTheGoldenFiles()
        {
            Stage3World w = await WorldAsync(Stage3World.Dana);
            await using McpHost h = w.H;
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            JsObject second = await h.OkAsync("add_version_stage", Args(w, ("title", "בדיקות קבלה"), ("description", "לפני השחרור"), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", main), ("mode", "warn")) }))), "saved");
            string s2 = Js.AsString(second.Get("stageId"))!;
            JsObject env = await h.OkAsync("add_version_field", Args(w, ("stageId", s2), ("type", "select"), ("label", "סביבת בדיקה"), ("requirement", "block"), ("performers", Js.StringArray(new[] { "qa" })),
                ("config", Js.Obj(("options", new JsArray(new JsValue[] { Js.Obj(("label", "סטייג'ינג")), Js.Obj(("label", "ייצור")) }))))), "saved");
            string envId = Js.AsString(env.Get("fieldId"))!;
            await h.OkAsync("add_version_field", Args(w, ("stageId", s2), ("type", "heading"), ("label", ""), ("config", Js.Obj(("text", "תוצאות")))), "saved");
            await h.OkAsync("add_version_field", Args(w, ("stageId", s2), ("type", "text"), ("label", "מספר build"), ("performers", "all"), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", envId), ("mode", "block")) }))), "saved");
            JsArray options = (JsArray)At(Field(await StructureAsync(w), envId), "config", "options")!;
            await h.OkAsync("update_version_field", Args(w, ("fieldId", envId), ("defRev", 1), ("label", "סביבה"), ("config", Js.Obj(("options", new JsArray(new[] { options[0] }))))), "saved");
            await w.SetAsync("text", Js.Obj(("text", "release/9.0")));
            await h.OkAsync("move_version_field", Args(w, ("fieldId", w.Id("text")), ("rev", 1), ("toStageId", s2), ("toIndex", 1)), "saved");
            await h.OkAsync("set_version_field_hidden", Args(w, ("fieldId", w.Id("warned")), ("rev", 1), ("hidden", true)), "saved");
            JsObject fcopy = await h.OkAsync("duplicate_version_field", Args(w, ("fieldId", envId)), "saved");
            JsObject copy = await h.OkAsync("duplicate_version_stage", Args(w, ("stageId", s2)), "saved");
            Assert.NotNull(copy.Get("stageId"));
            await h.OkAsync("move_version_stage", Args(w, ("stageId", s2), ("rev", 1), ("toIndex", 0)), "saved");
            await h.OkAsync("set_version_field_hidden", Args(w, ("fieldId", Js.AsString(fcopy.Get("fieldId"))!), ("rev", 1), ("hidden", true)), "saved");
            JsObject view = await StructureAsync(w);
            Assert.Empty(((JsArray)view.Get("problems")!).Items);

            // the server stamps what it saves with its own clock: every stamp but the fixed one becomes a fixed later one
            string versionText = Regex.Replace(w.Text(), "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");
            string viewText = JsonWriter.Stringify(view, 2)!;
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-structure-version.json"), versionText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-structure-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "versions");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-structure-version.json")), versionText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-structure-view.json")), viewText);
        }
    }
}
