// Regression tests for reported faults in the MCP tools: a dependency cycle through stages and fields is refused but never blocks an unrelated edit of a file that already has one; a position held only by a user who cannot act is unstaffed.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class FaultFixTests
    {
        private const string Dana = Stage3World.Dana;

        private static JsArray Deps(string key, string id) => new JsArray(new JsValue[] { Js.Obj((key, id), ("mode", "block")) });

        [Fact]
        public async Task ADependencyCycleThroughAStageAndAFieldIsRefusedButAnOldOneDoesNotBlockOtherEdits()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            string later = Js.AsString((await h.OkAsync("add_version_stage", Args(w, ("title", "אחרי"), ("dependsOn", Deps("stageId", main))), "saved")).Get("stageId"))!;
            string after = Js.AsString((await h.OkAsync("add_version_field", Args(w, ("stageId", later), ("type", "text"), ("label", "אחר כך"), ("performers", "all")), "saved")).Get("fieldId"))!;

            string before = w.Text();
            await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("task")), ("defRev", 1), ("dependsOn", Deps("itemId", after))), "invalid");
            Assert.Equal(before, w.Text());
            JsObject candidates = (JsObject)(await StructureAsync(w, w.Id("task"))).Get("dependencyCandidates")!;
            Assert.DoesNotContain(((JsArray)candidates.Get("candidates")!).Items, c => Js.IsString(Js.Get(c, "id"), after));

            // a file that already has the cycle stays editable
            JsObject doc = w.Doc();
            ((JsObject)Stage3World.ItemOf(doc, w.Id("task")).Get("def")!).Set("dependsOn", Deps("itemId", after));
            h.WriteFile("versions/" + w.File, doc);
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("task")), ("defRev", 1), ("label", "קוד מעודכן")), "saved");
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        [Fact]
        public async Task VersionEditsThatWouldCloseAMixedCycleAreRefusedAndAFileThatHasOneCanStillBeFixed()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string main = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            string task = w.Id("task");

            async Task<string> Stage(string title) => Js.AsString((await h.OkAsync("add_version_stage", Args(w, ("title", title)), "saved")).Get("stageId"))!;
            async Task<string> Field(string stage, string label, string requirement, bool waits)
            {
                JsObject args = Args(w, ("stageId", stage), ("type", "text"), ("label", label), ("performers", "all"), ("requirement", requirement));
                if (waits) args.Set("dependsOn", Deps("itemId", task));
                return Js.AsString((await h.OkAsync("add_version_field", args, "saved")).Get("fieldId"))!;
            }

            string later = await Stage("אחרי");
            await Field(later, "שער", "block", false);
            string third = await Stage("שלישי");
            string waiter = await Field(third, "ממתין", "block", true);
            string optional = await Field(later, "רשות", "optional", true);
            string hidden = await Field(later, "מוסתר", "optional", true);
            await h.OkAsync("set_version_field_hidden", Args(w, ("fieldId", hidden), ("rev", 1), ("hidden", true)), "saved");
            await h.OkAsync("update_version_field", Args(w, ("fieldId", hidden), ("defRev", 2), ("requirement", "block")), "saved"); // hidden: nothing waits for it
            await h.OkAsync("update_version_stage", Args(w, ("stageId", main), ("rev", 1), ("dependsOn", Deps("stageId", later))), "saved");

            string before = w.Text();
            foreach ((string tool, JsObject args) in new[]
            {
                ("move_version_field", Args(w, ("fieldId", waiter), ("rev", 1), ("toStageId", later), ("toIndex", 0))),
                ("move_version_field", Args(w, ("fieldId", waiter), ("rev", 1), ("toStageId", later), ("toIndex", 0), ("dry_run", true))),
                ("update_version_field", Args(w, ("fieldId", optional), ("defRev", 1), ("requirement", "warn"))),
                ("set_version_field_hidden", Args(w, ("fieldId", hidden), ("rev", 3), ("hidden", false))),
            })
            {
                JsObject refused = await h.FailAsync(tool, args, "invalid");
                Assert.Contains(((JsArray)refused.Get("problems")!).Items, p => Js.IsString(Js.Get(p, "code"), DependencyCycles.Deadlock));
                Assert.Equal(before, w.Text());
            }

            // a file that already has the cycle: unrelated edits and the fix are allowed
            JsObject doc = w.Doc();
            JsObject waiting = (JsObject)Stage3World.ItemOf(doc, waiter);
            Assert.True(((JsArray)StoredStage(doc, third).Get("items")!).Items.Remove(waiting));
            ((JsArray)StoredStage(doc, later).Get("items")!).Add(waiting);
            ((JsObject)waiting.Get("def")!).Set("stageId", later);
            h.WriteFile("versions/" + w.File, doc);
            await h.OkAsync("update_version_field", Args(w, ("fieldId", waiter), ("defRev", 1), ("label", "ממתין מעודכן")), "saved");
            await h.OkAsync("move_version_field", Args(w, ("fieldId", waiter), ("rev", 2), ("toStageId", third), ("toIndex", 0)), "saved");
        }

        [Fact]
        public async Task TemplateEditsThatWouldCloseAMixedCycleAreRefused()
        {
            await using McpHost h = await McpHost.StartAsync();
            JsObject One(string key, string requirement, string? waitsFor = null)
            {
                JsObject f = Js.Obj(("key", key), ("type", "text"), ("label", key), ("performers", "all"), ("requirement", requirement));
                if (waitsFor is not null) f.Set("dependsOn", Arr(Js.Obj(("field", waitsFor), ("mode", "block"))));
                return f;
            }
            JsObject later = Js.Obj(("key", "later"), ("title", "אחרי"), ("fields", Arr(One("gate", "block"), One("opt", "optional", "first"))));
            JsObject first = Js.Obj(("key", "main"), ("title", "ראשון"), ("dependsOn", Arr(Js.Obj(("stage", "later"), ("mode", "block")))), ("fields", Arr(One("first", "block"))));
            JsObject third = Js.Obj(("key", "third"), ("title", "שלישי"), ("fields", Arr(One("waiter", "block", "first"))));
            JsObject created = await h.OkAsync("create_template", Js.Obj(("name", "מעגלים"), ("stages", Arr(later, first, third))), "created");
            string id = Js.AsString(created.Get("templateId"))!;
            string Key(string kind, string key) => Js.AsString(Js.Get(Js.Get(created.Get("keys"), kind), key))!;
            async Task<double> Rev() => Js.ToNumber(Js.Get((await h.OkAsync("get_template", Js.Obj(("templateId", id)))).Get("template"), "templateRev"));

            await h.FailAsync("move_field", Js.Obj(("templateId", id), ("templateRev", await Rev()), ("fieldId", Key("fields", "waiter")), ("toStageId", Key("stages", "later")), ("toIndex", 0)), "invalid");
            JsObject r = await h.FailAsync("update_field", Js.Obj(("templateId", id), ("fieldId", Key("fields", "opt")), ("defRev", 1), ("requirement", "block")), "invalid");
            Assert.Equal(DependencyCycles.Deadlock, Js.AsString(Js.Get(((JsArray)r.Get("problems")!)[0], "code")));
            await h.OkAsync("update_field", Js.Obj(("templateId", id), ("fieldId", Key("fields", "opt")), ("defRev", 1), ("label", "רשות")), "saved");
        }

        [Fact]
        public async Task APositionHeldOnlyByAUserWhoIsNotActiveIsUnstaffed()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject doc = w.Doc();
            doc.Set("team", Js.Obj(("dev:" + Stage3World.Pend, ElementModel.NewElement(Js.Obj(("hidden", false)), McpHost.Dana, McpHost.T0))));
            h.WriteFile("versions/" + w.File, doc);
            JsObject structure = await StructureAsync(w);
            Assert.Contains("dev", Strings(structure.Get("unstaffedPositions")));
            // every read that lists the position as unstaffed also says its fields wait for it
            Assert.Contains("dev", Strings(Field(structure, w.Id("task")).Get("waitingForStaffing")));
            JsObject version = (JsObject)(await h.OkAsync("get_version", Args(w))).Get("version")!;
            JsValue task = ((JsArray)version.Get("stages")!).Items.SelectMany(s => ((JsArray)Js.Get(s, "fields")!).Items).First(f => Js.IsString(Js.Get(f, "id"), w.Id("task")));
            Assert.Contains("dev", Strings(Js.Get(Js.Get(task, "state"), "waitingForStaffing")));
            Assert.Contains("dev", Strings(Js.Get((await w.FieldAsync("task")).Get("state"), "waitingForStaffing")));
            JsObject listed = (JsObject)((JsArray)(await h.OkAsync("list_versions", new JsObject())).Get("versions")!).Items.First(v => Js.IsString(Js.Get(v, "file"), w.File));
            Assert.Contains(((JsArray)listed.Get("unstaffedPositions")!).Items, p => Js.IsString(p, "dev") || Js.IsString(Js.Get(p, "id"), "dev") || Js.IsString(Js.Get(p, "positionId"), "dev"));
        }
    }
}
