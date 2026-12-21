// Golden templates (docs/MCP_PLAN.md §9, the reverse direction): templates built through create_template with a fixed clock and id seed must equal server/tests/parity/mcp-golden/<name>.json byte for byte; tests/mcpTemplates.test.js then checks in JS that the page reads them (schema, performers, configs, version creation, the builder). VT_UPDATE_GOLDEN=1 rewrites the files.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class GoldenTemplateTests
    {
        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        /// <summary>One stage per group of the catalog with a field of every one of the 25 types (valid configs, performers where needed).</summary>
        public static JsObject AllTypesRequest()
        {
            var configs = new Dictionary<string, JsObject>
            {
                ["checklist"] = Js.Obj(("entries", Arr(Js.Obj(("label", "גיבוי")), Js.Obj(("label", "ניטור"))))),
                ["number"] = Js.Obj(("min", 0), ("max", 10), ("unit", "%")),
                ["select"] = Js.Obj(("options", Arr(Js.Obj(("label", "כן")), Js.Obj(("label", "לא")))), ("doneOptions", Js.StringArray(new[] { "כן" }))),
                ["multiselect"] = Js.Obj(("options", Arr(Js.Obj(("label", "א")), Js.Obj(("label", "ב"))))),
                ["list_table"] = Js.Obj(("columns", Arr(Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "מצב"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "פתוח")), Js.Obj(("label", "סגור")))))))),
                ["heading"] = Js.Obj(("text", "כותרת")),
                ["info"] = Js.Obj(("text", "הנחיה"), ("tone", "warning")),
                ["text"] = Js.Obj(("pattern", "^[A-Z]{2}-[0-9]+$"))
            };
            var stages = new JsArray();
            int n = 0;
            foreach (IGrouping<string, FieldType> group in FieldTypeCatalog.Types.GroupBy(t => t.Group))
            {
                var fields = new JsArray();
                foreach (FieldType t in group)
                {
                    JsObject f = Js.Obj(("key", "f_" + t.Id), ("type", t.Id), ("label", t.Label));
                    if (configs.TryGetValue(t.Id, out JsObject? cfg)) f.Set("config", cfg);
                    if (!t.DisplayOnly) f.Set("performers", t.Id == "gonogo" ? Js.StringArray(new[] { "qa", "dev" }) : (JsValue)(n++ % 2 == 0 ? new JsString("all") : Js.StringArray(new[] { "dev" })));
                    fields.Add(f);
                }
                stages.Add(Js.Obj(("key", "s" + stages.Count), ("title", group.Key), ("fields", fields)));
            }
            return Js.Obj(("name", "כל סוגי השדות"), ("description", "תבנית שנבנתה דרך שרת ה-MCP עם כל 25 הסוגים"), ("stages", stages));
        }

        public static IEnumerable<object[]> Cases => new[] { new object[] { "sample-release" }, new object[] { "all-types" } };

        private static JsObject RequestOf(string name) => name == "all-types" ? AllTypesRequest() : TemplateToolTests.SampleRequest();

        private static string SourceDir()
        {
            string? dir = AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "VersionTracker.sln"))) dir = Path.GetDirectoryName(dir);
            return Path.Combine(dir ?? throw new InvalidOperationException("server folder not found"), "tests", "parity", "mcp-golden");
        }

        [Theory]
        [MemberData(nameof(Cases))]
        public async Task CreatedTemplateMatchesTheGoldenFile(string name)
        {
            await using McpHost h = await McpHost.StartAsync(seed: name == "all-types" ? 2 : 1);
            JsObject r = await h.OkAsync("create_template", RequestOf(name), "created");
            string text = h.FileText("templates/" + Js.AsString(r.Get("templateId")) + ".json");
            if (Environment.GetEnvironmentVariable("VT_UPDATE_GOLDEN") == "1")
            {
                Directory.CreateDirectory(SourceDir());
                File.WriteAllText(Path.Combine(SourceDir(), name + ".json"), text);
                return;
            }
            string golden = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "parity", "mcp-golden", name + ".json"));
            Assert.Equal(golden, text);
            Assert.Empty(((JsArray)(await h.OkAsync("get_template", Js.Obj(("templateId", r.Get("templateId"))))).Get("warnings")!).Items);
        }
    }
}
