// Golden notebook (docs/MCP_STAGE5_PLAN.md §4, the reverse direction): a version whose team notebook was written by the stage-5 tools (a shared task list with rows, a personal list, a table whose select column was left out and kept hidden, a hidden list, a hidden row, linked screens one of them hidden) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/versions/sample-notebook-version.json byte for byte, and what get_side_lists / get_linked_screens answer on it (for the writer, for another member, hidden ones included) is written next to it (sample-notebook-view.json); tests/mcpNotebook.test.js then checks in JS that the page reads the file and shows the same lists, rows and screens to each user. VT_UPDATE_GOLDEN=1 rewrites both files.
using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenNotebookTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "versions");
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        [Fact]
        public async Task NotebookMatchesTheGoldenFiles()
        {
            Stage3World w = await WorldAsync(Stage3World.Eli);
            await using McpHost h = w.H;
            string tasks = Js.AsString((await h.OkAsync("add_side_list", Args(w, ("name", "משימות צוות"), ("type", "list_tasks")), "saved")).Get("listId"))!;
            await h.OkAsync("add_side_list_row", Args(w, ("listId", tasks), ("data", Js.Obj(("title", "להכין סביבה"), ("assignee", Stage3World.Dana), ("dueDate", "2026-12-24")))), "saved");
            JsObject done = await h.OkAsync("add_side_list_row", Args(w, ("listId", tasks), ("data", Js.Obj(("title", "לסגור באג"), ("assignee", Stage3World.Eli), ("status", "done")))), "saved");
            JsObject gone = await h.OkAsync("add_side_list_row", Args(w, ("listId", tasks), ("data", Js.Obj(("title", "הוסר")))), "saved");
            await h.OkAsync("set_side_list_row_hidden", Args(w, ("listId", tasks), ("rowId", Js.AsString(gone.Get("rowId"))!), ("rev", 1), ("hidden", true)), "saved");
            Assert.NotNull(done.Get("rowId"));

            string mine = Js.AsString((await h.OkAsync("add_side_list", Args(w, ("name", "הערות שלי"), ("type", "list_text"), ("scope", "personal")), "saved")).Get("listId"))!;
            await h.OkAsync("add_side_list_row", Args(w, ("listId", mine), ("data", Js.Obj(("text", "לא לשתף")))), "saved");
            string privateTasks = Js.AsString((await h.OkAsync("add_side_list", Args(w, ("name", "משימות פרטיות"), ("type", "list_tasks"), ("scope", "personal")), "saved")).Get("listId"))!;
            await h.OkAsync("add_side_list_row", Args(w, ("listId", privateTasks), ("data", Js.Obj(("title", "משימה אישית של דנה"), ("assignee", Stage3World.Dana)))), "saved");

            string table = Js.AsString((await h.OkAsync("add_side_list", Args(w, ("name", "סביבות"), ("type", "list_table"), ("columns", Arr(
                Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "סוג"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "בדיקות")), Js.Obj(("label", "ייצור")))))))), "saved")).Get("listId"))!;
            JsObject cols = (JsObject)((JsArray)(await h.OkAsync("get_side_lists", Args(w, ("listId", table)))).Get("lists")!)[0];
            JsArray columns = (JsArray)At(cols, "config", "columns")!;
            string nameCol = Js.AsString(Js.Get(columns[0], "id"))!;
            string kindCol = Js.AsString(Js.Get(columns[1], "id"))!;
            string option = Js.AsString(Js.Get(Js.Get(Js.Get(columns[1], "options"), "0"), "id"))!;
            await h.OkAsync("add_side_list_row", Args(w, ("listId", table), ("data", Js.Obj(("cells", Js.Obj((nameCol, "סטייג'ינג"), (kindCol, option)))))), "saved");
            await h.OkAsync("update_side_list", Args(w, ("listId", table), ("rev", 1), ("columns", Arr(Js.Obj(("id", nameCol), ("label", "שם הסביבה"), ("kind", "text"))))), "saved"); // the select column stays, hidden

            string old = Js.AsString((await h.OkAsync("add_side_list", Args(w, ("name", "ישנה"), ("type", "list_links")), "saved")).Get("listId"))!;
            await h.OkAsync("set_side_list_hidden", Args(w, ("listId", old), ("rev", 1), ("hidden", true)), "saved");

            h.ActAs(Stage3World.Dana);
            await h.OkAsync("add_linked_screen", Args(w, ("name", "ג'ירה"), ("url", "https://jira.example/browse/VT-1")), "saved");
            string hiddenScreen = Js.AsString((await h.OkAsync("add_linked_screen", Args(w, ("name", "ישן"), ("url", "http://old.example")), "saved")).Get("screenId"))!;
            await h.OkAsync("set_linked_screen_hidden", Args(w, ("screenId", hiddenScreen), ("rev", 1), ("hidden", true)), "saved");

            JsObject forDana = await h.OkAsync("get_side_lists", Args(w, ("includeHidden", true)));
            JsObject screens = await h.OkAsync("get_linked_screens", Args(w, ("includeHidden", true)));
            h.ActAs(Stage3World.Eli);
            JsObject forEli = await h.OkAsync("get_side_lists", Args(w, ("includeHidden", true)));
            JsObject view = Js.Obj(("forEli", forEli), ("forDana", forDana), ("screens", screens));

            // the server stamps what it saves with its own clock: every stamp but the fixed one becomes a fixed later one
            string versionText = Regex.Replace(w.Text(), "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");
            string viewText = Regex.Replace(JsonWriter.Stringify(view, 2)!, "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-notebook-version.json"), versionText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-notebook-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "versions");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-notebook-version.json")), versionText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-notebook-view.json")), viewText);
        }
    }
}
