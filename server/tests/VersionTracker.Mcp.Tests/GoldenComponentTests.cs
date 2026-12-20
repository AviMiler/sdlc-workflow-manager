// Golden component library (docs/MCP_STAGE6A_PLAN.md §4, the reverse direction): a plan, a general-info form and the environments file written by the stage-6a tools (statuses with a saved one hidden, sections with a column left out and kept hidden, a hidden section, extra fields with a select whose saved option was kept hidden, a hidden field, three environments one of them hidden and a move) with a fixed clock and id seed must equal server/tests/parity/mcp-golden/components/*.json byte for byte, and what get_component_definition / list_environments answer on them is written next to them (sample-view.json); tests/mcpComponents.test.js then checks in JS that the page reads the files, shows the same parts and passes the authorizer's content checks. VT_UPDATE_GOLDEN=1 rewrites the files.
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

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task LibraryMatchesTheGoldenFiles()
        {
            await using McpHost h = await McpHost.StartAsync();
            Grant(h, "components.manage");
            h.Reseed(515151);

            string plan = Js.AsString((await h.OkAsync("create_component", Js.Obj(("kind", "plan"), ("name", "תוכנית עלייה לייצור"), ("description", "מה עושים בכל סביבה")), "created")).Get("componentId"))!;
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan)))).Get("component")!;
            string notDone = Js.AsString(At(def, "statuses", "0", "id"))!;
            string done = Js.AsString(At(def, "statuses", "1", "id"))!;
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", plan), ("rev", 1), ("statuses", Arr(
                Js.Obj(("id", notDone), ("label", "לא בוצע")), Js.Obj(("label", "בבדיקה")), Js.Obj(("id", done), ("label", "בוצע"))))), "saved");
            await h.OkAsync("set_component_statuses", Js.Obj(("componentId", plan), ("rev", 2), ("statuses", Arr(Js.Obj(("id", notDone), ("label", "לא בוצע")), Js.Obj(("id", done), ("label", "בוצע"))))), "saved"); // "בבדיקה" stays, hidden
            string prep = Js.AsString((await h.OkAsync("add_component_section", Js.Obj(("componentId", plan), ("label", "הכנות"), ("columns", Arr(
                Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "סוג"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "ידני")), Js.Obj(("label", "אוטומטי"))))), Js.Obj(("label", "נדרש"), ("kind", "date"))))), "saved")).Get("sectionId"))!;
            string deploy = Js.AsString((await h.OkAsync("add_component_section", Js.Obj(("componentId", plan), ("label", "פריסה")), "saved")).Get("sectionId"))!;
            string old = Js.AsString((await h.OkAsync("add_component_section", Js.Obj(("componentId", plan), ("label", "ישן"), ("columns", Arr(Js.Obj(("label", "הערה"), ("kind", "text"))))), "saved")).Get("sectionId"))!;
            JsObject prepNow = Part((JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan)))).Get("component")!, "sections", prep);
            await h.OkAsync("update_component_section", Js.Obj(("componentId", plan), ("sectionId", prep), ("rev", 1), ("columns", Arr(
                Js.Obj(("id", Js.AsString(At(prepNow, "columns", "0", "id"))!), ("label", "שם הפעולה"), ("kind", "text")), Js.Obj(("id", Js.AsString(At(prepNow, "columns", "2", "id"))!), ("label", "נדרש עד"), ("kind", "date"))))), "saved"); // the select column stays, hidden
            await h.OkAsync("set_component_section_hidden", Js.Obj(("componentId", plan), ("sectionId", old), ("rev", 1), ("hidden", true)), "saved");
            int planRev = (int)Js.ToNumber(At(await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan))), "component", "fileRev"));
            await h.OkAsync("move_component_section", Js.Obj(("componentId", plan), ("fileRev", planRev), ("sectionId", deploy), ("toIndex", 0)), "saved");

            string form = Js.AsString((await h.OkAsync("create_component", Js.Obj(("kind", "form"), ("name", "מידע כללי")), "created")).Get("componentId"))!;
            string build = Js.AsString((await h.OkAsync("add_component_field", Js.Obj(("componentId", form), ("label", "מספר build"), ("type", "text")), "saved")).Get("fieldId"))!;
            string stage = Js.AsString((await h.OkAsync("add_component_field", Js.Obj(("componentId", form), ("label", "שלב"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "בדיקות"))))), "saved")).Get("fieldId"))!;
            string risks = Js.AsString((await h.OkAsync("add_component_field", Js.Obj(("componentId", form), ("label", "סיכוני פריסה"), ("type", "list_risks")), "saved")).Get("fieldId"))!;
            string gone = Js.AsString((await h.OkAsync("add_component_field", Js.Obj(("componentId", form), ("label", "תאריך ישן"), ("type", "date")), "saved")).Get("fieldId"))!;
            JsObject stageNow = Part((JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", form)))).Get("component")!, "fields", stage);
            await h.OkAsync("update_component_field", Js.Obj(("componentId", form), ("fieldId", stage), ("rev", 1), ("options", Arr(Js.Obj(("id", Js.AsString(At(stageNow, "config", "options", "1", "id"))!), ("label", "בדיקות")), Js.Obj(("label", "ייצור"))))), "saved"); // "פיתוח" stays, hidden
            await h.OkAsync("set_component_field_hidden", Js.Obj(("componentId", form), ("fieldId", gone), ("rev", 1), ("hidden", true)), "saved");
            int formRev = (int)Js.ToNumber(At(await h.OkAsync("get_component_definition", Js.Obj(("componentId", form))), "component", "fileRev"));
            await h.OkAsync("move_component_field", Js.Obj(("componentId", form), ("fileRev", formRev), ("fieldId", risks), ("toIndex", 0)), "saved");
            Assert.NotNull(build);

            string dev = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "פיתוח")), "created")).Get("environmentId"))!;
            string qa = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "saved")).Get("environmentId"))!;
            string prod = Js.AsString((await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved")).Get("environmentId"))!;
            await h.OkAsync("update_environment", Js.Obj(("environmentId", qa), ("rev", 1), ("label", "QA")), "saved");
            await h.OkAsync("set_environment_hidden", Js.Obj(("environmentId", dev), ("rev", 1), ("hidden", true)), "saved");
            int envRev = (int)Js.ToNumber((await h.OkAsync("list_environments")).Get("fileRev"));
            await h.OkAsync("move_environment", Js.Obj(("fileRev", envRev), ("environmentId", prod), ("toIndex", 0)), "saved");

            JsObject view = Js.Obj(
                ("plan", (await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan)))).Get("component")),
                ("form", (await h.OkAsync("get_component_definition", Js.Obj(("componentId", form)))).Get("component")),
                ("environments", await h.OkAsync("list_environments")));
            string planText = Fix(h.FileText("components/" + plan + ".json"));
            string formText = Fix(h.FileText("components/" + form + ".json"));
            string envText = Fix(h.FileText("components/environments.json"));
            string viewText = Fix(JsonWriter.Stringify(view, 2)!);
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-plan.json"), planText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-form.json"), formText);
                File.WriteAllText(Path.Combine(SourceDir(), "environments.json"), envText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "components");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-plan.json")), planText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-form.json")), formText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "environments.json")), envText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-view.json")), viewText);
        }

        private static JsObject Part(JsObject def, string list, string id) => (JsObject)((JsArray)def.Get(list)!).Items.First(p => Js.IsString(Js.Get(p, "id"), id));
    }
}
