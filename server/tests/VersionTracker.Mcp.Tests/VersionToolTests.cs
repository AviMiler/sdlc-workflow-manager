// The stage-1B read tools against the real API over a temp folder: list_versions (computed health / stage / progress, filters, "mine" by enforcement, unreadable files as warnings), get_version (per-field state, dependencies, team, never another user's personal side list, no national id), get_my_tasks (the screen's entries and scope), list_archive and get_archived_version (snapshot components).
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class VersionToolTests
    {
        private const string V1 = "prd_aaaa0001__1.0__ab12.json";
        private const string V2 = "prd_aaaa0001__2.0__cd34.json";

        private static JsObject El(JsObject content) => ElementModel.NewElement(content, McpHost.Dana, McpHost.T0);

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static JsObject Item(string id, string type, string label, string requirement, JsValue performers, JsObject? value = null, JsObject? config = null) => Js.Obj(
            ("id", id), ("origin", Js.Obj(("templateItemId", id))),
            ("def", El(Js.Obj(("type", type), ("label", label), ("help", ""), ("requirement", requirement), ("allowNA", false), ("dependsOn", new JsArray()), ("order", 10), ("config", config ?? new JsObject()), ("hidden", false)))),
            ("access", El(Js.Obj(("performers", performers)))),
            ("value", El(value ?? Js.Obj(("data", new JsObject()), ("na", JsNull.Instance)))));

        private static JsObject Stage(string id, string title, double order, JsArray items, bool hidden = false, JsArray? dependsOn = null) => Js.Obj(
            ("id", id), ("origin", Js.Obj(("templateStageId", id))),
            ("def", El(Js.Obj(("title", title), ("order", order), ("description", ""), ("dependsOn", dependsOn ?? new JsArray()), ("hidden", hidden)))), ("items", items));

        private static JsObject Row(string title, string assignee, string? due) =>
            El(Js.Obj(("hidden", false), ("order", 10), ("data", Js.Obj(("title", title), ("assignee", assignee), ("dueDate", due is null ? (JsValue)JsNull.Instance : new JsString(due)), ("status", "open")))));

        private static JsObject SideList(string name, string? owner, JsObject entries)
        {
            JsObject content = Js.Obj(("name", name), ("type", "list_tasks"), ("config", new JsObject()), ("hidden", false), ("order", 10));
            if (owner is not null) content.Set("owner", owner);
            JsObject el = El(content);
            el.Set("entries", entries);
            return el;
        }

        private static JsObject Meta(string name, string number, string planned, string status) => Js.Obj(
            ("name", El(Js.Obj(("value", name)))), ("versionNumber", El(Js.Obj(("value", number)))), ("productId", El(Js.Obj(("value", "prd_aaaa0001")))),
            ("tags", El(Js.Obj(("value", new JsArray())))), ("plannedRelease", El(Js.Obj(("value", planned)))), ("jiraLink", El(Js.Obj(("value", "")))),
            ("notes", El(Js.Obj(("value", "")))), ("status", El(Js.Obj(("value", status)))));

        private static JsObject Version1() => Js.Obj(
            ("schemaVersion", 3), ("id", "ver_aaaa0001"), ("origin", Js.Obj(("templateId", "tpl_aaaa0001"), ("templateRev", 1), ("createdAt", McpHost.T0))),
            ("meta", Meta("גבייה 1.0", "1.0", "2026-12-03", "planning")),
            ("rules", El(Js.Obj(("releaseGate", "warn"), ("requireNoteOnOverride", true)))),
            ("stages", Arr(
                Stage("stg_aaaa0001", "פיתוח", 10, Arr(
                    Item("itm_aaaa0001", "task", "Code Review", "block", Arr("qa")),
                    Item("itm_aaaa0002", "status", "מצב", "warn", Arr("dev"), Js.Obj(("data", Js.Obj(("status", "blocked"))), ("na", JsNull.Instance))),
                    Item("itm_aaaa0003", "list_tasks", "משימות", "warn", Arr("qa"), Js.Obj(("data", new JsObject()), ("na", JsNull.Instance), ("entries", Js.Obj(("row_aaaa0001", Row("לתקן", "usr_dana0001", "2026-11-01")))))))),
                Stage("stg_aaaa0002", "שחרור", 20, Arr(Item("itm_aaaa0004", "gonogo", "Go", "block", Arr("qa", "dev"))), false, Arr(Js.Obj(("stageId", "stg_aaaa0001"), ("mode", "block")))),
                Stage("stg_aaaa0009", "מוסתר", 30, Arr(Item("itm_aaaa0009", "task", "מוסתר", "block", Arr("qa"))), true))),
            ("linkedScreens", Js.Obj(("scr_aaaa0001", El(Js.Obj(("name", "מסך"), ("url", "http://x"), ("order", 10), ("hidden", false)))))),
            ("team", Js.Obj(("qa:usr_dana0001", El(Js.Obj(("hidden", false)))))),
            ("managers", Js.Obj(("usr_yosi0001", El(Js.Obj(("hidden", false)))))),
            ("sideLists", Js.Obj(
                ("lst_shrd0001", SideList("משותפת", null, Js.Obj(("row_bbbb0001", Row("צד", "usr_dana0001", null))))),
                ("lst_dana0001", SideList("שלי", "usr_dana0001", Js.Obj(("row_bbbb0002", Row("אישי", "usr_dana0001", null))))),
                ("lst_yosi0001", SideList("סודי של יוסי", "usr_yosi0001", Js.Obj(("row_bbbb0003", Row("נסתר", "usr_dana0001", null))))))),
            ("components", Js.Obj(("cmp_aaaa0001", El(Js.Obj(("order", 10), ("hidden", false)))))),
            ("componentData", Js.Obj(("cmp_aaaa0001", Js.Obj(("records", new JsObject()))))));

        private static JsObject Version2() => Js.Obj(
            ("schemaVersion", 3), ("id", "ver_aaaa0002"), ("origin", Js.Obj(("templateId", "tpl_aaaa0001"))),
            ("meta", Meta("אחר", "2.0", "2027-03-01", "on_hold")), ("rules", El(Js.Obj(("releaseGate", "warn"), ("requireNoteOnOverride", true)))),
            ("stages", new JsArray()), ("team", new JsObject()), ("managers", new JsObject()));

        private static JsObject Archived(string id, string number, string at)
        {
            JsObject doc = Version2();
            doc.Set("id", id);
            doc.Set("meta", Meta("ישנה", number, "2026-01-01", "released"));
            ((JsObject)((JsObject)doc.Get("meta")!).Get("status")!).Set("at", at);
            doc.Set("components", Js.Obj(("cmp_aaaa0001", El(Js.Obj(("order", 10), ("hidden", false))))));
            doc.Set("componentSnapshot", Js.Obj(("at", at), ("environments", Arr(Js.Obj(("id", "env_aaaa0001"), ("label", "Prod")))),
                ("components", Js.Obj(("cmp_aaaa0001", Js.Obj(("id", "cmp_aaaa0001"), ("name", "תוכנית"), ("description", ""), ("hidden", false), ("blocks", new JsArray())))))));
            return doc;
        }

        private static async Task<McpHost> WorldAsync()
        {
            McpHost h = await McpHost.StartAsync();
            h.WriteFile("versions/" + V1, Version1());
            h.WriteFile("versions/" + V2, Version2());
            System.IO.File.WriteAllText(System.IO.Path.Combine(h.Data, "versions", "broken.json"), "{ not json");
            return h;
        }

        private static JsObject ById(JsValue? list, string key, string value) => (JsObject)((JsArray)list!).Items.First(x => Js.IsString(Js.Get(x, key), value));

        [Fact]
        public async Task ListVersionsComputesAndFilters()
        {
            await using McpHost h = await WorldAsync();
            JsObject r = await h.OkAsync("list_versions");
            Assert.Equal(2.0, Js.ToNumber(r.Get("count")));
            Assert.Equal("broken.json", Js.AsString(Js.Get(Js.Get(r.Get("warnings"), "0"), "file")));
            JsObject v1 = ById(r.Get("versions"), "file", V1);
            Assert.Equal("risk", Js.AsString(v1.Get("health")));
            Assert.Equal("stg_aaaa0001", Js.AsString(Js.Get(v1.Get("currentStage"), "id")));
            Assert.Equal(0.0, Js.ToNumber(v1.Get("progressPercent")));
            Assert.Equal("גבייה", Js.AsString(Js.Get(v1.Get("system"), "name")));
            Assert.Equal(new[] { "dev" }, ((JsArray)v1.Get("unstaffedPositions")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal("active", Js.AsString(v1.Get("lifecycle")));
            Assert.True(Js.Truthy(v1.Get("mine"))); // enforcement off: every version is mine, as on the screen
            JsObject onHold = await h.OkAsync("list_versions", Js.Obj(("status", "on_hold")));
            Assert.Equal(new[] { V2 }, ((JsArray)onHold.Get("versions")!).Items.Select(x => Js.AsString(Js.Get(x, "file"))));
            Assert.Equal(1.0, Js.ToNumber((await h.OkAsync("list_versions", Js.Obj(("text", "אחר")))).Get("count")));
            Assert.Equal(2.0, Js.ToNumber((await h.OkAsync("list_versions", Js.Obj(("text", "גבייה")))).Get("count")));
            Assert.Equal(0.0, Js.ToNumber((await h.OkAsync("list_versions", Js.Obj(("productId", "prd_other001")))).Get("count")));
            await h.FailAsync("list_versions", Js.Obj(("status", "ready")), "invalid");
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", El(Js.Obj(("list", new JsArray())))), ("positionRoles", new JsObject()), ("memberships", new JsObject())));
            JsObject mine = await h.OkAsync("list_versions", Js.Obj(("mine", true)));
            Assert.Equal(new[] { V1 }, ((JsArray)mine.Get("versions")!).Items.Select(x => Js.AsString(Js.Get(x, "file"))));
        }

        [Fact]
        public async Task GetVersionShowsFieldStateAndHidesOthersPersonalLists()
        {
            await using McpHost h = await WorldAsync();
            JsObject r = await h.OkAsync("get_version", Js.Obj(("file", V1)));
            string text = JsonWriter.Stringify(r)!;
            Assert.DoesNotContain("סודי של יוסי", text);
            Assert.DoesNotContain("lst_yosi0001", text);
            Assert.DoesNotContain("123456782", text);
            Assert.DoesNotContain("\"history\"", text);
            var v = (JsObject)r.Get("version")!;
            Assert.Equal("risk", Js.AsString(Js.Get(v.Get("computed"), "health")));
            var stages = (JsArray)v.Get("stages")!;
            Assert.Equal(new[] { "stg_aaaa0001", "stg_aaaa0002" }, stages.Items.Select(s => Js.AsString(Js.Get(s, "id"))));
            JsObject task = ById(Js.Get(stages[0], "fields"), "id", "itm_aaaa0001");
            Assert.True(Js.Truthy(Js.Get(task.Get("state"), "iAmPerformer")));
            JsObject status = ById(Js.Get(stages[0], "fields"), "id", "itm_aaaa0002");
            Assert.True(Js.Truthy(Js.Get(status.Get("state"), "blocked")));
            Assert.False(Js.Truthy(Js.Get(status.Get("state"), "iAmPerformer")));
            Assert.Equal(new[] { "dev" }, ((JsArray)Js.Get(status.Get("state"), "waitingForStaffing")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal(1.0, Js.ToNumber(status.Get("valueRev")));
            Assert.True(Js.Truthy(Js.Get(stages[1], "locked")));
            JsObject go = ById(Js.Get(stages[1], "fields"), "id", "itm_aaaa0004");
            Assert.True(Js.Truthy(Js.Get(go.Get("state"), "locked")));
            Assert.Equal(new[] { "qa" }, ((JsArray)Js.Get(go.Get("state"), "mySlots")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal(new[] { "lst_dana0001", "lst_shrd0001" }, ((JsArray)v.Get("sideLists")!).Items.Select(x => Js.AsString(Js.Get(x, "id"))).OrderBy(x => x));
            Assert.Equal(new[] { "dev" }, ((JsArray)Js.Get(v.Get("team"), "unstaffedPositions")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal("usr_dana0001", Js.AsString(Js.Get(Js.Get(v.Get("systemOwners"), "0"), "id")));
            Assert.Equal("usr_yosi0001", Js.AsString(Js.Get(Js.Get(v.Get("managers"), "0"), "id")));
            Assert.Equal("scr_aaaa0001", Js.AsString(Js.Get(Js.Get(v.Get("linkedScreens"), "0"), "id")));
            Assert.Equal("unavailable", Js.AsString(Js.Get(Js.Get(v.Get("components"), "0"), "state")));
            Assert.Equal("גבייה", Js.AsString(Js.Get(Js.Get(v.Get("details"), "productId"), "name")));
            await h.FailAsync("get_version", Js.Obj(("file", "nope.json")), "not-found");
            await h.FailAsync("get_version", Js.Obj(("file", "../config/users.json")), "invalid");
            await h.FailAsync("get_version", Js.Obj(("file", "broken.json")), "failed");
        }

        [Fact]
        public async Task MyTasksFollowTheScreen()
        {
            await using McpHost h = await WorldAsync();
            JsObject all = await h.OkAsync("get_my_tasks", Js.Obj(("scope", "all")));
            Assert.Equal(1.0, Js.ToNumber(all.Get("unreadableFiles")));
            var groups = (JsArray)all.Get("groups")!;
            Assert.Single(groups.Items);
            Assert.Equal(V1, Js.AsString(Js.Get(groups[0], "file")));
            Assert.Equal("risk", Js.AsString(Js.Get(groups[0], "health")));
            var tasks = ((JsArray)Js.Get(groups[0], "tasks")!).Items;
            Assert.Equal(new[] { "field:performer", "row:assignee", "field:performer", "field:slot", "row:assignee", "row:assignee", "staff:staff" },
                tasks.Select(t => Js.AsString(Js.Get(t, "kind")) + ":" + Js.AsString(Js.Get(t, "reason"))));
            Assert.True(Js.Truthy(Js.Get(tasks[1], "overdue")));
            Assert.Equal("פיתוח", Js.AsString(Js.Get(tasks[6], "positionName")));
            Assert.DoesNotContain(tasks, t => Js.IsString(Js.Get(t, "itemId"), "lst_yosi0001"));
            JsObject current = await h.OkAsync("get_my_tasks");
            Assert.Equal("current", Js.AsString(current.Get("scope")));
            Assert.Equal(6.0, Js.ToNumber(current.Get("count")));
            Assert.Equal(0.0, Js.ToNumber((await h.OkAsync("get_my_tasks", Js.Obj(("productId", "prd_other001")))).Get("count")));
            await h.FailAsync("get_my_tasks", Js.Obj(("scope", "some")), "invalid");
        }

        [Fact]
        public async Task ArchiveListsAndOpensWithTheSnapshot()
        {
            await using McpHost h = await WorldAsync();
            JsObject empty = await h.OkAsync("list_archive");
            Assert.Equal(0.0, Js.ToNumber(empty.Get("count")));
            h.WriteFile("archive/2026/prd_aaaa0001__0.9__ef56.json", Archived("ver_arch0001", "0.9", "2026-01-15T10:00:00.000Z"));
            h.WriteFile("archive/2025/prd_aaaa0001__0.8__gh78.json", Archived("ver_arch0002", "0.8", "2025-06-01T10:00:00.000Z"));
            System.IO.File.WriteAllText(System.IO.Path.Combine(h.Data, "archive", "2026", "bad.json"), "nope");
            JsObject r = await h.OkAsync("list_archive");
            Assert.Equal(new[] { "2026", "2025" }, ((JsArray)r.Get("years")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal(2.0, Js.ToNumber(r.Get("count")));
            Assert.Equal("archive/2026/bad.json", Js.AsString(Js.Get(Js.Get(r.Get("warnings"), "0"), "path")));
            JsObject first = (JsObject)((JsArray)r.Get("versions")!)[0];
            Assert.Equal("released", Js.AsString(first.Get("status")));
            Assert.Equal("2026-01-15T10:00:00.000Z", Js.AsString(first.Get("statusAt")));
            Assert.Equal(1.0, Js.ToNumber((await h.OkAsync("list_archive", Js.Obj(("year", "2025")))).Get("count")));
            JsObject a = await h.OkAsync("get_archived_version", Js.Obj(("path", "archive/2026/prd_aaaa0001__0.9__ef56.json")));
            var v = (JsObject)a.Get("version")!;
            Assert.True(Js.Truthy(v.Get("archived")));
            Assert.Equal("released", Js.AsString(Js.Get(v.Get("computed"), "health")));
            JsObject cmp = (JsObject)((JsArray)v.Get("components")!)[0];
            Assert.Equal("snapshot", Js.AsString(cmp.Get("source")));
            Assert.Equal("תוכנית", Js.AsString(cmp.Get("name")));
            Assert.Equal(1.0, Js.ToNumber(Js.Get(Js.Get(v.Get("snapshot"), "environments"), "length")));
            await h.FailAsync("get_archived_version", Js.Obj(("path", "versions/" + V1)), "invalid");
            await h.FailAsync("get_archived_version", Js.Obj(("path", "archive/2026/none.json")), "not-found");
        }
    }
}
