// The stage-4 tools against the real API over a temp folder (docs/MCP_STAGE4_PLAN.md): get_release_gate, release_version (gate blocked / warning with and without confirm / off), hold, reactivate and cancel (the moves the menu offers, unchanged, confirm), dry_run that writes nothing, the authorizer with enforcement on, a lost race, update_version_details, set_stage_target_date and set_version_rules (revs, validation, warnings).
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class VersionLifecycleTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        private static JsObject Args(Stage3World w, params (string, JsValue?)[] more)
        {
            JsObject a = Js.Obj(("file", w.File));
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        private static string Stored(Stage3World w) => Js.AsString(At(w.Doc(), "meta", "status", "value"))!;

        private static void EnforceOn(McpHost h) =>
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray())), McpHost.Dana, McpHost.T0)), ("positionRoles", new JsObject()), ("memberships", new JsObject())));

        private static async Task<JsObject> RulesAsync(Stage3World w, string gate)
        {
            JsObject rules = (JsObject)(await w.H.OkAsync("get_version", Args(w))).Get("version")!;
            return await w.H.OkAsync("set_version_rules", Args(w, ("rev", At(rules, "rules", "rev")), ("releaseGate", gate), ("note", "gate")), "saved");
        }

        private static string[] Ids(JsValue? list) => ((JsArray)list!).Items.Select(x => Js.AsString(Js.Get(x, "id"))!).ToArray();

        [Fact]
        public async Task GateAndMovesAreListed()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject r = await h.OkAsync("get_release_gate", Args(w));
            Assert.Equal("active", Js.AsString(r.Get("lifecycle")));
            Assert.Equal("planning", Js.AsString(r.Get("storedStatus")));
            Assert.Equal(new[] { "release", "hold", "cancel" }, Ids(r.Get("moves")));
            Assert.Equal("warn", Js.AsString(At(r, "gate", "mode")));
            Assert.True(Js.Truthy(At(r, "gate", "allowed")));
            Assert.True(Js.Truthy(At(r, "gate", "needsConfirm")));
            JsArray warnings = (JsArray)At(r, "gate", "warnings")!;
            Assert.True(warnings.Count > 5);
            Assert.Contains(warnings.Items, x => Js.IsString(Js.Get(x, "label"), "קוד") && Js.IsString(Js.Get(x, "type"), "task") && Js.IsString(Js.Get(x, "requirement"), "block"));
            await RulesAsync(w, "enforce");
            JsObject enforced = await h.OkAsync("get_release_gate", Args(w));
            Assert.False(Js.Truthy(At(enforced, "gate", "allowed")));
            Assert.Equal(1, ((JsArray)At(enforced, "gate", "blockers")!).Count);
            await h.OkAsync("hold_version", Args(w), "saved");
            Assert.Equal(new[] { "resume", "cancel" }, Ids((await h.OkAsync("get_release_gate", Args(w))).Get("moves")));
            await h.FailAsync("get_release_gate", Js.Obj(("file", "nope.json")), "not-found");
        }

        [Fact]
        public async Task ReleaseOverAWarningGateNeedsConfirm()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            string before = w.Text();
            JsObject refused = await h.FailAsync("release_version", Args(w), "invalid");
            Assert.True(Js.Truthy(refused.Get("requiresConfirm")));
            Assert.Equal(before, w.Text());
            JsObject dry = await h.OkAsync("release_version", Args(w, ("dry_run", true)), "dry-run");
            Assert.True(Js.Truthy(dry.Get("requiresConfirm")));
            Assert.True(((JsArray)At(dry, "gate", "warnings")!).Count > 5);
            Assert.Equal(before, w.Text());
            JsObject done = await h.OkAsync("release_version", Args(w, ("confirm", true), ("note", "ship it")), "saved");
            Assert.Equal("released", Js.AsString(done.Get("to")));
            Assert.Equal("active", Js.AsString(done.Get("from")));
            Assert.True(Js.Truthy(done.Get("componentsLocked")));
            Assert.Contains(((JsArray)done.Get("warnings")!).Items, x => Js.AsString(x)!.Contains("overridden"));
            Assert.Equal("released", Stored(w));
            Assert.Equal(2, Js.ToNumber(done.Get("rev")));
            Assert.Equal("ship it", Js.AsString(At(w.Doc(), "meta", "status", "note")));
            Assert.Equal("released", Js.AsString(At((await h.OkAsync("get_version", Args(w))).Get("version"), "computed", "lifecycle")));
            await h.OkAsync("release_version", Args(w, ("confirm", true)), "unchanged");
            await h.FailAsync("hold_version", Args(w), "invalid");
            await h.FailAsync("cancel_version", Args(w, ("confirm", true)), "invalid");
            await h.OkAsync("reactivate_version", Args(w), "saved");
            Assert.Equal("planning", Stored(w));
        }

        [Fact]
        public async Task BlockingGateStopsTheReleaseEvenForDryRun()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            await RulesAsync(w, "enforce");
            string before = w.Text();
            JsObject blocked = await h.FailAsync("release_version", Args(w, ("confirm", true)), "gate-blocked");
            Assert.Equal(1, ((JsArray)At(blocked, "gate", "blockers")!).Count);
            await h.FailAsync("release_version", Args(w, ("dry_run", true)), "gate-blocked");
            Assert.Equal(before, w.Text());
            // completing the blocking field leaves warnings only
            await w.SetAsync("task", Js.Obj(("done", true)));
            JsObject warnOnly = await h.FailAsync("release_version", Args(w), "invalid");
            Assert.True(Js.Truthy(warnOnly.Get("requiresConfirm")));
            await h.OkAsync("release_version", Args(w, ("confirm", true)), "saved");
        }

        [Fact]
        public async Task GateOffReleasesWithoutConfirm()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            await RulesAsync(w, "off");
            JsObject done = await h.OkAsync("release_version", Args(w), "saved");
            Assert.Equal("released", Stored(w));
            Assert.False(Js.Truthy(done.Get("requiresConfirm")));
            Assert.Equal(0, ((JsArray)At(done, "gate", "warnings")!).Count);
        }

        [Fact]
        public async Task HoldReactivateAndCancelFollowTheMenu()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            string before = w.Text();
            await h.OkAsync("hold_version", Args(w, ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());
            await h.OkAsync("reactivate_version", Args(w), "unchanged"); // already active
            await h.OkAsync("hold_version", Args(w), "saved");
            Assert.Equal("on_hold", Stored(w));
            await h.OkAsync("hold_version", Args(w), "unchanged");
            JsObject notOffered = await h.FailAsync("release_version", Args(w, ("confirm", true)), "invalid"); // the menu has no release on hold
            Assert.Equal(new[] { "resume", "cancel" }, Ids(notOffered.Get("moves")));
            JsObject resumed = await h.OkAsync("reactivate_version", Args(w), "saved");
            Assert.Equal("on_hold", Js.AsString(resumed.Get("from")));
            Assert.Equal("planning", Stored(w));
            JsObject noConfirm = await h.FailAsync("cancel_version", Args(w), "invalid");
            Assert.True(Js.Truthy(noConfirm.Get("requiresConfirm")));
            Assert.Equal("planning", Stored(w));
            await h.OkAsync("cancel_version", Args(w, ("dry_run", true)), "dry-run"); // no confirm needed to look
            Assert.Equal("planning", Stored(w));
            await h.OkAsync("cancel_version", Args(w, ("confirm", true)), "saved");
            Assert.Equal("cancelled", Stored(w));
            await h.OkAsync("cancel_version", Args(w), "unchanged"); // already cancelled: no confirm
            await h.FailAsync("hold_version", Args(w), "invalid");
            await h.OkAsync("reactivate_version", Args(w), "saved");
            Assert.Equal("planning", Stored(w));
        }

        [Fact]
        public async Task OldActiveStatusesAreActiveAndNotRewritten()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject doc = w.Doc();
            ((JsObject)((JsObject)doc.Get("meta")!).Get("status")!).Set("value", "development");
            h.WriteFile("versions/" + w.File, doc);
            Assert.Equal("active", Js.AsString((await h.OkAsync("get_release_gate", Args(w))).Get("lifecycle")));
            await h.OkAsync("reactivate_version", Args(w), "unchanged");
            Assert.Equal("development", Stored(w));
            await h.OkAsync("hold_version", Args(w), "saved");
            Assert.Equal("on_hold", Stored(w));
        }

        /// <summary>Enforcement on; Dana gets a role with exactly these objects (everyone else has none).</summary>
        private static void Grant(McpHost h, params string[] objects)
        {
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"),
                ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "role_life"), ("name", "מחזור חיים"), ("objects", Js.StringArray(objects)), ("hidden", false)) }))), McpHost.Dana, McpHost.T0)),
                ("positionRoles", new JsObject()), ("memberships", new JsObject())));
            JsObject users = h.ReadFile("config/users.json");
            JsObject dana = (JsObject)((JsObject)users.Get("users")!).Get(Dana)!;
            dana.Set("directRoles", Js.StringArray(new[] { "role_life" }));
            h.WriteFile("config/users.json", users);
        }

        [Fact]
        public async Task TheAuthorizerDecidesWhoMayChangeTheLifecycle()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            Grant(h, "version.view", "version.status.set");
            h.ActAs(Eli); // a team member without the objects
            JsObject denied = await h.FailAsync("hold_version", Args(w), "forbidden");
            Assert.NotNull(denied.Get("verdict"));
            await h.FailAsync("hold_version", Args(w, ("dry_run", true)), "forbidden");
            Assert.Equal("planning", Stored(w));
            h.ActAs(Dana);
            await h.OkAsync("hold_version", Args(w, ("dry_run", true)), "dry-run");
            await h.OkAsync("hold_version", Args(w), "saved");
            await h.OkAsync("reactivate_version", Args(w), "saved");
            // releasing needs version.release, and overriding a warning gate also version.gate.override
            await h.FailAsync("release_version", Args(w, ("confirm", true)), "forbidden");
            Grant(h, "version.view", "version.status.set", "version.release");
            JsObject noOverride = await h.FailAsync("release_version", Args(w, ("confirm", true)), "forbidden");
            Assert.Contains("gate.override", JsonWriter.Stringify(noOverride));
            Assert.Equal("planning", Stored(w));
            Grant(h, "version.view", "version.status.set", "version.release", "version.gate.override");
            await h.OkAsync("release_version", Args(w, ("confirm", true)), "saved");
            Assert.Equal("released", Stored(w));
        }

        [Fact]
        public async Task AnotherUserOverwritingTheStatusNeedsTheNoteTheRulesAsk()
        {
            Stage3World w = await Stage3World.CreateAsync(Eli); // Dana created the version: her status element is the one Eli would overwrite
            await using McpHost h = w.H;
            JsObject r = await h.FailAsync("hold_version", Args(w), "needs-note");
            Assert.Equal("meta.status", Js.AsString(At(r, "overriding", "0", "path")));
            Assert.Equal("planning", Stored(w));
            await h.OkAsync("hold_version", Args(w, ("note", "waiting for the vendor")), "saved");
            Assert.Equal("waiting for the vendor", Js.AsString(At(w.Doc(), "meta", "status", "note")));
        }

        [Fact]
        public async Task ALostRaceIsAConflict()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            h.ActAsRacing(Dana, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Eli, "hold_version", Args(w, ("note", "race")), 77);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            JsObject r = await h.FailAsync("cancel_version", Args(w, ("confirm", true)), "conflict");
            Assert.Equal("on_hold", Stored(w)); // the other writer's state stays
            Assert.NotNull(r.Get("conflicts"));
        }

        [Fact]
        public async Task DetailsAreEditedWithTheirRevs()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject settings = h.ReadFile("config/settings.json");
            ((JsObject)((JsObject)settings.Get("tags")!)).Set("list", new JsArray(new JsValue[] { Js.Obj(("id", "tag_aaaa0001"), ("name", "דחוף")), Js.Obj(("id", "tag_aaaa0002"), ("name", "פנימי")) }));
            h.WriteFile("config/settings.json", settings);
            JsObject details = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "details")!;
            JsObject Revs(params string[] keys) => Js.Obj(keys.Select(k => (k, (JsValue?)At(details, k, "rev"))).ToArray());

            string before = w.Text();
            JsObject dry = await h.OkAsync("update_version_details", Args(w, ("revs", Revs("name")), ("name", " שם חדש "), ("dry_run", true)), "dry-run");
            Assert.Equal("שם חדש", Js.AsString(At(dry, "changed", "name", "to")));
            Assert.Equal(before, w.Text());

            JsObject saved = await h.OkAsync("update_version_details", Args(w, ("revs", Revs("name", "versionNumber", "plannedRelease", "jiraLink", "tags", "notes")),
                ("name", "שם חדש"), ("versionNumber", "9.1"), ("plannedRelease", "2027-01-05"), ("jiraLink", "https://jira/EPIC-9"), ("tags", Js.StringArray(new[] { "tag_aaaa0002", "tag_aaaa0001", "tag_aaaa0002" })), ("notes", "הערה חדשה"), ("note", "details")), "saved");
            Assert.Equal(6, ((JsObject)saved.Get("changed")!).Count);
            Assert.Equal(2, Js.ToNumber(At(saved, "revs", "name")));
            JsObject meta = (JsObject)w.Doc().Get("meta")!;
            Assert.Equal("שם חדש", Js.AsString(At(meta, "name", "value")));
            Assert.Equal("9.1", Js.AsString(At(meta, "versionNumber", "value")));
            Assert.Equal("2027-01-05", Js.AsString(At(meta, "plannedRelease", "value")));
            Assert.Equal(new[] { "tag_aaaa0002", "tag_aaaa0001" }, ((JsArray)At(meta, "tags", "value")!).Items.Select(x => Js.AsString(x)));
            Assert.Equal("details", Js.AsString(At(meta, "name", "note")));
            Assert.Equal("planning", Js.AsString(At(meta, "status", "value"))); // the status is not a detail

            // the same values again: unchanged; stale revs: conflict with the current value
            await h.OkAsync("update_version_details", Args(w, ("revs", Revs("name")), ("name", "שם חדש")), "unchanged");
            JsObject stale = await h.FailAsync("update_version_details", Args(w, ("revs", Revs("name")), ("name", "אחר")), "conflict");
            Assert.Equal("שם חדש", Js.AsString(At(stale, "conflicts", "0", "current", "value")));
            Assert.Equal("שם חדש", Js.AsString(At(w.Doc(), "meta", "name", "value")));

            // clearing, and what is refused before anything is written
            JsObject fresh = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "details")!;
            JsObject R(string k) => Js.Obj((k, At(fresh, k, "rev")));
            await h.OkAsync("update_version_details", Args(w, ("revs", R("plannedRelease")), ("plannedRelease", "")), "saved");
            Assert.Equal("", Js.AsString(At(w.Doc(), "meta", "plannedRelease", "value")));
            await h.FailAsync("update_version_details", Args(w, ("revs", R("name")), ("name", "   ")), "invalid");
            await h.FailAsync("update_version_details", Args(w, ("revs", R("versionNumber")), ("versionNumber", "")), "invalid");
            await h.FailAsync("update_version_details", Args(w, ("revs", R("plannedRelease")), ("plannedRelease", "2027-02-30")), "invalid");
            await h.FailAsync("update_version_details", Args(w, ("revs", R("tags")), ("tags", Js.StringArray(new[] { "tag_nope0001" }))), "invalid");
            await h.FailAsync("update_version_details", Args(w, ("revs", R("productId")), ("productId", "prd_nope0001")), "invalid");
            await h.FailAsync("update_version_details", Args(w, ("revs", new JsObject()), ("notes", "x")), "invalid"); // a changed key without its rev
            await h.FailAsync("update_version_details", Args(w, ("revs", R("notes"))), "invalid"); // nothing to change
            await h.FailAsync("update_version_details", Args(w, ("revs", R("notes")), ("status", "released")), "invalid");
            await h.FailAsync("update_version_details", Js.Obj(("file", w.File), ("name", "x")), "invalid"); // no revs at all
        }

        [Fact]
        public async Task ANumberAnotherVersionHasIsRefusedAndTheAuthorizerGuardsDetails()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject other = await h.OkAsync("create_version", Js.Obj(("productId", Stage3World.Product), ("templateId", w.TemplateId), ("name", "אחרת"), ("versionNumber", "9.5")), "created");
            JsObject details = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "details")!;
            string before = w.Text();
            JsObject refused = await h.FailAsync("update_version_details", Args(w, ("revs", Js.Obj(("versionNumber", At(details, "versionNumber", "rev")))), ("versionNumber", " 9.5 "), ("jiraLink", "")), "duplicate");
            Assert.Equal(Js.AsString(other.Get("file")), Js.AsString(refused.Get("file")));
            await h.FailAsync("update_version_details", Args(w, ("revs", Js.Obj(("versionNumber", At(details, "versionNumber", "rev")))), ("versionNumber", "  ")), "invalid");
            await h.FailAsync("update_version_details", Args(w, ("revs", Js.Obj(("name", At(details, "name", "rev")))), ("name", "")), "invalid");
            Assert.Equal(before, w.Text());
            EnforceOn(h);
            h.ActAs(Eli);
            JsObject now = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "details")!;
            await h.FailAsync("update_version_details", Args(w, ("revs", Js.Obj(("notes", At(now, "notes", "rev")))), ("notes", "מקצוען")), "forbidden");
            await h.FailAsync("set_version_rules", Args(w, ("rev", 1), ("releaseGate", "off")), "forbidden");
            Assert.Equal("", Js.AsString(At(w.Doc(), "meta", "notes", "value")));
        }

        [Fact]
        public async Task MovingTheVersionToASystemYouDoNotOwnIsTheAuthorizersCall()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject settings = h.ReadFile("config/settings.json");
            JsObject products = (JsObject)settings.Get("products")!;
            ((JsArray)products.Get("list")!).Add(Js.Obj(("id", "prd_bbbb0002"), ("name", "תשלומים"), ("hidden", false)));
            h.WriteFile("config/settings.json", settings);
            Grant(h, "version.view", "version.meta.edit");
            JsObject details = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "details")!;
            JsObject move = await h.FailAsync("update_version_details", Args(w, ("revs", Js.Obj(("productId", At(details, "productId", "rev")))), ("productId", "prd_bbbb0002")), "forbidden");
            Assert.NotNull(move.Get("verdict"));
            Assert.Equal("prd_aaaa0001", Js.AsString(At(w.Doc(), "meta", "productId", "value")));
            await h.OkAsync("update_version_details", Args(w, ("revs", Js.Obj(("notes", At(details, "notes", "rev")))), ("notes", "מותר")), "saved");
        }

        [Fact]
        public async Task StageTargetDatesAreSetAndCleared()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject stage = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "stages", "0")!;
            string id = Js.AsString(stage.Get("id"))!;
            JsObject a(JsValue? rev, JsValue? date, params (string, JsValue?)[] more) => Args(w, new (string, JsValue?)[] { ("stageId", id), ("rev", rev), ("targetDate", date) }.Concat(more).ToArray());
            string before = w.Text();
            await h.OkAsync("set_stage_target_date", a(stage.Get("rev"), "2026-12-05", ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());
            JsObject set = await h.OkAsync("set_stage_target_date", a(stage.Get("rev"), "2026-11-01"), "saved");
            Assert.Equal("2026-11-01", Js.AsString(set.Get("targetDate")));
            Assert.True(Js.Truthy(set.Get("overdue"))); // the clock is 2026-11-30 and the stage is not done
            JsObject def = (JsObject)((JsObject)((JsArray)w.Doc().Get("stages")!)[0]).Get("def")!;
            Assert.Equal("2026-11-01", Js.AsString(def.Get("targetDate")));
            await h.OkAsync("set_stage_target_date", a(stage.Get("rev"), "2026-11-01"), "unchanged");
            JsObject stale = await h.FailAsync("set_stage_target_date", a(stage.Get("rev"), "2026-12-24"), "conflict");
            Assert.Equal("2026-11-01", Js.AsString(At(stale, "conflicts", "0", "current", "targetDate")));
            JsValue rev2 = Js.Get(((JsObject)((JsArray)w.Doc().Get("stages")!)[0]).Get("def"), "rev")!;
            await h.OkAsync("set_stage_target_date", a(rev2, JsNull.Instance), "saved");
            Assert.Equal(JsNull.Instance, Js.Get(((JsObject)((JsArray)w.Doc().Get("stages")!)[0]).Get("def"), "targetDate"));
            await h.FailAsync("set_stage_target_date", a(rev2, "tomorrow"), "invalid");
            await h.FailAsync("set_stage_target_date", Args(w, ("stageId", id), ("rev", rev2)), "invalid"); // targetDate missing
            await h.FailAsync("set_stage_target_date", a(1, "2026-12-24", ("stageId", "stg_nope0001")), "not-found");
        }

        [Fact]
        public async Task VersionRulesAreSetWithTheirRev()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            JsObject rules = (JsObject)At((await h.OkAsync("get_version", Args(w))).Get("version"), "rules")!;
            JsValue rev = rules.Get("rev")!;
            string before = w.Text();
            await h.OkAsync("set_version_rules", Args(w, ("rev", rev), ("releaseGate", "enforce"), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());
            JsObject saved = await h.OkAsync("set_version_rules", Args(w, ("rev", rev), ("releaseGate", "enforce"), ("requireNoteOnOverride", false)), "saved");
            Assert.Equal("enforce", Js.AsString(At(saved, "rules", "releaseGate")));
            Assert.Equal("enforce", Js.AsString(At(w.Doc(), "rules", "releaseGate")));
            Assert.False(Js.Truthy(At(w.Doc(), "rules", "requireNoteOnOverride")));
            await h.OkAsync("set_version_rules", Args(w, ("rev", rev), ("releaseGate", "enforce")), "unchanged");
            await h.FailAsync("set_version_rules", Args(w, ("rev", rev), ("releaseGate", "off")), "conflict");
            await h.FailAsync("set_version_rules", Args(w, ("rev", Js.Get(w.Doc().Get("rules"), "rev")), ("releaseGate", "never")), "invalid");
            await h.FailAsync("set_version_rules", Args(w, ("rev", rev)), "invalid");
        }

        [Fact]
        public async Task FieldsStillWorkInAReleasedVersionAndComponentsLock()
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            await using McpHost h = w.H;
            await RulesAsync(w, "off");
            await h.OkAsync("release_version", Args(w), "saved");
            await w.SetAsync("text", Js.Obj(("text", "ABC"))); // as on the page: field values stay editable
            Assert.Equal("ABC", Js.AsString(At(w.ValueEl("text"), "data", "text")));
            Assert.True(Js.Truthy((await h.OkAsync("get_release_gate", Args(w))).Get("componentsLocked")));
        }
    }
}
