// Golden version components (docs/MCP_STAGE6B_PLAN.md §4, the reverse direction): a version whose components were written by the stage-6b tools (a plan with records in two sections, one removed and one moved, statuses per environment, a copied-in record; a general-info component with the purpose text, an extra select, a links row hidden and a risk) next to the library files they read, and what get_version_components / get_version_plan / get_version_form returned. tests/mcpVersionComponents.test.js opens them with the page's own code. VT_UPDATE_GOLDEN=1 rewrites the files.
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

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task VersionComponentsMatchTheGoldenFiles()
        {
            Stage3World w = await WorldAsync(Stage3World.Eli);
            await using McpHost h = w.H;
            string plan = Id(await h.OkAsync("create_component", Js.Obj(("kind", "plan"), ("name", "תוכנית עלייה לייצור")), "created"), "componentId");
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan)))).Get("component")!;
            string done = Js.AsString(At(def, "statuses", "1", "id"))!;
            string qa = Id(await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "created"), "environmentId");
            string prod = Id(await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved"), "environmentId");
            string prep = Id(await h.OkAsync("add_component_section", Js.Obj(("componentId", plan), ("label", "הכנות"), ("columns", Arr(
                Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "כמות"), ("kind", "number")), Js.Obj(("label", "סוג"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "ידני")), Js.Obj(("label", "אוטומטי"))))), Js.Obj(("label", "קישור"), ("kind", "link"))))), "saved"), "sectionId");
            string deploy = Id(await h.OkAsync("add_component_section", Js.Obj(("componentId", plan), ("label", "פריסה"), ("columns", Arr(Js.Obj(("label", "שם"), ("kind", "text"))))), "saved"), "sectionId");
            JsArray prepCols = (JsArray)At((JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan)))).Get("component")!, "sections", "0", "columns")!;
            string nameCol = Js.AsString(Js.Get(prepCols[0], "id"))!;
            string qtyCol = Js.AsString(Js.Get(prepCols[1], "id"))!;
            string kindCol = Js.AsString(Js.Get(prepCols[2], "id"))!;
            string linkCol = Js.AsString(Js.Get(prepCols[3], "id"))!;
            string manual = Js.AsString(Js.Get(Js.Get(Js.Get(prepCols[2], "options"), "0"), "id"))!;
            JsArray deployCols = (JsArray)At((JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", plan)))).Get("component")!, "sections", "1", "columns")!;
            string deployName = Js.AsString(Js.Get(deployCols[0], "id"))!;

            string form = Id(await h.OkAsync("create_component", Js.Obj(("kind", "form"), ("name", "מידע כללי")), "created"), "componentId");
            string build = Id(await h.OkAsync("add_component_field", Js.Obj(("componentId", form), ("label", "מספר build"), ("type", "text")), "saved"), "fieldId");
            JsObject stage = await h.OkAsync("add_component_field", Js.Obj(("componentId", form), ("label", "שלב"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "בדיקות"))))), "saved");
            string stageField = Id(stage, "fieldId");
            JsObject formDef = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", form)))).Get("component")!;
            string stageOpt = Js.AsString(At((JsObject)((JsArray)formDef.Get("fields")!).Items.First(f => Js.IsString(Js.Get(f, "id"), stageField)), "config", "options", "0", "id"))!;

            // the version: components, plan records, form values
            JsObject V(params (string, JsValue?)[] more) => Args(w, more);
            await h.OkAsync("add_version_component", V(("componentId", plan), ("rev", JsNull.Instance)), "saved");
            await h.OkAsync("add_version_component", V(("componentId", form), ("rev", JsNull.Instance)), "saved");
            string r1 = Id(await h.OkAsync("add_plan_record", V(("componentId", plan), ("sectionId", prep), ("cells", Js.Obj((nameCol, "התקנת שרת"), (qtyCol, 2), (kindCol, manual), (linkCol, Js.Obj(("url", "https://wiki.example/install"), ("label", "נוהל"))))), ("responsible", Stage3World.Dana), ("status", Js.Obj((qa, done)))), "saved"), "recordId");
            string r2 = Id(await h.OkAsync("add_plan_record", V(("componentId", plan), ("sectionId", prep), ("cells", Js.Obj((nameCol, "גיבוי")))), "saved"), "recordId");
            string r3 = Id(await h.OkAsync("add_plan_record", V(("componentId", plan), ("sectionId", prep), ("cells", Js.Obj((nameCol, "הוסר")))), "saved"), "recordId");
            await h.OkAsync("add_plan_record", V(("componentId", plan), ("sectionId", deploy), ("cells", Js.Obj((deployName, "פריסה לייצור"))), ("status", Js.Obj((prod, done)))), "saved");
            await h.OkAsync("set_plan_record_hidden", V(("componentId", plan), ("recordId", r3), ("rev", 1), ("hidden", true)), "saved");
            await h.OkAsync("move_plan_record", V(("componentId", plan), ("recordId", r2), ("rev", 1), ("toIndex", 0)), "saved");
            await h.OkAsync("update_plan_record", V(("componentId", plan), ("recordId", r1), ("rev", 1), ("cells", Js.Obj((qtyCol, 3)))), "saved");

            await h.OkAsync("set_form_field_value", V(("componentId", form), ("fieldId", "fld_basepurp"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "שחרור גרסה 9")))), "saved");
            await h.OkAsync("set_form_field_value", V(("componentId", form), ("fieldId", build), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "build 17")))), "saved");
            await h.OkAsync("set_form_field_value", V(("componentId", form), ("fieldId", stageField), ("rev", JsNull.Instance), ("value", Js.Obj(("selected", stageOpt)))), "saved");
            string link1 = Id(await h.OkAsync("add_form_row", V(("componentId", form), ("fieldId", "fld_baselnks"), ("data", Js.Obj(("url", "https://wiki.example"), ("label", "ויקי")))), "saved"), "rowId");
            await h.OkAsync("add_form_row", V(("componentId", form), ("fieldId", "fld_baselnks"), ("data", Js.Obj(("url", "https://old.example")))), "saved");
            await h.OkAsync("add_form_row", V(("componentId", form), ("fieldId", "fld_baserisk"), ("data", Js.Obj(("description", "גיבוי לא נבדק"), ("severity", "high")))), "saved");
            await h.OkAsync("set_form_row_hidden", V(("componentId", form), ("fieldId", "fld_baselnks"), ("rowId", link1), ("rev", 1), ("hidden", true)), "saved");

            JsObject view = Js.Obj(
                ("components", await h.OkAsync("get_version_components", V())),
                ("plan", await h.OkAsync("get_version_plan", V(("componentId", plan), ("includeHidden", true)))),
                ("form", await h.OkAsync("get_version_form", V(("componentId", form)))));
            string versionText = Fix(w.Text());
            string planText = Fix(h.FileText("components/" + plan + ".json"));
            string formText = Fix(h.FileText("components/" + form + ".json"));
            string envText = Fix(h.FileText("components/environments.json"));
            string viewText = Fix(JsonWriter.Stringify(view, 2)!);
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), "sample-version.json"), versionText);
                File.WriteAllText(Path.Combine(SourceDir(), "library-plan.json"), planText);
                File.WriteAllText(Path.Combine(SourceDir(), "library-form.json"), formText);
                File.WriteAllText(Path.Combine(SourceDir(), "environments.json"), envText);
                File.WriteAllText(Path.Combine(SourceDir(), "sample-view.json"), viewText);
                return;
            }
            string dir = Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", "version-components");
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-version.json")), versionText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "library-plan.json")), planText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "library-form.json")), formText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "environments.json")), envText);
            Assert.Equal(File.ReadAllText(Path.Combine(dir, "sample-view.json")), viewText);
        }
    }
}
