// Golden version components (docs/MCP_STAGE6B_PLAN.md §4, the reverse direction, free-form builder round 2): a version whose component was written by the version component tools (field values of a field group: text, select, number, checkbox, link; rows of two tables: one with statuses per environment, one removed row, an edited row, a bool cell) next to the library files they read, and what get_version_components / get_version_component returned. tests/mcpVersionComponents.test.js opens them with the page's own code. VT_UPDATE_GOLDEN=1 rewrites the files.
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
    public sealed class GoldenVersionComponentTests
    {
        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden", "version-components");
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static string Fix(string text) => Regex.Replace(text, "\"at\": \"(?!" + Regex.Escape(McpHost.T0) + ")[0-9T:.\\-]+Z\"", "\"at\": \"2026-12-20T09:00:00.000Z\"");

        private static string Id(JsObject r, string key) => Js.AsString(r.Get(key))!;

        [Fact]
        public async Task VersionComponentsMatchTheGoldenFiles()
        {
            Stage3World w = await WorldAsync(Stage3World.Eli);
            await using McpHost h = w.H;
            string cmp = Id(await h.OkAsync("create_component", Js.Obj(("name", "תוכנית עלייה לייצור")), "created"), "componentId");
            string qa = Id(await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "created"), "environmentId");
            string prod = Id(await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved"), "environmentId");
            string info = Id(await h.OkAsync("add_component_block", Js.Obj(("componentId", cmp), ("type", "fields"), ("title", "פרטים"), ("layout", 2), ("fields", Arr(
                Js.Obj(("label", "מספר build"), ("type", "text")), Js.Obj(("label", "שלב"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "בדיקות"))))),
                Js.Obj(("label", "שרתים"), ("type", "number")), Js.Obj(("label", "אושר"), ("type", "checkbox")), Js.Obj(("label", "נוהל"), ("type", "link"))))), "saved"), "blockId");
            string steps = Id(await h.OkAsync("add_component_block", Js.Obj(("componentId", cmp), ("type", "table"), ("title", "שלבים"), ("numbered", true), ("columns", Arr(
                Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "כמות"), ("kind", "number")), Js.Obj(("label", "סוג"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "ידני")), Js.Obj(("label", "אוטומטי"))))),
                Js.Obj(("label", "קישור"), ("kind", "link")), Js.Obj(("label", "אחראי"), ("kind", "person")))), ("statuses", Arr(Js.Obj(("label", "לא בוצע")), Js.Obj(("label", "בוצע"))))), "saved"), "blockId");
            string checks = Id(await h.OkAsync("add_component_block", Js.Obj(("componentId", cmp), ("type", "table"), ("title", "בדיקות"), ("columns", Arr(Js.Obj(("label", "בדיקה"), ("kind", "text")), Js.Obj(("label", "עבר"), ("kind", "bool"))))), "saved"), "blockId");
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", cmp)))).Get("component")!;
            JsObject infoDef = (JsObject)((JsArray)def.Get("blocks")!).Items.First(b => Js.IsString(Js.Get(b, "id"), info));
            JsObject stepsDef = (JsObject)((JsArray)def.Get("blocks")!).Items.First(b => Js.IsString(Js.Get(b, "id"), steps));
            JsObject checksDef = (JsObject)((JsArray)def.Get("blocks")!).Items.First(b => Js.IsString(Js.Get(b, "id"), checks));
            string F(int i) => Js.AsString(At(infoDef, "fields", i.ToString(), "id"))!;
            string C(int i) => Js.AsString(At(stepsDef, "columns", i.ToString(), "id"))!;
            string stageOpt = Js.AsString(At(infoDef, "fields", "1", "options", "1", "id"))!;
            string manual = Js.AsString(At(stepsDef, "columns", "2", "options", "0", "id"))!;
            string done = Js.AsString(At(stepsDef, "statuses", "1", "id"))!;
            string checkName = Js.AsString(At(checksDef, "columns", "0", "id"))!;
            string checkPass = Js.AsString(At(checksDef, "columns", "1", "id"))!;

            // the version: the component, its values and rows
            JsObject V(params (string, JsValue?)[] more) => Args(w, more);
            await h.OkAsync("add_version_component", V(("componentId", cmp), ("rev", JsNull.Instance)), "saved");
            await h.OkAsync("set_version_component_value", V(("componentId", cmp), ("fieldId", F(0)), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "build 17")))), "saved");
            await h.OkAsync("set_version_component_value", V(("componentId", cmp), ("fieldId", F(1)), ("rev", JsNull.Instance), ("value", Js.Obj(("selected", stageOpt)))), "saved");
            await h.OkAsync("set_version_component_value", V(("componentId", cmp), ("fieldId", F(2)), ("rev", JsNull.Instance), ("value", Js.Obj(("number", 4)))), "saved");
            await h.OkAsync("set_version_component_value", V(("componentId", cmp), ("fieldId", F(3)), ("rev", JsNull.Instance), ("value", Js.Obj(("done", true)))), "saved");
            await h.OkAsync("set_version_component_value", V(("componentId", cmp), ("fieldId", F(4)), ("rev", JsNull.Instance), ("value", Js.Obj(("url", "https://wiki.example/deploy"), ("label", "נוהל פריסה")))), "saved");
            await h.OkAsync("set_version_component_value", V(("componentId", cmp), ("fieldId", F(0)), ("rev", 1), ("value", Js.Obj(("text", "build 18")))), "saved");
            string r1 = Id(await h.OkAsync("add_version_component_row", V(("componentId", cmp), ("blockId", steps), ("cells", Js.Obj((C(0), "התקנת שרת"), (C(1), 2), (C(2), manual), (C(3), Js.Obj(("url", "https://wiki.example/install"), ("label", "נוהל"))), (C(4), Stage3World.Dana))), ("status", Js.Obj((qa, done)))), "saved"), "rowId");
            string r2 = Id(await h.OkAsync("add_version_component_row", V(("componentId", cmp), ("blockId", steps), ("cells", Js.Obj((C(0), "גיבוי")))), "saved"), "rowId");
            await h.OkAsync("add_version_component_row", V(("componentId", cmp), ("blockId", steps), ("cells", Js.Obj((C(0), "פריסה לייצור"))), ("status", Js.Obj((prod, done)))), "saved");
            await h.OkAsync("set_version_component_row_hidden", V(("componentId", cmp), ("rowId", r2), ("rev", 1), ("hidden", true)), "saved");
            await h.OkAsync("update_version_component_row", V(("componentId", cmp), ("rowId", r1), ("rev", 1), ("cells", Js.Obj((C(1), 3))), ("status", Js.Obj((qa, JsNull.Instance), (prod, done)))), "saved");
            await h.OkAsync("add_version_component_row", V(("componentId", cmp), ("blockId", checks), ("cells", Js.Obj((checkName, "כניסה למערכת"), (checkPass, true)))), "saved");

            JsObject view = Js.Obj(
                ("components", await h.OkAsync("get_version_components", V())),
                ("component", await h.OkAsync("get_version_component", V(("componentId", cmp), ("includeHidden", true)))));
            string versionText = Fix(w.Text());
            string cmpText = Fix(h.FileText("components/" + cmp + ".json"));
            string envText = Fix(h.FileText("components/environments.json"));
            string viewText = Fix(JsonWriter.Stringify(view, 2)!);
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-version.json"), versionText);
                File.WriteAllText(Path.Combine(SourceDir(), "library-component.json"), cmpText);
                File.WriteAllText(Path.Combine(SourceDir(), "environments.json"), envText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "version-components");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-version.json")), versionText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "library-component.json")), cmpText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "environments.json")), envText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-view.json")), viewText);
        }
    }
}
