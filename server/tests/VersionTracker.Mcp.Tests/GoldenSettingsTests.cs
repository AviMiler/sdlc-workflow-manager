// Golden settings (docs/MCP_STAGE7_PLAN.md §4, the reverse direction): a config/settings.json changed by the stage-7 tools (new, renamed and hidden systems with owners added and removed, tags added / renamed / deleted, team positions added / renamed / hidden / deleted, both parameters) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/settings/sample-settings.json byte for byte, and what get_settings answers on it is written next to it (sample-settings-view.json); tests/mcpSettings.test.js then checks in JS that the page reads the file and shows the same systems, owners, tags, positions and parameters. VT_UPDATE_GOLDEN=1 rewrites both files.
using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenSettingsTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "settings");
        }

        private static JsObject Args(params (string, JsValue?)[] more)
        {
            var a = new JsObject();
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        private static string Id(JsObject result, string key) => Js.AsString(result.Get(key))!;

        [Fact]
        public async Task SettingsMatchTheGoldenFiles()
        {
            Stage3World w = await WorldAsync(Stage3World.Eli);
            await using McpHost h = w.H;
            string prd = Stage3World.Product;

            // systems: two new, one renamed and hidden, owners come and go
            string billing = Id(await h.OkAsync("add_system", Args(("name", "חיוב")), "saved"), "systemId");
            string payments = Id(await h.OkAsync("add_system", Args(("name", "תשלומים")), "saved"), "systemId");
            await h.OkAsync("rename_system", Args(("systemId", payments), ("rev", 3), ("name", "סליקה")), "saved");
            await h.OkAsync("set_system_hidden", Args(("systemId", payments), ("rev", 4), ("hidden", true)), "saved");
            await h.OkAsync("add_system_owner", Args(("systemId", prd), ("userId", Stage3World.Eli)), "saved");
            await h.OkAsync("add_system_owner", Args(("systemId", billing), ("userId", Stage3World.Dana)), "saved");
            await h.OkAsync("add_system_owner", Args(("systemId", billing), ("userId", Stage3World.Eli)), "saved");
            await h.OkAsync("remove_system_owner", Args(("systemId", billing), ("userId", Stage3World.Eli)), "saved");

            // tags
            string urgent = Id(await h.OkAsync("add_tag", Args(("name", "דחוף")), "saved"), "tagId");
            string quarter = Id(await h.OkAsync("add_tag", Args(("name", "Q1")), "saved"), "tagId");
            string temp = Id(await h.OkAsync("add_tag", Args(("name", "זמני")), "saved"), "tagId");
            await h.OkAsync("rename_tag", Args(("tagId", quarter), ("rev", 4), ("name", "Q1 2027")), "saved");
            await h.OkAsync("delete_tag", Args(("tagId", temp), ("rev", 5), ("confirm", true)), "saved");
            Assert.NotEqual(urgent, quarter);

            // team positions (an old file: the `roles` key)
            await h.OkAsync("add_position", Args(("positionId", "team_lead"), ("name", "ראש צוות")), "saved");
            await h.OkAsync("add_position", Args(("positionId", "release_mgr"), ("name", "מנהל שחרור")), "saved");
            await h.OkAsync("rename_position", Args(("positionId", "team_lead"), ("rev", 3), ("name", "מוביל צוות")), "saved");
            await h.OkAsync("delete_position", Args(("positionId", "release_mgr"), ("rev", 4), ("confirm", true)), "saved");
            await h.OkAsync("set_position_hidden", Args(("positionId", "team_lead"), ("rev", 5), ("hidden", true)), "saved");

            await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 60), ("refreshSeconds", 15)), "saved");

            JsObject view = await h.OkAsync("get_settings");
            // the server stamps what it saves with its own clock: every stamp but the fixed one becomes a fixed later one
            string fileText = Regex.Replace(h.FileText("config/settings.json"), "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");
            string viewText = JsonWriter.Stringify(view, 2)!;
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-settings.json"), fileText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-settings-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "settings");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-settings.json")), fileText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-settings-view.json")), viewText);
        }
    }
}
