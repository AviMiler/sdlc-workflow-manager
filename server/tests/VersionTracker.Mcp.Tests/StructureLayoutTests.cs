// The stage-4b tools that arrange the structure, against the real API over a temp folder (docs/MCP_STAGE4B_PLAN.md): hide / restore a stage and a field (values stay, warnings), move a stage and a field (inside a stage, to another stage with its value), duplicate a field and a stage (no origin, empty values, same performers, dependencies inside the copy), dry_run for every write tool, the authorizer with enforcement on, and editing a released version.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class StructureLayoutTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;

        private static async Task<string> AddStageAsync(Stage3World w, string title)
        {
            JsObject r = await w.H.OkAsync("add_version_stage", Args(w, ("title", title)), "saved");
            return Js.AsString(r.Get("stageId"))!;
        }

        [Fact]
        public async Task AFieldIsHiddenAndRestoredWithItsValue()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            await w.SetAsync("text", Js.Obj(("text", "MAIN")));
            JsObject Hide(string key, bool hidden, int rev = 1) => Args(w, ("fieldId", w.Id(key)), ("rev", rev), ("hidden", hidden));
            JsObject hidden = await h.OkAsync("set_version_field_hidden", Hide("text", true), "saved");
            Assert.Contains(Strings(hidden.Get("warnings")), x => x.Contains("holds a value"));
            Assert.True(Js.Truthy(StoredDef(w.Doc(), w.Id("text")).Get("hidden")));
            Assert.Equal("MAIN", Js.AsString(At(Stage3World.ItemOf(w.Doc(), w.Id("text")), "value", "data", "text")));
            await h.OkAsync("set_version_field_hidden", Hide("text", true, 2), "unchanged");
            JsObject page = (JsObject)(await h.OkAsync("get_version", Args(w))).Get("version")!;
            Assert.DoesNotContain(((JsArray)At(page, "stages", "0", "fields")!).Items, f => Js.IsString(Js.Get(f, "id"), w.Id("text")));
            Assert.True(Js.Truthy(Field(await StructureAsync(w), w.Id("text")).Get("hidden"))); // the structure tab still lists it
            await h.FailAsync("set_version_field_hidden", Hide("text", false, 1), "conflict");
            await h.OkAsync("set_version_field_hidden", Hide("text", false, 2), "saved");
            Assert.False(Js.Truthy(StoredDef(w.Doc(), w.Id("text")).Get("hidden")));
            // hiding the field a dependency waits for is allowed, and the broken dependency comes back as a warning
            JsObject task = await h.OkAsync("set_version_field_hidden", Hide("task", true), "saved");
            Assert.Contains(((JsArray)task.Get("warnings")!).Items, x => Js.IsString(Js.Get(x, "at"), "item:" + w.Id("gate") + ".def") && Js.IsString(Js.Get(x, "code"), "dependency"));
            await h.FailAsync("set_version_field_hidden", Args(w, ("fieldId", "itm_nope0001"), ("rev", 1), ("hidden", true)), "not-found");
            await h.FailAsync("set_version_field_hidden", Args(w, ("fieldId", w.Id("text")), ("hidden", true)), "invalid"); // no rev
        }

        [Fact]
        public async Task AStageIsHiddenAndRestored()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string second = await AddStageAsync(w, "שלב שני");
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            await w.SetAsync("text", Js.Obj(("text", "MAIN")));
            JsObject hid = await h.OkAsync("set_version_stage_hidden", Args(w, ("stageId", main), ("rev", 1), ("hidden", true)), "saved");
            Assert.Contains(Strings(hid.Get("warnings")), x => x.Contains("hold values"));
            JsObject page = (JsObject)(await h.OkAsync("get_version", Args(w))).Get("version")!;
            Assert.Equal(new[] { second }, ((JsArray)page.Get("stages")!).Items.Select(s => Js.AsString(Js.Get(s, "id"))!).ToArray());
            JsObject s = await StructureAsync(w);
            Assert.True(Js.Truthy(StageById(s, main).Get("hidden")));
            Assert.Equal(26, FieldIds(StageById(s, main)).Length); // the hidden stage's fields are listed too
            await h.OkAsync("set_version_stage_hidden", Args(w, ("stageId", main), ("rev", 2), ("hidden", false)), "saved");
            await h.FailAsync("set_version_stage_hidden", Args(w, ("stageId", main), ("rev", 2), ("hidden", true)), "conflict");
            await h.FailAsync("set_version_stage_hidden", Args(w, ("stageId", "stg_nope0001"), ("rev", 1), ("hidden", true)), "not-found");
            // a hidden stage cannot be a dependency of a new one
            await h.OkAsync("set_version_stage_hidden", Args(w, ("stageId", second), ("rev", 1), ("hidden", true)), "saved");
            await h.FailAsync("add_version_stage", Args(w, ("title", "x"), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", second), ("mode", "warn")) }))), "invalid");
        }

        [Fact]
        public async Task StagesAndFieldsAreMovedAndTheValueTravels()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string second = await AddStageAsync(w, "שלב שני");
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            JsObject first = await h.OkAsync("move_version_stage", Args(w, ("stageId", second), ("rev", 1), ("toIndex", 0)), "saved");
            Assert.Equal(new[] { second, main }, Strings(first.Get("order")));
            Assert.Equal(10, Js.ToNumber(At(StoredStage(w.Doc(), second), "def", "order")));
            Assert.Equal(20, Js.ToNumber(At(StoredStage(w.Doc(), main), "def", "order")));
            JsObject noop = await h.OkAsync("move_version_stage", Args(w, ("stageId", second), ("rev", 2), ("toIndex", 0)), "unchanged");
            Assert.Contains("already", Js.AsString(noop.Get("message"))!);
            await h.FailAsync("move_version_stage", Args(w, ("stageId", second), ("rev", 1), ("toIndex", 1)), "conflict");
            Assert.Equal(new[] { second, main }, ((JsArray)(await StructureAsync(w)).Get("stages")!).Items.Select(x => Js.AsString(Js.Get(x, "id"))!).ToArray());

            // a field with a value goes to the other stage, first position; its value stays
            await w.SetAsync("text", Js.Obj(("text", "MAIN")));
            JsObject to = await h.OkAsync("move_version_field", Args(w, ("fieldId", w.Id("text")), ("rev", 1), ("toStageId", second), ("toIndex", 0)), "saved");
            Assert.Equal(new[] { w.Id("text") }, Strings(to.Get("order")));
            JsObject s = await StructureAsync(w);
            Assert.Equal(new[] { w.Id("text") }, FieldIds(StageById(s, second)));
            Assert.DoesNotContain(w.Id("text"), FieldIds(StageById(s, main)));
            Assert.Equal("MAIN", Js.AsString(At(await w.FieldAsync("text"), "value", "data", "text")));
            await h.FailAsync("move_version_field", Args(w, ("fieldId", w.Id("text")), ("rev", 1), ("toStageId", main), ("toIndex", 0)), "conflict");
            await h.FailAsync("move_version_field", Args(w, ("fieldId", w.Id("text")), ("rev", 2), ("toStageId", "stg_nope0001"), ("toIndex", 0)), "not-found");
            // inside a stage
            JsObject inside = await h.OkAsync("move_version_field", Args(w, ("fieldId", w.Id("status")), ("rev", 1), ("toIndex", 0)), "saved");
            Assert.Equal(w.Id("status"), Strings(inside.Get("order"))[0]);
            await h.OkAsync("move_version_field", Args(w, ("fieldId", w.Id("status")), ("rev", 2), ("toIndex", 0)), "unchanged");
            await h.OkAsync("move_version_field", Args(w, ("fieldId", w.Id("status")), ("rev", 2), ("toIndex", 0), ("dry_run", true)), "unchanged");
        }

        [Fact]
        public async Task AFieldIsDuplicatedWithoutItsValueOrOrigin()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            await w.SetAsync("text", Js.Obj(("text", "MAIN")));
            JsObject r = await h.OkAsync("duplicate_version_field", Args(w, ("fieldId", w.Id("text"))), "saved");
            string copyId = Js.AsString(r.Get("fieldId"))!;
            JsObject copy = Stage3World.ItemOf(w.Doc(), copyId);
            Assert.Equal("ענף (עותק)", Js.AsString(At(copy, "def", "label")));
            Assert.Null(copy.Get("origin"));
            Assert.Equal(0, ((JsObject)At(copy, "value", "data")!).Count);
            Assert.Equal(1, Js.ToNumber(At(copy, "value", "rev")));
            Assert.Equal(new[] { "dev" }, Strings(At(copy, "access", "performers")));
            Assert.Equal("MAIN", Js.AsString(At(Stage3World.ItemOf(w.Doc(), w.Id("text")), "value", "data", "text")));
            string[] ids = FieldIds(MainStage(await StructureAsync(w)));
            Assert.Equal(copyId, ids[System.Array.IndexOf(ids, w.Id("text")) + 1]);
            Assert.Equal(ids, Strings(r.Get("order")));
            // a display-only field has neither access nor value; a field whose positions the settings hide can still be copied
            JsObject head = await h.OkAsync("duplicate_version_field", Args(w, ("fieldId", w.Id("head"))), "saved");
            Assert.Null(Stage3World.ItemOf(w.Doc(), Js.AsString(head.Get("fieldId"))!).Get("access"));
            JsObject doc = w.Doc();
            ((JsObject)Stage3World.ItemOf(doc, w.Id("task")).Get("access")!).Set("performers", Js.StringArray(new[] { "ops" }));
            h.WriteFile("versions/" + w.File, doc);
            await h.OkAsync("duplicate_version_field", Args(w, ("fieldId", w.Id("task"))), "saved");
            await h.FailAsync("duplicate_version_field", Args(w, ("fieldId", "itm_nope0001")), "not-found");
        }

        [Fact]
        public async Task AStageIsDuplicatedWithItsVisibleFields()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            await w.SetAsync("text", Js.Obj(("text", "MAIN")));
            JsObject r = await h.OkAsync("duplicate_version_stage", Args(w, ("stageId", main)), "saved");
            string copyId = Js.AsString(r.Get("stageId"))!;
            string[] copyFields = Strings(r.Get("fieldIds"));
            Assert.Equal(25, copyFields.Length); // the heading and the 24 visible fields; the hidden one is not copied
            JsObject copy = StoredStage(w.Doc(), copyId);
            Assert.Equal("מילוי (עותק)", Js.AsString(At(copy, "def", "title")));
            Assert.Null(copy.Get("origin"));
            JsObject s = await StructureAsync(w);
            Assert.Equal(new[] { main, copyId }, ((JsArray)s.Get("stages")!).Items.Select(x => Js.AsString(Js.Get(x, "id"))!).ToArray());
            Assert.Empty(((JsArray)s.Get("problems")!).Items);
            Assert.All(copyFields, id => Assert.Null(Stage3World.ItemOf(w.Doc(), id).Get("origin")));
            Assert.All(copyFields.Where(id => Stage3World.ItemOf(w.Doc(), id).Get("value") is not null), id => Assert.Equal(0, ((JsObject)At(Stage3World.ItemOf(w.Doc(), id), "value", "data")!).Count));
            // the dependency of "נעול עד קוד" follows the copy of its task
            JsObject copiedGate = copyFields.Select(id => Stage3World.ItemOf(w.Doc(), id)).First(i => Js.IsString(At(i, "def", "label"), "נעול עד קוד"));
            string copiedTask = copyFields.First(id => Js.IsString(At(Stage3World.ItemOf(w.Doc(), id), "def", "label"), "קוד"));
            Assert.Equal(copiedTask, Js.AsString(At(copiedGate, "def", "dependsOn", "0", "itemId")));
            await h.FailAsync("duplicate_version_stage", Args(w, ("stageId", "stg_nope0001")), "not-found");
        }

        [Fact]
        public async Task EveryWriteToolHonoursDryRun()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string second = await AddStageAsync(w, "שלב שני");
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            string before = w.Text();
            (string, JsObject)[] calls =
            {
                ("add_version_stage", Args(w, ("title", "x"))),
                ("update_version_stage", Args(w, ("stageId", second), ("rev", 1), ("title", "y"))),
                ("set_version_stage_hidden", Args(w, ("stageId", second), ("rev", 1), ("hidden", true))),
                ("move_version_stage", Args(w, ("stageId", second), ("rev", 1), ("toIndex", 0))),
                ("duplicate_version_stage", Args(w, ("stageId", main))),
                ("add_version_field", Args(w, ("stageId", second), ("type", "text"), ("label", "n"), ("performers", Js.StringArray(new[] { "dev" })))),
                ("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("label", "m"))),
                ("set_version_field_hidden", Args(w, ("fieldId", w.Id("text")), ("rev", 1), ("hidden", true))),
                ("move_version_field", Args(w, ("fieldId", w.Id("text")), ("rev", 1), ("toStageId", second), ("toIndex", 0))),
                ("duplicate_version_field", Args(w, ("fieldId", w.Id("text"))))
            };
            foreach ((string tool, JsObject args) in calls)
            {
                args.Set("dry_run", true);
                JsObject r = await h.OkAsync(tool, args, "dry-run");
                Assert.NotNull(r.Get("dirty"));
                Assert.Equal(before, w.Text());
            }
        }

        [Fact]
        public async Task TheAuthorizerDecidesWhoMayEditTheStructure()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            Grant(h, "version.view", "version.meta.edit");
            string before = w.Text();
            JsObject refused = await h.FailAsync("add_version_stage", Args(w, ("title", "x")), "forbidden");
            Assert.NotNull(refused.Get("verdict"));
            await h.FailAsync("add_version_field", Args(w, ("stageId", main), ("type", "text"), ("label", "n"), ("performers", Js.StringArray(new[] { "dev" }))), "forbidden");
            await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("label", "m")), "forbidden");
            await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("accessRev", 1), ("performers", "all")), "forbidden");
            await h.FailAsync("set_version_field_hidden", Args(w, ("fieldId", w.Id("text")), ("rev", 1), ("hidden", true)), "forbidden");
            await h.FailAsync("duplicate_version_stage", Args(w, ("stageId", main)), "forbidden");
            await h.FailAsync("add_version_stage", Args(w, ("title", "x"), ("dry_run", true)), "forbidden"); // the dry run asks the same authorizer
            Assert.Equal(before, w.Text());
            Grant(h, "version.view", "version.structure.edit");
            await h.OkAsync("add_version_stage", Args(w, ("title", "x")), "saved");
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("accessRev", 1), ("performers", "all")), "saved");
            h.ActAs(Eli);
            await h.FailAsync("add_version_stage", Args(w, ("title", "y")), "forbidden"); // the grant is Dana's
        }

        [Fact]
        public async Task AReleasedVersionStillTakesStructureEdits()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            await h.OkAsync("release_version", Args(w, ("confirm", true)), "saved");
            JsObject r = await h.OkAsync("add_version_stage", Args(w, ("title", "אחרי השחרור")), "saved");
            Assert.NotNull(r.Get("stageId"));
            string stageId = Js.AsString(r.Get("stageId"))!;
            JsObject field = await h.OkAsync("add_version_field", Args(w, ("stageId", stageId), ("type", "text"), ("label", "נוסף"), ("performers", Js.StringArray(new[] { "qa" }))), "saved");
            Assert.NotNull(field.Get("fieldId"));
        }
    }
}
