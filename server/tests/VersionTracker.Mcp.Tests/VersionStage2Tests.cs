// The stage-2 tools against the real API over a temp folder (docs/MCP_STAGE2_PLAN.md §4): get_version_create_options, create_version (dry_run writes nothing, duplicate, every refusal the screen has, the authorizer), assign_team / unassign_team and the manager tools (unchanged, local checks, warnings, a lost race = conflict, self-assign by a non-manager), get_pull_diff and pull_from_template (selection, skipped fields, dry_run).
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class VersionStage2Tests
    {
        private const string Dana = "usr_dana0001";
        private const string Eli = "usr_eli00001";
        private const string Noa = "usr_noa00001";
        private const string Oz = "usr_oz000001";
        private const string Pend = "usr_pend0001";
        private const string Gone = "usr_gone0001";
        private const string Product = "prd_aaaa0001";

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        private static JsObject El(JsObject content) => ElementModel.NewElement(content, McpHost.Dana, McpHost.T0);

        private static JsObject User(string name, string[] roles, bool hidden = false, string? status = null)
        {
            JsObject c = Js.Obj(("name", name), ("nationalId", "123456782"), ("roles", Js.StringArray(roles)), ("hidden", hidden));
            if (status is not null) c.Set("status", status);
            return El(c);
        }

        private static JsObject Strs(params string[] items) => Js.Obj(("a", Js.StringArray(items)));

        /// <summary>A world: users (Dana qa and the system owner; Eli dev; Noa qa+dev; Oz ops; a pending and a removed dev) and the sample template (positions dev and qa).</summary>
        private static async Task<(McpHost H, string Tpl, JsObject Keys)> WorldAsync(string actAs = Dana)
        {
            McpHost h = await McpHost.StartAsync();
            h.WriteFile("config/users.json", Js.Obj(("schemaVersion", 1), ("users", Js.Obj(
                (Dana, User("דנה כהן", new[] { "qa" })), (Eli, User("אלי", new[] { "dev" })), (Noa, User("נועה", new[] { "qa", "dev" })), (Oz, User("עוז", new[] { "ops" })),
                (Pend, User("ממתין", new[] { "dev" }, false, "pending")), (Gone, User("הוסר", new[] { "dev" }, true))))));
            JsObject made = await h.OkAsync("create_template", TemplateToolTests.SampleRequest(), "created");
            if (actAs != Dana) h.ActAs(actAs);
            return (h, Js.AsString(made.Get("templateId"))!, (JsObject)made.Get("keys")!);
        }

        private static JsObject NewVersionArgs(string tpl, string number = "4.2.0", JsObject? team = null)
        {
            JsObject a = Js.Obj(("productId", Product), ("templateId", tpl), ("name", "גבייה " + number), ("versionNumber", number), ("plannedRelease", "2026-12-24"), ("jiraLink", "https://jira/EPIC-1"), ("notes", "הערה"));
            if (team is not null) a.Set("team", team);
            return a;
        }

        private static async Task<string> CreateAsync(McpHost h, string tpl, string number = "4.2.0", JsObject? team = null) =>
            Js.AsString((await h.OkAsync("create_version", NewVersionArgs(tpl, number, team), "created")).Get("file"))!;

        private static JsObject Doc(McpHost h, string file) => h.ReadFile("versions/" + file);

        private static JsObject TeamEl(McpHost h, string file, string key) => (JsObject)((JsObject)Doc(h, file).Get("team")!).Get(key)!;

        private static bool NoVersionFiles(McpHost h) => !Directory.Exists(Path.Combine(h.Data, "versions")) || Directory.GetFiles(Path.Combine(h.Data, "versions")).Length == 0;

        private static void EnforceOn(McpHost h) =>
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", El(Js.Obj(("list", new JsArray())))), ("positionRoles", new JsObject()), ("memberships", new JsObject())));

        [Fact]
        public async Task OptionsListWhatTheScreenOffers()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            JsObject r = await h.OkAsync("get_version_create_options", Js.Obj(("templateId", tpl)));
            Assert.Equal(new[] { Product }, ((JsArray)r.Get("systems")!).Items.Select(x => Js.AsString(Js.Get(x, "id"))));
            Assert.Equal(tpl, Js.AsString(At(r, "templates", "0", "id")));
            Assert.True(Js.Truthy(At(r, "templates", "0", "canCreate")));
            JsArray positions = (JsArray)At(r, "template", "positions")!;
            Assert.Equal(new[] { "dev", "qa" }, positions.Items.OrderBy(p => Js.AsString(Js.Get(p, "id"))).Select(p => Js.AsString(Js.Get(p, "id"))));
            JsValue dev = positions.Items.First(p => Js.IsString(Js.Get(p, "id"), "dev"));
            Assert.Equal(new[] { Eli, Noa }, ((JsArray)Js.Get(dev, "holders")!).Items.Select(u => Js.AsString(Js.Get(u, "id"))));
            Assert.Equal("פיתוח", Js.AsString(Js.Get(dev, "name")));
            Assert.Equal(2.0, Js.ToNumber(Js.Get(dev, "fieldCount")));
            Assert.Equal(2.0, Js.ToNumber(Js.Get(dev, "lockedFieldsIfUnstaffed")));
            Assert.DoesNotContain(Pend, JsonWriter.Stringify(r));
            Assert.DoesNotContain(Gone, JsonWriter.Stringify(r));
            await h.FailAsync("get_version_create_options", Js.Obj(("templateId", "tpl_none0001")), "not-found");

            // a field without valid performers blocks the template
            JsObject file = h.ReadFile("templates/" + tpl + ".json");
            ((JsObject)((JsArray)((JsObject)((JsArray)file.Get("stages")!)[0]).Get("items")!)[0]).Remove("access");
            h.WriteFile("templates/" + tpl + ".json", file);
            JsObject broken = await h.OkAsync("get_version_create_options");
            Assert.False(Js.Truthy(At(broken, "templates", "0", "canCreate")));
            Assert.Equal(1, ((JsArray)At(broken, "templates", "0", "brokenFields")!).Count);

            // with the authorizer on, a user who owns no system is offered none
            EnforceOn(h);
            h.ActAs(Eli);
            Assert.Empty(((JsArray)(await h.OkAsync("get_version_create_options")).Get("systems")!).Items);
        }

        [Fact]
        public async Task CreateVersionDryRunWritesNothingThenCreatesAndRefusesADuplicate()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            JsObject team = Js.Obj(("dev", Js.StringArray(new[] { Eli, Eli })), ("qa", new JsArray()));
            JsObject args = NewVersionArgs(tpl, "4.2.0", team);
            args.Set("dry_run", true);
            JsObject dry = await h.OkAsync("create_version", args, "dry-run");
            Assert.True(NoVersionFiles(h));
            Assert.Equal("ver_", Js.AsString(At(dry, "document", "id"))!.Substring(0, 4));
            Assert.Matches(new Regex(@"^prd_aaaa0001__4\.2\.0__[a-z0-9]{4}\.json\z"), Js.AsString(dry.Get("file"))!);

            JsObject r = await h.OkAsync("create_version", NewVersionArgs(tpl, "4.2.0", team), "created");
            string file = Js.AsString(r.Get("file"))!;
            Assert.Matches(new Regex(@"^prd_aaaa0001__4\.2\.0__[a-z0-9]{4}\.json\z"), file);
            JsObject doc = Doc(h, file);
            Assert.Equal(new[] { "dev:" + Eli }, ((JsObject)doc.Get("team")!).Keys);
            Assert.Equal(new[] { Dana }, ((JsObject)doc.Get("managers")!).Keys);
            Assert.Equal("גבייה 4.2.0", Js.AsString(At(doc, "meta", "name", "value")));
            Assert.Equal("2026-12-24", Js.AsString(At(doc, "meta", "plannedRelease", "value")));
            Assert.Equal(tpl, Js.AsString(At(doc, "origin", "templateId")));
            Assert.Equal(new[] { "qa" }, ((JsArray)r.Get("unstaffedPositions")!).Items.Select(x => Js.AsString(Js.Get(x, "positionId"))));
            Assert.Equal(2.0, Js.ToNumber(At(r, "unstaffedPositions", "0", "lockedFields")));
            Assert.Equal("גבייה", Js.AsString(At(r, "system", "name")));

            // the read tools see it as the page would
            JsObject listed = await h.OkAsync("list_versions");
            Assert.Equal(file, Js.AsString(At(listed, "versions", "0", "file")));
            JsObject dup = await h.FailAsync("create_version", NewVersionArgs(tpl, "4.2.0"), "duplicate");
            Assert.Equal(file, Js.AsString(dup.Get("file")));
            Assert.Single(Directory.GetFiles(Path.Combine(h.Data, "versions")));
            await h.OkAsync("create_version", NewVersionArgs(tpl, "4.3.0"), "created");
        }

        [Fact]
        public async Task CreateVersionRefusesWhatTheScreenWouldNot()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            JsObject Args(string key, JsValue? value) { JsObject a = NewVersionArgs(tpl); a.Set(key, value); return a; }
            JsObject bad = await h.FailAsync("create_version", Args("name", new JsString("  ")), "invalid");
            Assert.Equal(new[] { "name" }, ((JsArray)bad.Get("fields")!).Items.Select(x => Js.AsString(x)));
            await h.FailAsync("create_version", Args("plannedRelease", new JsString("2026-02-30")), "invalid");
            await h.FailAsync("create_version", Args("productId", new JsString("prd_zzzz0001")), "invalid");
            await h.FailAsync("create_version", Args("productId", new JsString("nope")), "invalid");
            await h.FailAsync("create_version", Args("tags", Js.StringArray(new[] { "tag_zzzz0001" })), "invalid");
            await h.FailAsync("create_version", Args("templateId", new JsString("tpl_none0001")), "not-found");
            JsObject unused = await h.FailAsync("create_version", Args("team", Js.Obj(("ops", Js.StringArray(new[] { Oz })))), "invalid");
            Assert.Equal("ops", Js.AsString(At(unused, "problems", "0", "positionId")));
            // not an active, visible holder of the position: wrong position, pending, removed, unknown (even with enforcement off)
            foreach ((string user, string why) in new[] { (Dana, "does not hold"), (Pend, "not active"), (Gone, "removed"), ("usr_zzzz0001", "no such user") })
            {
                JsObject r = await h.FailAsync("create_version", Args("team", Js.Obj(("dev", Js.StringArray(new[] { user })))), "invalid");
                Assert.Contains(why, Js.AsString(At(r, "problems", "0", "reason")));
            }
            Assert.True(NoVersionFiles(h));

            // a hidden template
            JsObject t = (JsObject)(await h.OkAsync("get_template", Js.Obj(("templateId", tpl)))).Get("template")!;
            await h.OkAsync("set_template_hidden", Js.Obj(("templateId", tpl), ("rev", At(t, "def", "rev")), ("hidden", true)), "saved");
            Assert.Contains("hidden", Js.AsString((await h.FailAsync("create_version", NewVersionArgs(tpl), "invalid")).Get("message")));
            await h.OkAsync("set_template_hidden", Js.Obj(("templateId", tpl), ("rev", 2), ("hidden", false)), "saved");

            // a template with a field that has no valid performers
            JsObject file = h.ReadFile("templates/" + tpl + ".json");
            ((JsObject)((JsArray)((JsObject)((JsArray)file.Get("stages")!)[0]).Get("items")!)[0]).Remove("access");
            h.WriteFile("templates/" + tpl + ".json", file);
            JsObject broken = await h.FailAsync("create_version", NewVersionArgs(tpl), "invalid");
            Assert.Equal(1, ((JsArray)broken.Get("brokenFields")!).Count);
            Assert.True(NoVersionFiles(h));
        }

        [Fact]
        public async Task CreateVersionIsLeftToTheAuthorizerWhenEnforcementIsOn()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            EnforceOn(h);
            h.ActAs(Eli);
            JsObject args = NewVersionArgs(tpl);
            args.Set("dry_run", true);
            JsObject r = await h.FailAsync("create_version", args, "forbidden");
            Assert.NotNull(r.Get("verdict"));
            await h.FailAsync("create_version", NewVersionArgs(tpl), "forbidden");
            Assert.True(NoVersionFiles(h));
            h.ActAs(Dana); // the system owner may
            await h.OkAsync("create_version", args, "dry-run");
            await h.OkAsync("create_version", NewVersionArgs(tpl), "created");
        }

        [Fact]
        public async Task AssignAndUnassignTeam()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            string file = await CreateAsync(h, tpl);
            JsObject Assign(string pos, params string[] users) => Js.Obj(("file", file), ("positionId", pos), ("userIds", Js.StringArray(users)));
            JsObject r = await h.OkAsync("assign_team", Assign("dev", Eli), "saved");
            Assert.Equal("אלי", Js.AsString(At(r, "assigned", Eli)));
            Assert.False(Js.Truthy(TeamEl(h, file, "dev:" + Eli).Get("hidden")));
            Assert.Equal(new[] { "qa" }, ((JsArray)r.Get("unstaffedPositions")!).Items.Select(x => Js.AsString(Js.Get(x, "positionId"))));

            JsObject again = await h.OkAsync("assign_team", Assign("dev", Eli), "unchanged");
            Assert.Contains("already", Js.AsString(again.Get("message")));
            JsObject mixed = await h.OkAsync("assign_team", Assign("dev", Eli, Noa), "saved");
            Assert.Equal(new[] { Noa }, ((JsObject)mixed.Get("assigned")!).Keys);
            Assert.Equal(new[] { Eli }, ((JsObject)mixed.Get("alreadyAssigned")!).Keys);

            string before = h.FileText("versions/" + file);
            foreach ((string user, string why) in new[] { (Pend, "not active"), (Gone, "removed"), ("usr_zzzz0001", "no such user"), (Dana, "does not hold") })
            {
                JsObject bad = await h.FailAsync("assign_team", Assign("dev", user), "invalid");
                Assert.Contains(why, Js.AsString(At(bad, "problems", "0", "reason")));
            }
            await h.FailAsync("assign_team", Assign("Bad Pos", Eli), "invalid");
            await h.FailAsync("assign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userIds", new JsArray())), "invalid");
            JsObject dryArgs = Assign("qa", Dana);
            dryArgs.Set("dry_run", true);
            Assert.Equal("dry-run", Js.AsString((await h.OkAsync("assign_team", dryArgs, "dry-run")).Get("status")));
            Assert.Equal(before, h.FileText("versions/" + file));

            JsObject unused = await h.OkAsync("assign_team", Assign("ops", Oz), "saved");
            Assert.Contains("No field of this version uses", Js.AsString(At(unused, "warnings", "0")));

            JsObject out1 = await h.OkAsync("unassign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userId", Eli)), "saved");
            Assert.True(Js.Truthy(TeamEl(h, file, "dev:" + Eli).Get("hidden")));
            Assert.Empty(((JsArray)out1.Get("warnings")!).Items);
            await h.OkAsync("unassign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userId", Eli)), "unchanged");
            JsObject out2 = await h.OkAsync("unassign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userId", Noa)), "saved");
            Assert.Contains("now unstaffed", Js.AsString(At(out2, "warnings", "0")));
            JsObject back = await h.OkAsync("assign_team", Assign("dev", Eli), "saved"); // a hidden entry comes back as a new revision
            Assert.False(Js.Truthy(TeamEl(h, file, "dev:" + Eli).Get("hidden")));
            Assert.Equal(3.0, Js.ToNumber(TeamEl(h, file, "dev:" + Eli).Get("rev")));
            Assert.Equal("אלי", Js.AsString(At(back, "team", "0", "users", "0", "name")));

            // the page-side read model sees the same team
            JsObject view = (JsObject)(await h.OkAsync("get_version", Js.Obj(("file", file)))).Get("version")!;
            Assert.Contains(Eli, JsonWriter.Stringify(view.Get("team")));
        }

        [Fact]
        public async Task TeamEditsNeedManagerLevelAndSelfAssignByANonManagerIsForbidden()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            string file = await CreateAsync(h, tpl);
            EnforceOn(h);
            h.ActAs(Eli);
            JsObject self = await h.FailAsync("assign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userIds", Js.StringArray(new[] { Eli }))), "forbidden");
            Assert.NotNull(self.Get("verdict"));
            await h.FailAsync("add_version_manager", Js.Obj(("file", file), ("userId", Eli)), "forbidden");
            h.ActAs(Dana);
            await h.OkAsync("assign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userIds", Js.StringArray(new[] { Eli }))), "saved");
            await h.OkAsync("add_version_manager", Js.Obj(("file", file), ("userId", Eli)), "saved");
            h.ActAs(Eli); // now a version manager: may edit the team, including himself
            await h.OkAsync("assign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userIds", Js.StringArray(new[] { Noa }))), "saved");
        }

        [Fact]
        public async Task ManagersAddRemoveAndWarn()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            string file = await CreateAsync(h, tpl);
            JsObject Mgr(string user) => Js.Obj(("file", file), ("userId", user));
            JsObject r = await h.OkAsync("add_version_manager", Mgr(Eli), "saved");
            Assert.Equal(new[] { Dana, Eli }, ((JsArray)r.Get("managers")!).Items.Select(x => Js.AsString(Js.Get(x, "id"))));
            Assert.True(Js.Truthy(At(r, "managers", "0", "systemOwner")));
            await h.OkAsync("add_version_manager", Mgr(Eli), "unchanged");
            foreach (string user in new[] { Pend, Gone, "usr_zzzz0001" }) await h.FailAsync("add_version_manager", Mgr(user), "invalid");
            await h.FailAsync("remove_version_manager", Mgr(Dana), "invalid"); // the system owner is always a manager
            await h.OkAsync("remove_version_manager", Mgr(Eli), "saved");
            Assert.True(Js.Truthy(((JsObject)((JsObject)Doc(h, file).Get("managers")!).Get(Eli)!).Get("hidden")));
            await h.OkAsync("remove_version_manager", Mgr(Eli), "unchanged");
            await h.OkAsync("remove_version_manager", Mgr(Noa), "unchanged");

            // the last manager may go; with no system owner either, that is warned about
            JsObject settings = h.ReadFile("config/settings.json");
            settings.Set("owners", new JsObject());
            h.WriteFile("config/settings.json", settings);
            JsObject last = await h.OkAsync("remove_version_manager", Mgr(Dana), "saved");
            Assert.Contains("no manager", Js.AsString(At(last, "warnings", "0")));
            Assert.Empty(((JsArray)last.Get("managers")!).Items);
        }

        [Fact]
        public async Task ALostRaceIsAConflictAndNothingIsOverwritten()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            string file = await CreateAsync(h, tpl, "4.2.0", Js.Obj(("dev", Js.StringArray(new[] { Eli }))));
            string path = "versions/" + file;
            bool raced = false;
            h.ActAsRacing(Dana, (method, body) =>
            {
                if (method == "save" && !raced)
                {
                    raced = true;
                    JsObject doc = h.ReadFile(path);
                    JsObject el = (JsObject)((JsObject)doc.Get("team")!).Get("dev:" + Eli)!;
                    el.Set("rev", 2);
                    el.Set("note", "אחר");
                    h.WriteFile(path, doc);
                }
                return Task.CompletedTask;
            });
            JsObject r = await h.FailAsync("unassign_team", Js.Obj(("file", file), ("positionId", "dev"), ("userId", Eli)), "conflict");
            Assert.True(raced);
            Assert.Equal("team:dev:" + Eli, Js.AsString(At(r, "conflicts", "0", "path")));
            Assert.False(Js.Truthy(TeamEl(h, file, "dev:" + Eli).Get("hidden")));
            Assert.Equal(2.0, Js.ToNumber(TeamEl(h, file, "dev:" + Eli).Get("rev")));
        }

        [Fact]
        public async Task PullSkipsAFieldThatWouldCloseADependencyCycleAndAddsTheRest()
        {
            (McpHost h, string tpl, JsObject keys) = await WorldAsync();
            await using McpHost owned = h;
            string file = await CreateAsync(h, tpl);
            string plan = Js.AsString(At(keys, "stages", "plan"))!;
            JsObject version = Doc(h, file);
            JsArray stages = (JsArray)version.Get("stages")!;
            string other = Js.AsString(Js.Get(stages.Items.First(s => !Js.IsString(Js.Get(s, "id"), plan)), "id"))!;
            JsValue planStage = stages.Items.First(s => Js.IsString(Js.Get(s, "id"), plan));
            string anchor = Js.AsString(Js.Get(((JsArray)Js.Get(planStage, "items")!).Items[0], "id"))!;
            // the version's own edit: the plan stage now waits for the other stage, and nothing of the other stage waits for the plan
            foreach (JsValue s in stages.Items)
            {
                ((JsObject)Js.Get(s, "def")!).Set("dependsOn", new JsArray());
                foreach (JsValue i in ((JsArray)Js.Get(s, "items")!).Items) ((JsObject)Js.Get(i, "def")!).Set("dependsOn", new JsArray());
            }
            ((JsObject)Js.Get(planStage, "def")!).Set("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", other), ("mode", "block")) }));
            h.WriteFile("versions/" + file, version);

            async Task<string> Add(string label, JsArray? deps)
            {
                JsObject args = Js.Obj(("templateId", tpl), ("stageId", other), ("type", "text"), ("label", label), ("requirement", "block"), ("performers", Js.StringArray(new[] { "dev" })));
                if (deps is not null) args.Set("dependsOn", deps);
                return Js.AsString((await h.OkAsync("add_field", args, "saved")).Get("fieldId"))!;
            }
            string loop = await Add("סוגר מעגל", new JsArray(new JsValue[] { Js.Obj(("itemId", anchor), ("mode", "block")) }));
            string free = await Add("רגיל", null);

            JsObject saved = await h.OkAsync("pull_from_template", Js.Obj(("file", file), ("itemIds", Js.StringArray(new[] { loop, free }))), "saved");
            Assert.Equal(new[] { free }, ((JsArray)saved.Get("addedFields")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal(loop, Js.AsString(At(saved, "skipped", "0", "id")));
            Assert.Equal("dependency-cycle", Js.AsString(At(saved, "skipped", "0", "reason")));
            JsObject only = await h.OkAsync("pull_from_template", Js.Obj(("file", file), ("itemIds", Js.StringArray(new[] { loop }))), "unchanged");
            Assert.Equal("dependency-cycle", Js.AsString(At(only, "skipped", "0", "reason")));
        }

        [Fact]
        public async Task PullFromTemplateTakesOnlyWhatWasChosen()
        {
            (McpHost h, string tpl, JsObject keys) = await WorldAsync();
            await using McpHost owned = h;
            string file = await CreateAsync(h, tpl);
            string planStage = Js.AsString(At(keys, "stages", "plan"))!;
            JsObject Pull(JsObject sel) { sel.Set("file", file); return sel; }
            Assert.True(Js.Truthy((await h.OkAsync("get_pull_diff", Js.Obj(("file", file)))).Get("isEmpty")));

            // the template grows: a field in an existing stage, a new stage with a good and a damaged field, a new hidden stage
            string newField = Js.AsString((await h.OkAsync("add_field", Js.Obj(("templateId", tpl), ("stageId", planStage), ("type", "text"), ("label", "חדש בשלב"), ("performers", Js.StringArray(new[] { "dev" }))), "saved")).Get("fieldId"))!;
            string newStage = Js.AsString((await h.OkAsync("add_stage", Js.Obj(("templateId", tpl), ("title", "בדיקות")), "saved")).Get("stageId"))!;
            string good = Js.AsString((await h.OkAsync("add_field", Js.Obj(("templateId", tpl), ("stageId", newStage), ("type", "text"), ("label", "טוב"), ("performers", Js.StringArray(new[] { "qa" }))), "saved")).Get("fieldId"))!;
            string damaged = Js.AsString((await h.OkAsync("add_field", Js.Obj(("templateId", tpl), ("stageId", newStage), ("type", "text"), ("label", "פגום"), ("performers", Js.StringArray(new[] { "qa" }))), "saved")).Get("fieldId"))!;
            JsObject tfile = h.ReadFile("templates/" + tpl + ".json");
            ((JsObject)((JsArray)((JsObject)((JsArray)tfile.Get("stages")!).Items.Last()).Get("items")!).Items.Last()).Remove("access");
            h.WriteFile("templates/" + tpl + ".json", tfile);

            JsObject diff = await h.OkAsync("get_pull_diff", Js.Obj(("file", file)));
            Assert.False(Js.Truthy(diff.Get("isEmpty")));
            Assert.Equal(newStage, Js.AsString(At(diff, "newStages", "0", "id")));
            Assert.Equal(new[] { true, false }, ((JsArray)At(diff, "newStages", "0", "fields")!).Items.Select(f => Js.Truthy(Js.Get(f, "hasValidPerformers"))));
            Assert.Equal(newField, Js.AsString(At(diff, "newFields", "0", "id")));
            Assert.Equal(planStage, Js.AsString(At(diff, "newFields", "0", "stageId")));

            // an explicit selection is required, and only offered ids count
            await h.FailAsync("pull_from_template", Pull(new JsObject()), "invalid");
            await h.FailAsync("pull_from_template", Pull(Js.Obj(("stageIds", new JsArray()), ("itemIds", new JsArray()))), "invalid");
            JsObject unknown = await h.FailAsync("pull_from_template", Pull(Js.Obj(("itemIds", Js.StringArray(new[] { "itm_none0001" })))), "invalid");
            Assert.Equal(new[] { "itm_none0001" }, ((JsArray)unknown.Get("unavailable")!).Items.Select(x => Js.AsString(x)));
            await h.FailAsync("pull_from_template", Pull(Js.Obj(("stageIds", Js.StringArray(new[] { planStage })))), "invalid"); // already in the version

            // a chosen field of an unselected new stage is skipped: nothing to write
            JsObject skippedStage = await h.OkAsync("pull_from_template", Pull(Js.Obj(("itemIds", Js.StringArray(new[] { good })))), "unchanged");
            Assert.Equal("stage-not-selected", Js.AsString(At(skippedStage, "skipped", "0", "reason")));

            string before = h.FileText("versions/" + file);
            JsObject dryArgs = Pull(Js.Obj(("stageIds", Js.StringArray(new[] { newStage }))));
            dryArgs.Set("dry_run", true);
            JsObject dry = await h.OkAsync("pull_from_template", dryArgs, "dry-run");
            Assert.Equal(before, h.FileText("versions/" + file));
            Assert.NotNull(At(dry, "dirty", "stage:" + newStage));

            JsObject saved = await h.OkAsync("pull_from_template", Pull(Js.Obj(("stageIds", Js.StringArray(new[] { newStage })))), "saved");
            Assert.Equal(new[] { newStage }, ((JsArray)saved.Get("addedStages")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal(new[] { good }, ((JsArray)saved.Get("addedFields")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal("no-performers", Js.AsString(At(saved, "skipped", "0", "reason")));
            Assert.Equal(damaged, Js.AsString(At(saved, "skipped", "0", "id")));
            JsObject stage = (JsObject)((JsArray)Doc(h, file).Get("stages")!).Items.First(s => Js.IsString(Js.Get(s, "id"), newStage));
            Assert.Equal(newStage, Js.AsString(At(stage, "origin", "templateStageId")));
            JsObject item = (JsObject)((JsArray)stage.Get("items")!)[0];
            Assert.Equal(good, Js.AsString(item.Get("id")));
            Assert.NotNull(item.Get("access"));
            Assert.NotNull(item.Get("value"));

            await h.OkAsync("pull_from_template", Pull(Js.Obj(("itemIds", Js.StringArray(new[] { newField })))), "saved");
            JsObject left = await h.OkAsync("get_pull_diff", Js.Obj(("file", file)));
            Assert.Equal(new[] { damaged }, ((JsArray)left.Get("newFields")!).Items.Select(x => Js.AsString(Js.Get(x, "id"))));
            JsObject onlyDamaged = await h.OkAsync("pull_from_template", Pull(Js.Obj(("itemIds", Js.StringArray(new[] { damaged })))), "unchanged");
            Assert.Equal("no-performers", Js.AsString(At(onlyDamaged, "skipped", "0", "reason")));

            // a version whose template is gone has nothing to pull from
            JsObject vdoc = Doc(h, file);
            ((JsObject)vdoc.Get("origin")!).Set("templateId", "tpl_gone0001");
            h.WriteFile("versions/" + file, vdoc);
            await h.FailAsync("get_pull_diff", Js.Obj(("file", file)), "failed");
        }

        [Fact]
        public async Task BadFilesAndStatesAreReportedNotThrown()
        {
            (McpHost h, string tpl, _) = await WorldAsync();
            await using McpHost owned = h;
            await h.FailAsync("assign_team", Js.Obj(("file", "nope.json"), ("positionId", "dev"), ("userIds", Js.StringArray(new[] { Eli }))), "not-found");
            await h.FailAsync("unassign_team", Js.Obj(("file", "../x.json"), ("positionId", "dev"), ("userId", Eli)), "invalid");
            await h.FailAsync("get_pull_diff", Js.Obj(("file", "nope.json")), "not-found");
            await h.FailAsync("add_version_manager", Js.Obj(("file", "nope.json"), ("userId", "Not An Id")), "invalid");
            // a template file is not a version
            await h.FailAsync("get_pull_diff", Js.Obj(("file", "../templates/" + tpl + ".json")), "invalid");
            h.ActAs(Pend);
            await h.FailAsync("create_version", NewVersionArgs(tpl), "not-active");
        }
    }
}
