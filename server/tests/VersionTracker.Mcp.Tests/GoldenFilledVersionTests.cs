// Golden filled version (docs/MCP_STAGE3_PLAN.md §5, the reverse direction): a version filled through the stage-3 tools (values, a range warning, a checklist, marks, list rows, an approval, a vote) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/versions/sample-filled-version.json byte for byte, and the get_field state of every field is written next to it (sample-filled-states.json); tests/mcpValues.test.js then checks in JS that the page reads the file and computes the same states. VT_UPDATE_GOLDEN=1 rewrites both files.
using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenFilledVersionTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "versions");
        }

        private static JsObject Val(params (string, JsValue?)[] data) => Js.Obj(data);

        private static JsObject Args(Stage3World w, string key, params (string, JsValue?)[] more)
        {
            JsObject a = Js.Obj(("file", w.File), ("fieldId", w.Id(key)));
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        [Fact]
        public async Task FilledVersionMatchesTheGoldenFiles()
        {
            Stage3World w = await Stage3World.CreateAsync();
            await using McpHost h = w.H;
            await w.SetAsync("task", Val(("done", true)));
            await w.SetAsync("text", Val(("text", "RELEASE")));
            await w.SetAsync("number", Val(("number", 99))); // out of range: saved with a warning, not complete
            await w.SetAsync("date", Val(("date", "2026-12-24")));
            await w.SetAsync("select", Val(("selected", await w.OptionAsync("select", "ייצור"))));
            await w.SetAsync("results", Val(("passed", 8), ("failed", 1), ("blocked", 0), ("total", 9)));
            JsValue first = ((JsArray)(await w.FieldAsync("check")).Get("checklist")!).Items.Find(e => !Js.Truthy(Js.Get(e, "hidden")))!;
            await h.OkAsync("set_checklist_item", Args(w, "check", ("entryId", Js.AsString(Js.Get(first, "entryId"))!), ("checked", true), ("rev", JsNull.Instance)), "saved");
            await h.OkAsync("set_not_relevant", Args(w, "na", ("rev", await w.ValueRevAsync("na")), ("reason", "לא רלוונטי")), "saved");
            await h.OkAsync("set_no_content", Args(w, "kv", ("rev", await w.ValueRevAsync("kv")), ("reason", "אין")), "saved");
            JsObject added = await h.OkAsync("add_list_row", Args(w, "tasks", ("data", Val(("title", "משימה"), ("assignee", Stage3World.Eli)))), "saved");
            await h.OkAsync("update_list_row", Args(w, "tasks", ("rowId", added.Get("rowId")), ("rev", 1), ("data", Val(("status", "done")))), "saved");
            await h.OkAsync("add_list_row", Args(w, "runbook", ("data", Val(("step", "פריסה"), ("done", true)))), "saved");
            h.ActAs(Stage3World.Dana);
            await h.OkAsync("set_approval", Args(w, "approve", ("decision", "approved"), ("comment", "תקין"), ("rev", await w.ValueRevAsync("approve"))), "saved");
            await h.OkAsync("set_vote", Args(w, "gonogo", ("positionId", "qa"), ("vote", "no_go"), ("rev", JsNull.Instance), ("comment", "חסר")), "saved");

            var states = new JsObject();
            foreach (string key in w.Fields.Keys)
            {
                if (key == "head") continue;
                if (key == "hiddenText") continue;
                states.Set(w.Id(key), Js.Get(await w.FieldAsync(key), "state") is JsObject s ? Val(("complete", s.Get("complete")), ("blocked", s.Get("blocked")), ("filled", s.Get("filled")), ("counted", s.Get("counted")), ("notRelevant", s.Get("notRelevant"))) : null);
            }
            // the server stamps what it saves with its own clock: every stamp but the fixed one becomes a fixed later one
            string versionText = Regex.Replace(w.Text(), "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");
            string statesText = JsonWriter.Stringify(states, 2)!;
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-filled-version.json"), versionText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-filled-states.json"), statesText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "versions");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-filled-version.json")), versionText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-filled-states.json")), statesText);
        }
    }
}
