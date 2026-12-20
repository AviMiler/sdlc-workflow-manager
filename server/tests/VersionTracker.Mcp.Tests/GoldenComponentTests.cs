// Golden component library (docs/MCP_STAGE6A_PLAN.md §4, the reverse direction, free-form builder round 2): a component and the environments file written by the component tools (a field group with a select whose saved option was kept hidden and a field left out and kept hidden, a table with a column left out and kept hidden and statuses with a saved one hidden, a hidden block, a block move, three environments one of them hidden and a move) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/components/*.json byte for byte, and what get_component_definition / get_component_block_types / list_environments answer on them is written next to them (sample-view.json); tests/mcpComponents.test.js then checks in JS that the page reads the files, shows the same parts and passes the authorizer's content checks. VT_UPDATE_GOLDEN=1 rewrites the files.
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
    public sealed class GoldenComponentTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "components");
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static string Fix(string text) => Regex.Replace(text, "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");

        [Fact]
        public async Task LibraryMatchesTheGoldenFiles()
        {
            await using McpHost h = await McpHost.StartAsync();
            Grant(h, "components.manage");
            h.Reseed(515151);

            string cmp = Js.AsString((await h.OkAsync("create_component", Js.Obj(("name", "תוכנית עלייה לייצור"), ("description", "מה עושים בכל סביבה")), "created")).Get("componentId"))!;
            string info = Js.AsString((await h.OkAsync("add_component_block", Js.Obj(("componentId", cmp), ("type", "fields"), ("title", "פרטים"), ("layout", 2), ("fields", Arr(
                Js.Obj(("label", "מספר build"), ("type", "text")), Js.Obj(("label", "שלב"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "בדיקות"))))),
                Js.Obj(("label", "הערות"), ("type", "textarea")), Js.Obj(("label", "תאריך ישן"), ("type", "date"))))), "saved")).Get("blockId"))!;
            string steps = Js.AsString((await h.OkAsync("add_component_block", Js.Obj(("componentId", cmp), ("type", "table"), ("title", "שלבי פריסה"), ("numbered", true), ("columns", Arr(
                Js.Obj(("label", "פעולה"), ("kind", "text")), Js.Obj(("label", "סוג"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "ידני")), Js.Obj(("label", "אוטומטי"))))), Js.Obj(("label", "נדרש"), ("kind", "date")), Js.Obj(("label", "אושר"), ("kind", "bool")))),
                ("statuses", Arr(Js.Obj(("label", "לא בוצע")), Js.Obj(("label", "בבדיקה")), Js.Obj(("label", "בוצע"))))), "saved")).Get("blockId"))!;
            string old = Js.AsString((await h.OkAsync("add_component_block", Js.Obj(("componentId", cmp), ("type", "table"), ("title", "ישן")), "saved")).Get("blockId"))!;

            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", cmp)))).Get("component")!;
            JsObject infoNow = Part(def, "blocks", info);
            JsObject stage = Part(infoNow, "fields", Js.AsString(At(infoNow, "fields", "1", "id"))!);
            await h.OkAsync("set_component_fields", Js.Obj(("componentId", cmp), ("blockId", info), ("rev", 1), ("fields", Arr(
                Js.Obj(("id", Js.AsString(At(infoNow, "fields", "0", "id"))!), ("label", "מספר build")),
                Js.Obj(("id", Js.AsString(stage.Get("id"))!), ("label", "שלב"), ("options", Arr(Js.Obj(("id", Js.AsString(At(stage, "options", "1", "id"))!), ("label", "בדיקות")), Js.Obj(("label", "ייצור"))))),
                Js.Obj(("id", Js.AsString(At(infoNow, "fields", "2", "id"))!), ("label", "הערות"), ("wide", true)),
                Js.Obj(("label", "סומן"), ("type", "checkbox"))))), "saved"); // "פיתוח" and "תאריך ישן" stay, hidden
            JsObject stepsNow = Part(def, "blocks", steps);
            await h.OkAsync("set_component_columns", Js.Obj(("componentId", cmp), ("blockId", steps), ("rev", 1), ("columns", Arr(
                Js.Obj(("id", Js.AsString(At(stepsNow, "columns", "0", "id"))!), ("label", "שם הפעולה"), ("kind", "text")), Js.Obj(("id", Js.AsString(At(stepsNow, "columns", "2", "id"))!), ("label", "נדרש עד"), ("kind", "date")),
                Js.Obj(("id", Js.AsString(At(stepsNow, "columns", "3", "id"))!), ("label", "אושר"), ("kind", "bool"))))), "saved"); // the select column stays, hidden
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", cmp), ("blockId", steps), ("rev", 2), ("statuses", Arr(
                Js.Obj(("id", Js.AsString(At(stepsNow, "statuses", "0", "id"))!), ("label", "לא בוצע")), Js.Obj(("id", Js.AsString(At(stepsNow, "statuses", "2", "id"))!), ("label", "בוצע"))))), "saved"); // "בבדיקה" stays, hidden
            await h.OkAsync("update_component_block", Js.Obj(("componentId", cmp), ("blockId", info), ("rev", 2), ("title", "פרטי הגירסה"), ("layout", 3)), "saved");
            await h.OkAsync("set_component_block_hidden", Js.Obj(("componentId", cmp), ("blockId", old), ("rev", 1), ("hidden", true)), "saved");
            int fileRev = (int)Js.ToNumber(At(await h.OkAsync("get_component_definition", Js.Obj(("componentId", cmp))), "component", "fileRev"));
            await h.OkAsync("move_component_block", Js.Obj(("componentId", cmp), ("fileRev", fileRev), ("blockId", steps), ("toIndex", 0)), "saved");

            string dev = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "פיתוח")), "created")).Get("environmentId"))!;
            string qa = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "saved")).Get("environmentId"))!;
            string prod = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved")).Get("environmentId"))!;
            await h.OkAsync("update_environment", Js.Obj(("environmentId", qa), ("rev", 1), ("label", "QA")), "saved");
            await h.OkAsync("set_environment_hidden", Js.Obj(("environmentId", dev), ("rev", 1), ("hidden", true)), "saved");
            int envRev = (int)Js.ToNumber((await h.OkAsync("list_environments")).Get("fileRev"));
            await h.OkAsync("move_environment", Js.Obj(("fileRev", envRev), ("environmentId", prod), ("toIndex", 0)), "saved");

            JsObject view = Js.Obj(
                ("component", (await h.OkAsync("get_component_definition", Js.Obj(("componentId", cmp)))).Get("component")),
                ("blockTypes", await h.OkAsync("get_component_block_types")),
                ("environments", await h.OkAsync("list_environments")));
            string cmpText = Fix(h.FileText("components/" + cmp + ".json"));
            string envText = Fix(h.FileText("components/environments.json"));
            string viewText = Fix(JsonWriter.Stringify(view, 2)!);
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-component.json"), cmpText);
                File.WriteAllText(Path.Combine(SourceDir(), "environments.json"), envText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "components");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-component.json")), cmpText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "environments.json")), envText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-view.json")), viewText);
        }

        private static JsObject Part(JsObject def, string list, string id) => (JsObject)((JsArray)def.Get(list)!).Items.First(p => Js.IsString(Js.Get(p, "id"), id));
    }
}
