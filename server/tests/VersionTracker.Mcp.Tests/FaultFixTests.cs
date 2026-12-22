// Regression tests for reported faults in the MCP tools: a dependency cycle through stages and fields is refused but never blocks an unrelated edit of a file that already has one; a position held only by a user who cannot act is unstaffed.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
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
