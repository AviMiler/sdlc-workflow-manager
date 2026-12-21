// The permanent delete tools against the real API over a temp folder: confirm and dry_run, the dry_run stamp of a deletion that takes content with it, rev conflicts, removal of the element and what pointed at it, refusal while in use, and the server's permission.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class DeleteToolTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;

        private static bool HasItem(JsObject doc, string id) =>
            ((JsArray)doc.Get("stages")!).Items.SelectMany(s => ((JsArray)Js.Get(s, "items")!).Items).Any(i => Js.IsString(Js.Get(i, "id"), id));

        [Fact]
        public async Task AVersionFieldNeedsConfirmAndTheStampOfTheDryRun()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string field = w.Id("textarea");
            string before = w.Text();
            await h.FailAsync("delete_version_field", Args(w, ("fieldId", field)), "invalid"); // no confirm
            JsObject dry = await h.OkAsync("delete_version_field", Args(w, ("fieldId", field), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());
            await h.FailAsync("delete_version_field", Args(w, ("fieldId", field), ("confirm", true)), "invalid"); // no stamp
            h.ActAs(Eli);
            await w.SetAsync("textarea", Js.Obj(("text", "נכתב אחרי הבדיקה")));
            h.ActAs(Dana);
            await h.FailAsync("delete_version_field", Args(w, ("fieldId", field), ("confirm", true), ("stamp", dry.Get("stamp"))), "conflict");
            Assert.True(HasItem(w.Doc(), field));
            JsObject again = await h.OkAsync("delete_version_field", Args(w, ("fieldId", field), ("dry_run", true)), "dry-run");
            await h.OkAsync("delete_version_field", Args(w, ("fieldId", field), ("confirm", true), ("stamp", again.Get("stamp"))), "saved");
            Assert.False(HasItem(w.Doc(), field));
        }

        [Fact]
        public async Task AListRowAnOptionAndAStageAreDeletedForGood()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject added = await h.OkAsync("add_list_row", Args(w, ("fieldId", w.Id("tasks")), ("data", Js.Obj(("title", "משימה")))), "saved");
            string row = Js.AsString(added.Get("rowId"))!;
            await h.FailAsync("delete_list_row", Args(w, ("fieldId", w.Id("tasks")), ("rowId", row), ("rev", 7), ("confirm", true)), "conflict");
            await h.OkAsync("delete_list_row", Args(w, ("fieldId", w.Id("tasks")), ("rowId", row), ("rev", added.Get("rev")), ("confirm", true)), "saved");
            Assert.DoesNotContain(row, w.Text());

            h.ActAs(Dana);
            string option = await w.OptionAsync("select", "ייצור");
            JsValue defRev = Field(await StructureAsync(w), w.Id("select")).Get("defRev")!;
            await h.OkAsync("delete_version_field_part", Args(w, ("fieldId", w.Id("select")), ("partId", option), ("defRev", defRev), ("confirm", true)), "saved");
            Assert.DoesNotContain(option, JsonWriter.Stringify(At(Stage3World.ItemOf(w.Doc(), w.Id("select")), "def", "config")));

            string stageId = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            JsObject dry = await h.OkAsync("delete_version_stage", Args(w, ("stageId", stageId), ("dry_run", true)), "dry-run");
            await h.OkAsync("delete_version_stage", Args(w, ("stageId", stageId), ("confirm", true), ("stamp", dry.Get("stamp"))), "saved");
            Assert.Empty(((JsArray)w.Doc().Get("stages")!).Items);
        }

        [Fact]
        public async Task SideListsScreensAndTeamEntriesAreDeleted()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject list = await h.OkAsync("add_side_list", Args(w, ("name", "צד"), ("type", "list_text")), "saved");
            string listId = Js.AsString(list.Get("listId"))!;
            JsObject row = await h.OkAsync("add_side_list_row", Args(w, ("listId", listId), ("data", Js.Obj(("text", "א")))), "saved");
            await h.OkAsync("delete_side_list_row", Args(w, ("listId", listId), ("rowId", row.Get("rowId")), ("rev", row.Get("rev")), ("confirm", true)), "saved");
            JsObject dry = await h.OkAsync("delete_side_list", Args(w, ("listId", listId), ("dry_run", true)), "dry-run");
            await h.OkAsync("delete_side_list", Args(w, ("listId", listId), ("confirm", true), ("stamp", dry.Get("stamp"))), "saved");
            Assert.DoesNotContain(listId, w.Text());

            JsObject screen = await h.OkAsync("add_linked_screen", Args(w, ("name", "מסך"), ("url", "https://example.org/a")), "saved");
            await h.OkAsync("delete_linked_screen", Args(w, ("screenId", screen.Get("screenId")), ("rev", screen.Get("rev")), ("confirm", true)), "saved");
            Assert.DoesNotContain("example.org", w.Text());

            await h.OkAsync("delete_team_assignment", Args(w, ("positionId", "dev"), ("userId", Eli), ("confirm", true)), "saved");
            await h.OkAsync("delete_team_assignment", Args(w, ("positionId", "dev"), ("userId", Eli), ("confirm", true)), "unchanged");
            Assert.False(Js.Truthy(At(w.Doc(), "team", "dev:" + Eli)));
        }

        [Fact]
        public async Task WhatIsInUseIsRefusedAndDeletedOnceFree()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject template = h.ReadFile("templates/" + w.TemplateId + ".json");
            JsObject refused = await h.FailAsync("delete_template", Js.Obj(("templateId", w.TemplateId), ("templateRev", template.Get("rev")), ("confirm", true)), "forbidden");
            Assert.Equal("in-use", Js.AsString(At(refused, "verdict", "reason")));
            Assert.True(h.Exists("templates/" + w.TemplateId + ".json"));
            JsValue revs = At(await h.OkAsync("get_settings"), "revs", "systems")!;
            JsObject system = await h.FailAsync("delete_system", Js.Obj(("systemId", Stage3World.Product), ("rev", revs), ("confirm", true)), "forbidden");
            Assert.Equal("in-use", Js.AsString(At(system, "verdict", "reason")));

            System.IO.File.Delete(System.IO.Path.Combine(h.Data, "versions", w.File));
            await h.OkAsync("delete_system", Js.Obj(("systemId", Stage3World.Product), ("rev", revs), ("confirm", true)), "saved");
            Assert.Empty(((JsArray)At(h.ReadFile("config/settings.json"), "products", "list")!).Items);
            Assert.False(Js.Truthy(At(h.ReadFile("config/settings.json"), "owners", Stage3World.Product + ":" + Dana)));
            await h.OkAsync("delete_template", Js.Obj(("templateId", w.TemplateId), ("templateRev", template.Get("rev")), ("dry_run", true)), "dry-run");
            await h.OkAsync("delete_template", Js.Obj(("templateId", w.TemplateId), ("templateRev", template.Get("rev")), ("confirm", true)), "saved");
            Assert.False(h.Exists("templates/" + w.TemplateId + ".json"));
        }

        [Fact]
        public async Task AComponentItsBlockAndAVersionsComponentAreDeleted()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject made = await h.OkAsync("create_component", Js.Obj(("name", "רכיב")), "created");
            string id = Js.AsString(made.Get("componentId"))!;
            JsObject block = await h.OkAsync("add_component_block", Js.Obj(("componentId", id), ("type", "table"), ("columns", new JsArray(new JsValue[] { Js.Obj(("label", "א"), ("kind", "text")), Js.Obj(("label", "ב"), ("kind", "text")) }))), "saved");
            string blockId = Js.AsString(block.Get("blockId"))!;
            string column = Js.AsString(At(h.ReadFile("components/" + id + ".json"), "blocks", blockId, "config", "columns", "1", "id"))!;
            JsObject part = await h.OkAsync("delete_component_part", Js.Obj(("componentId", id), ("blockId", blockId), ("partId", column), ("rev", block.Get("rev")), ("confirm", true)), "saved");
            Assert.DoesNotContain(column, JsonWriter.Stringify(At(h.ReadFile("components/" + id + ".json"), "blocks", blockId, "config")));

            await h.OkAsync("add_version_component", Args(w, ("componentId", id), ("rev", JsNull.Instance)), "saved");
            JsValue fileRev = h.ReadFile("components/" + id + ".json").Get("rev")!;
            await h.FailAsync("delete_component", Js.Obj(("componentId", id), ("fileRev", fileRev), ("confirm", true)), "forbidden");
            JsObject dry = await h.OkAsync("delete_version_component", Args(w, ("componentId", id), ("dry_run", true)), "dry-run");
            await h.OkAsync("delete_version_component", Args(w, ("componentId", id), ("confirm", true), ("stamp", dry.Get("stamp"))), "saved");
            JsValue blockRev = At(h.ReadFile("components/" + id + ".json"), "blocks", blockId, "rev")!;
            await h.OkAsync("delete_component_block", Js.Obj(("componentId", id), ("blockId", blockId), ("rev", blockRev), ("confirm", true)), "saved");
            await h.OkAsync("delete_component", Js.Obj(("componentId", id), ("fileRev", h.ReadFile("components/" + id + ".json").Get("rev")), ("confirm", true)), "saved");
            Assert.False(h.Exists("components/" + id + ".json"));
        }

        [Fact]
        public async Task TheServerDecidesWhoMayDelete()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            Grant(h, "version.screens.edit");
            string before = w.Text();
            JsObject refused = await h.FailAsync("delete_version_field", Args(w, ("fieldId", w.Id("textarea")), ("dry_run", true)), "forbidden");
            Assert.NotNull(refused.Get("verdict"));
            Assert.Equal(before, w.Text());
        }
    }
}
