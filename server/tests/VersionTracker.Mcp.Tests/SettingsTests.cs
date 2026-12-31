// The stage-7 settings tools against the real API over a temp folder (docs/MCP_STAGE7_PLAN.md): get_settings (revs, effective values), systems (add, rename, hide, owners), tags (delete needs confirm), team positions (guarded delete, the schema-2 `positions` key), the parameters; dry runs, revs and conflicts, the authorizer (products.manage / settings.manage), a lost race, and that nothing but config/settings.json is ever written.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class SettingsTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;
        private const string Settings = "config/settings.json";

        private static JsObject Args(params (string, JsValue?)[] more)
        {
            var a = new JsObject();
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        private static async Task<JsObject> SettingsViewAsync(McpHost h) => await h.OkAsync("get_settings");

        private static JsValue Revs(JsObject settings, string list) => Js.Get(settings.Get("revs"), list)!;

        private static JsObject Entry(JsObject settings, string list, string id) => (JsObject)((JsArray)settings.Get(list)!).Items.First(x => Js.IsString(Js.Get(x, "id"), id));

        private static JsObject Owners(JsObject doc) => (JsObject)doc.Get("owners")!;

        [Fact]
        public async Task GetSettingsShowsRevsEffectiveValuesAndLimits()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject s = await SettingsViewAsync(h);
            Assert.Equal(1, Js.ToNumber(Revs(s, "systems")));
            Assert.Equal(1, Js.ToNumber(Revs(s, "tags")));
            Assert.Equal(1, Js.ToNumber(Revs(s, "positions")));
            Assert.Equal(30, Js.ToNumber(At(s, "effective", "archiveAfterDays")));
            Assert.Equal(5, Js.ToNumber(At(s, "limits", "minRefreshSeconds")));
            Assert.Equal(new[] { Dana }, Strings(At(s, "systems", "0", "owners")));
            Assert.Equal(3, ((JsArray)s.Get("positions")!).Count);

            // a file saved before tags existed, and without the two parameters
            JsObject old = h.ReadFile(Settings);
            old.Remove("tags");
            old.Remove("archiveAfterDays");
            old.Remove("refreshSeconds");
            h.WriteFile(Settings, old);
            JsObject s2 = await SettingsViewAsync(h);
            Assert.Empty(((JsArray)s2.Get("tags")!).Items);
            Assert.Equal(JsNull.Instance, Js.Get(s2.Get("revs"), "tags"));
            Assert.Equal(JsNull.Instance, s2.Get("archiveAfterDays"));
            Assert.Equal(30, Js.ToNumber(At(s2, "effective", "refreshSeconds")));
        }

        [Fact]
        public async Task SystemsAreAddedRenamedHiddenAndRestored()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            string before = h.FileText(Settings);
            JsObject dry = await h.OkAsync("add_system", Args(("name", "חיוב"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("dirty"));
            Assert.Equal(before, h.FileText(Settings));

            JsObject added = await h.OkAsync("add_system", Args(("name", "  חיוב  "), ("note", "חדשה")), "saved");
            string id = Js.AsString(added.Get("systemId"))!;
            Assert.StartsWith("prd_", id);
            Assert.Equal("חיוב", Js.AsString(added.Get("name")));
            Assert.Equal(2, Js.ToNumber(added.Get("rev")));
            JsObject stored = (JsObject)((JsArray)At(h.ReadFile(Settings), "products", "list")!)[1];
            Assert.Equal("חיוב", Js.AsString(stored.Get("name")));
            Assert.False(Js.Truthy(stored.Get("hidden")));
            Assert.Equal(Eli, Js.AsString(At(h.ReadFile(Settings), "products", "by", "id")));
            Assert.Empty(((JsArray)Entry(await SettingsViewAsync(h), "systems", id).Get("owners")!).Items);

            // duplicates and blanks
            JsObject dup = await h.FailAsync("add_system", Args(("name", " גבייה ")), "invalid");
            Assert.Equal("duplicate", Js.AsString(dup.Get("code")));
            await h.FailAsync("add_system", Args(("name", "חיוב")), "invalid");
            await h.FailAsync("add_system", Args(("name", "   ")), "invalid");
            await h.OkAsync("add_system", Args(("name", "Billing Core")), "saved");
            JsObject up = await h.FailAsync("add_system", Args(("name", "BILLING core")), "invalid");
            Assert.Equal("duplicate", Js.AsString(up.Get("code")));

            // rename: unchanged before the rev check, conflict on an old rev, a taken name is refused
            int rev = (int)Js.ToNumber(Revs(await SettingsViewAsync(h), "systems"));
            Assert.Equal(3, rev);
            await h.OkAsync("rename_system", Args(("systemId", id), ("rev", 1), ("name", " חיוב ")), "unchanged");
            JsObject stale = await h.FailAsync("rename_system", Args(("systemId", id), ("rev", 2), ("name", "חיוב חדש")), "conflict");
            Assert.Equal(3, Js.ToNumber(At(stale, "conflicts", "0", "currentRev")));
            JsObject renamed = await h.OkAsync("rename_system", Args(("systemId", id), ("rev", 3), ("name", "חיוב חדש")), "saved");
            Assert.Equal("חיוב", Js.AsString(renamed.Get("previousName")));
            Assert.Equal(4, Js.ToNumber(renamed.Get("rev")));
            JsObject clash = await h.FailAsync("rename_system", Args(("systemId", id), ("rev", 4), ("name", " גבייה ")), "invalid");
            Assert.Equal("duplicate", Js.AsString(clash.Get("code")));
            await h.FailAsync("rename_system", Args(("systemId", id), ("name", "x")), "invalid"); // no rev
            await h.FailAsync("rename_system", Args(("systemId", "prd_nope0001"), ("rev", 4), ("name", "x")), "not-found");
            await h.FailAsync("rename_system", Args(("systemId", "abc"), ("rev", 4), ("name", "x")), "invalid");

            // hide and restore
            await h.OkAsync("set_system_hidden", Args(("systemId", id), ("rev", 4), ("hidden", true)), "saved");
            await h.OkAsync("set_system_hidden", Args(("systemId", id), ("rev", 5), ("hidden", true)), "unchanged");
            Assert.True(Js.Truthy(Entry(await SettingsViewAsync(h), "systems", id).Get("hidden")));
            string hiddenBefore = h.FileText(Settings);
            await h.OkAsync("set_system_hidden", Args(("systemId", id), ("rev", 5), ("hidden", false), ("dry_run", true)), "dry-run");
            Assert.Equal(hiddenBefore, h.FileText(Settings));
            await h.OkAsync("rename_system", Args(("systemId", id), ("rev", 5), ("name", "ישן")), "saved"); // a hidden system can be renamed, as on the page
            await h.OkAsync("set_system_hidden", Args(("systemId", id), ("rev", 6), ("hidden", false)), "saved");
            Assert.False(Js.Truthy(Entry(await SettingsViewAsync(h), "systems", id).Get("hidden")));
        }

        [Fact]
        public async Task OwnersAreAddedRemovedAndRestored()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            string prd = Stage3World.Product;
            string before = h.FileText(Settings);
            await h.OkAsync("add_system_owner", Args(("systemId", prd), ("userId", Eli), ("dry_run", true)), "dry-run");
            Assert.Equal(before, h.FileText(Settings));

            JsObject added = await h.OkAsync("add_system_owner", Args(("systemId", prd), ("userId", Eli)), "saved");
            Assert.Equal(new[] { Dana, Eli }, Strings(added.Get("owners")).OrderBy(x => x));
            JsObject el = (JsObject)Owners(h.ReadFile(Settings)).Get(prd + ":" + Eli)!;
            Assert.False(Js.Truthy(el.Get("hidden")));
            Assert.Equal(1, Js.ToNumber(el.Get("rev")));
            Assert.Equal(new[] { Dana, Eli }, Strings(At(await SettingsViewAsync(h), "systems", "0", "owners")).OrderBy(x => x));
            Assert.Equal(prd, Js.AsString(At(await h.OkAsync("whoami"), "ownedSystems", "0", "id")));
            await h.OkAsync("add_system_owner", Args(("systemId", prd), ("userId", Eli)), "unchanged");

            JsObject removed = await h.OkAsync("remove_system_owner", Args(("systemId", prd), ("userId", Eli)), "saved");
            Assert.Equal(new[] { Dana }, Strings(removed.Get("owners")));
            Assert.Empty(((JsArray)removed.Get("warnings")!).Items);
            Assert.True(Js.Truthy(((JsObject)Owners(h.ReadFile(Settings)).Get(prd + ":" + Eli)!).Get("hidden"))); // hidden, not deleted
            Assert.Empty(((JsArray)At(await h.OkAsync("whoami"), "ownedSystems")!).Items);
            await h.OkAsync("remove_system_owner", Args(("systemId", prd), ("userId", Eli)), "unchanged");
            await h.OkAsync("add_system_owner", Args(("systemId", prd), ("userId", Eli)), "saved");
            Assert.Equal(3, Js.ToNumber(((JsObject)Owners(h.ReadFile(Settings)).Get(prd + ":" + Eli)!).Get("rev")));

            // who can be an owner, and of what
            await h.FailAsync("add_system_owner", Args(("systemId", prd), ("userId", Stage3World.Pend)), "invalid");
            JsObject people = h.ReadFile("config/users.json");
            ((JsObject)people.Get("users")!).Set("usr_gone0001", ElementModel.NewElement(Js.Obj(("name", "הוסר"), ("nationalId", "000000034"), ("roles", new JsArray()), ("hidden", true)), McpHost.Dana, McpHost.T0));
            h.WriteFile("config/users.json", people);
            await h.FailAsync("add_system_owner", Args(("systemId", prd), ("userId", "usr_gone0001")), "invalid");
            await h.FailAsync("add_system_owner", Args(("systemId", prd), ("userId", "usr_nope0001")), "not-found");
            await h.FailAsync("add_system_owner", Args(("systemId", "prd_nope0001"), ("userId", Eli)), "not-found");
            await h.FailAsync("add_system_owner", Args(("systemId", prd), ("userId", "dana")), "invalid");

            // the last owner can go, with a warning
            await h.OkAsync("remove_system_owner", Args(("systemId", prd), ("userId", Eli)), "saved");
            JsObject last = await h.OkAsync("remove_system_owner", Args(("systemId", prd), ("userId", Dana)), "saved");
            Assert.Single(((JsArray)last.Get("warnings")!).Items);

            // a hidden system has no owner changes (the page shows owners of visible systems only)
            int rev = (int)Js.ToNumber(Revs(await SettingsViewAsync(h), "systems"));
            await h.OkAsync("set_system_hidden", Args(("systemId", prd), ("rev", rev), ("hidden", true)), "saved");
            await h.FailAsync("add_system_owner", Args(("systemId", prd), ("userId", Eli)), "invalid");
            await h.FailAsync("remove_system_owner", Args(("systemId", prd), ("userId", Eli)), "invalid");
        }

        [Fact]
        public async Task TeamLeadsAreAddedRemovedAndDeleted()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            string prd = Stage3World.Product;
            JsObject added = await h.OkAsync("add_system_team_lead", Args(("systemId", prd), ("userId", Eli)), "saved");
            Assert.Equal(new[] { Eli }, Strings(added.Get("teamLeads")));
            Assert.Equal(new[] { Eli }, Strings(At(await SettingsViewAsync(h), "systems", "0", "teamLeads")));
            Assert.Equal(prd, Js.AsString(At(await h.OkAsync("whoami"), "teamLeadSystems", "0", "id")));
            await h.OkAsync("add_system_team_lead", Args(("systemId", prd), ("userId", Eli)), "unchanged");
            await h.FailAsync("add_system_team_lead", Args(("systemId", prd), ("userId", Stage3World.Pend)), "invalid");
            JsObject removed = await h.OkAsync("remove_system_team_lead", Args(("systemId", prd), ("userId", Eli)), "saved");
            Assert.Empty(Strings(removed.Get("teamLeads")));
            await h.OkAsync("delete_system_team_lead", Args(("systemId", prd), ("userId", Eli), ("confirm", true)), "saved");
            Assert.False(((JsObject)h.ReadFile(Settings).Get("leads")!).Has(prd + ":" + Eli));
        }

        [Fact]
        public async Task AFileWithoutOwnersGetsTheMapOnTheFirstOwner()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject file = h.ReadFile(Settings);
            file.Remove("owners");
            h.WriteFile(Settings, file);
            await h.OkAsync("add_system_owner", Args(("systemId", Stage3World.Product), ("userId", Dana)), "saved");
            Assert.Equal(new[] { Dana }, Strings(At(await SettingsViewAsync(h), "systems", "0", "owners")));
            Assert.NotNull(h.ReadFile(Settings).Get("owners"));
        }

        [Fact]
        public async Task TagsAreAddedRenamedAndDeletedOnlyWithConfirm()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject added = await h.OkAsync("add_tag", Args(("name", " דחוף ")), "saved");
            string id = Js.AsString(added.Get("tagId"))!;
            Assert.StartsWith("tag_", id);
            Assert.Equal(2, Js.ToNumber(added.Get("rev")));
            JsObject dup = await h.FailAsync("add_tag", Args(("name", "דחוף")), "invalid");
            Assert.Equal("duplicate", Js.AsString(dup.Get("code")));
            string second = Js.AsString((await h.OkAsync("add_tag", Args(("name", "Q1")), "saved")).Get("tagId"))!;

            await h.OkAsync("rename_tag", Args(("tagId", id), ("rev", 1), ("name", "דחוף")), "unchanged");
            await h.FailAsync("rename_tag", Args(("tagId", id), ("rev", 2), ("name", "מהיר")), "conflict"); // the list is at rev 3
            Assert.Equal("duplicate", Js.AsString((await h.FailAsync("rename_tag", Args(("tagId", id), ("rev", 3), ("name", "q1")), "invalid")).Get("code")));
            JsObject renamed = await h.OkAsync("rename_tag", Args(("tagId", id), ("rev", 3), ("name", "מהיר")), "saved");
            Assert.Equal("דחוף", Js.AsString(renamed.Get("previousName")));
            await h.FailAsync("rename_tag", Args(("tagId", "tag_nope0001"), ("rev", 4), ("name", "x")), "not-found");

            // an active version holds the tag
            JsObject version = w.Doc();
            ((JsObject)((JsObject)version.Get("meta")!).Get("tags")!).Set("value", Js.StringArray(new[] { id }));
            h.WriteFile("versions/" + w.File, version);

            string before = h.FileText(Settings);
            JsObject refused = await h.FailAsync("delete_tag", Args(("tagId", id), ("rev", 4)), "invalid");
            Assert.Contains("confirm", Js.AsString(refused.Get("message")));
            Assert.Equal(before, h.FileText(Settings));
            JsObject dry = await h.OkAsync("delete_tag", Args(("tagId", id), ("rev", 4), ("dry_run", true)), "dry-run"); // no confirm needed for a dry run
            Assert.Equal(1, Js.ToNumber(dry.Get("activeVersionsHoldingIt")));
            Assert.Equal(before, h.FileText(Settings));
            await h.FailAsync("delete_tag", Args(("tagId", id), ("rev", 3), ("confirm", true)), "conflict");
            JsObject deleted = await h.OkAsync("delete_tag", Args(("tagId", id), ("rev", 4), ("confirm", true)), "saved");
            Assert.Equal("מהיר", Js.AsString(deleted.Get("name")));
            Assert.Equal(new[] { second }, ((JsArray)(await SettingsViewAsync(h)).Get("tags")!).Items.Select(t => Js.AsString(Js.Get(t, "id"))!));
            await h.FailAsync("delete_tag", Args(("tagId", id), ("rev", 5), ("confirm", true)), "not-found");
            // the version file is untouched and still holds the (now unknown) id
            Assert.Equal(new[] { id }, Strings(At(h.ReadFile("versions/" + w.File), "meta", "tags", "value")));
        }

        [Fact]
        public async Task ATagListThatDoesNotExistYetIsCreatedByTheFirstTag()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject file = h.ReadFile(Settings);
            file.Remove("tags");
            h.WriteFile(Settings, file);
            JsObject added = await h.OkAsync("add_tag", Args(("name", "ראשונה")), "saved");
            Assert.Equal(1, Js.ToNumber(added.Get("rev")));
            Assert.Single(((JsArray)At(h.ReadFile(Settings), "tags", "list")!).Items);
        }

        [Fact]
        public async Task PositionsAreAddedRenamedAndHidden()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject added = await h.OkAsync("add_position", Args(("name", " ראש צוות ")), "saved");
            string lead = Js.AsString(added.Get("positionId"))!;
            Assert.Matches("^pos_[a-z0-9]{8}$", lead);
            Assert.Equal(2, Js.ToNumber(added.Get("rev")));
            JsObject stored = (JsObject)((JsArray)At(h.ReadFile(Settings), "roles", "list")!).Items.Last(); // an old file keeps the `roles` key
            Assert.Equal(lead, Js.AsString(stored.Get("id")));
            Assert.Equal("ראש צוות", Js.AsString(stored.Get("name")));
            Assert.Equal("ראש צוות", Js.AsString(Entry(await SettingsViewAsync(h), "positions", lead).Get("name")));

            await h.FailAsync("add_position", Args(("name", "  ")), "invalid");
            foreach (string taken in new[] { " qa ", "ראש צוות" }) // another position has the name, ignoring case
                Assert.Equal("duplicate", Js.AsString((await h.FailAsync("add_position", Args(("name", taken)), "invalid")).Get("code")));

            await h.OkAsync("rename_position", Args(("positionId", lead), ("rev", 2), ("name", "ראש צוות")), "unchanged");
            await h.FailAsync("rename_position", Args(("positionId", lead), ("rev", 1), ("name", "מוביל")), "conflict");
            Assert.Equal("duplicate", Js.AsString((await h.FailAsync("rename_position", Args(("positionId", lead), ("rev", 2), ("name", "Qa")), "invalid")).Get("code")));
            JsObject renamed = await h.OkAsync("rename_position", Args(("positionId", lead), ("rev", 2), ("name", "מוביל")), "saved");
            Assert.Equal("ראש צוות", Js.AsString(renamed.Get("previousName")));
            await h.FailAsync("rename_position", Args(("positionId", "nope"), ("rev", 3), ("name", "x")), "not-found");

            // a hidden position keeps its name taken
            await h.OkAsync("set_position_hidden", Args(("positionId", lead), ("rev", 3), ("hidden", true)), "saved");
            await h.FailAsync("add_position", Args(("name", "מוביל")), "invalid");

            // hiding returns the usage; users, templates and versions keep working
            JsObject hid = await h.OkAsync("set_position_hidden", Args(("positionId", "dev"), ("rev", 4), ("hidden", true)), "saved");
            Assert.True(Js.ToNumber(At(hid, "usage", "users")) >= 2);
            Assert.Equal(1, Js.ToNumber(At(hid, "usage", "templates")));
            Assert.Equal(1, Js.ToNumber(At(hid, "usage", "versions")));
            await h.OkAsync("set_position_hidden", Args(("positionId", "dev"), ("rev", 5), ("hidden", true)), "unchanged");
            await h.OkAsync("set_position_hidden", Args(("positionId", "dev"), ("rev", 5), ("hidden", false)), "saved");
            Assert.False(Js.Truthy(Entry(await SettingsViewAsync(h), "positions", "dev").Get("hidden")));
        }

        [Fact]
        public async Task ASchemaTwoFileKeepsItsFrozenRolesMirror()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject file = h.ReadFile(Settings);
            JsObject frozen = (JsObject)Js.DeepClone(file.Get("roles"))!;
            file.Set("schemaVersion", 2);
            file.Set("positions", Js.DeepClone(file.Get("roles")));
            h.WriteFile(Settings, file);
            await h.OkAsync("add_position", Args(("name", "חדש")), "saved");
            JsObject after = h.ReadFile(Settings);
            Assert.Equal(4, ((JsArray)At(after, "positions", "list")!).Count);
            Assert.Equal(JsonWriter.Stringify(frozen, 2), JsonWriter.Stringify(after.Get("roles"), 2));
            Assert.Equal(4, ((JsArray)(await SettingsViewAsync(h)).Get("positions")!).Count);
        }

        [Fact]
        public async Task APositionInUseCannotBeDeletedButAFreeOneCan()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            JsObject usage = await h.OkAsync("get_position_usage", Args(("positionId", "dev")));
            Assert.True(Js.Truthy(usage.Get("inUse")));
            Assert.Equal(3, Js.ToNumber(At(usage, "usage", "users"))); // Eli, Noa and the pending user (the page counts every visible user)
            Assert.Equal(1, Js.ToNumber(At(usage, "usage", "templates")));
            Assert.Equal(1, Js.ToNumber(At(usage, "usage", "versions")));
            JsObject ops = await h.OkAsync("get_position_usage", Args(("positionId", "ops")));
            Assert.False(Js.Truthy(ops.Get("inUse")));
            Assert.True(Js.Truthy(ops.Get("hidden")));
            await h.FailAsync("get_position_usage", Args(("positionId", "nope")), "not-found");

            string before = h.FileText(Settings);
            await h.FailAsync("delete_position", Args(("positionId", "ops"), ("rev", 1)), "invalid"); // no confirm
            JsObject blocked = await h.FailAsync("delete_position", Args(("positionId", "dev"), ("rev", 1), ("confirm", true)), "invalid");
            Assert.Equal("in_use", Js.AsString(blocked.Get("code")));
            Assert.Equal(3, Js.ToNumber(At(blocked, "usage", "users")));
            Assert.Equal(before, h.FileText(Settings));
            await h.FailAsync("delete_position", Args(("positionId", "dev"), ("rev", 1), ("dry_run", true)), "invalid"); // blocked also as a dry run
            Assert.Equal(before, h.FileText(Settings));

            await h.OkAsync("delete_position", Args(("positionId", "ops"), ("rev", 1), ("dry_run", true)), "dry-run");
            Assert.Equal(before, h.FileText(Settings));
            await h.FailAsync("delete_position", Args(("positionId", "ops"), ("rev", 7), ("confirm", true)), "conflict");
            JsObject deleted = await h.OkAsync("delete_position", Args(("positionId", "ops"), ("rev", 1), ("confirm", true)), "saved");
            Assert.NotEmpty(((JsArray)deleted.Get("warnings")!).Items);
            Assert.Equal(new[] { "qa", "dev" }, ((JsArray)(await SettingsViewAsync(h)).Get("positions")!).Items.Select(p => Js.AsString(Js.Get(p, "id"))!));
            await h.FailAsync("delete_position", Args(("positionId", "ops"), ("rev", 2), ("confirm", true)), "not-found");

            // hidden users do not count (as on the page): Eli and Noa are hidden, only the pending user holds dev now, the template and the version still do
            JsObject users = h.ReadFile("config/users.json");
            ((JsObject)((JsObject)users.Get("users")!).Get(Eli)!).Set("hidden", true);
            ((JsObject)((JsObject)users.Get("users")!).Get(Stage3World.Noa)!).Set("hidden", true);
            h.WriteFile("config/users.json", users);
            h.ActAs(Dana); // the gate refuses a hidden user: act as a visible one
            JsObject again = await h.OkAsync("get_position_usage", Args(("positionId", "dev")));
            Assert.Equal(1, Js.ToNumber(At(again, "usage", "users")));
            Assert.Equal(1, Js.ToNumber(At(again, "usage", "templates")));
            Assert.Equal(1, Js.ToNumber(At(await h.OkAsync("get_position_usage", Args(("positionId", "qa"))), "usage", "users"))); // only Dana holds qa now
        }

        [Fact]
        public async Task ParametersAreValidatedAndSet()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            await h.FailAsync("set_settings_parameters", Args(), "invalid");
            foreach (JsValue bad in new JsValue[] { 0, -1, 1.5, "7", true })
                Assert.Equal("archiveAfterDays", Js.AsString((await h.FailAsync("set_settings_parameters", Args(("archiveAfterDays", bad)), "invalid")).Get("code")));
            foreach (JsValue bad in new JsValue[] { 4, 0, -5, "9", false })
                Assert.Equal("refreshSeconds", Js.AsString((await h.FailAsync("set_settings_parameters", Args(("refreshSeconds", bad)), "invalid")).Get("code")));
            await h.FailAsync("set_settings_parameters", Args(("archiveAfterDays", 10), ("other", 1)), "invalid");

            string before = h.FileText(Settings);
            await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 30), ("refreshSeconds", 30)), "unchanged");
            JsObject dry = await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 45), ("dry_run", true)), "dry-run");
            Assert.Equal(45, Js.ToNumber(dry.Get("archiveAfterDays")));
            Assert.Equal(before, h.FileText(Settings));

            JsObject saved = await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 45), ("refreshSeconds", 7.5), ("note", "יומי")), "saved");
            Assert.Equal(30, Js.ToNumber(At(saved, "changed", "archiveAfterDays", "from")));
            Assert.Equal(7.5, Js.ToNumber(saved.Get("refreshSeconds")));
            JsObject file = h.ReadFile(Settings);
            Assert.Equal(45, Js.ToNumber(file.Get("archiveAfterDays")));
            Assert.Equal(7.5, Js.ToNumber(file.Get("refreshSeconds")));
            JsObject view = await SettingsViewAsync(h);
            Assert.Equal(45, Js.ToNumber(At(view, "effective", "archiveAfterDays")));
            JsObject part = await h.OkAsync("set_settings_parameters", Args(("refreshSeconds", 5)), "saved");
            Assert.Equal(1, ((JsObject)part.Get("changed")!).Count);
            Assert.Equal(45, Js.ToNumber(h.ReadFile(Settings).Get("archiveAfterDays")));

            // a value equal to the one in effect is unchanged even when the file has no such key
            JsObject bare = h.ReadFile(Settings);
            bare.Remove("archiveAfterDays");
            h.WriteFile(Settings, bare);
            await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 30)), "unchanged");
            Assert.Null(h.ReadFile(Settings).Get("archiveAfterDays"));
        }

        [Fact]
        public async Task TheAuthorizerDecidesWhoMayChangeWhat()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            h.ActAs(Dana);
            Grant(h, "products.manage");
            Assert.Equal("on", Js.AsString((await h.OkAsync("whoami")).Get("enforcement")));
            string before = h.FileText(Settings);
            await h.OkAsync("add_system", Args(("name", "חדשה"), ("dry_run", true)), "dry-run");
            await h.OkAsync("add_tag", Args(("name", "תגית")), "saved");
            await h.OkAsync("add_system_owner", Args(("systemId", Stage3World.Product), ("userId", Eli)), "saved");
            JsObject denied = await h.FailAsync("add_position", Args(("name", "חדש")), "forbidden");
            Assert.Contains("settings.manage", Js.AsString(denied.Get("message")));
            await h.FailAsync("add_position", Args(("name", "חדש"), ("dry_run", true)), "forbidden");
            await h.FailAsync("set_settings_parameters", Args(("archiveAfterDays", 40)), "forbidden");
            await h.FailAsync("delete_position", Args(("positionId", "ops"), ("rev", 1), ("confirm", true)), "forbidden");
            Assert.NotEqual(before, h.FileText(Settings));
            Assert.Null(h.ReadFile(Settings).Get("positions"));
            Assert.Equal(30, Js.ToNumber(h.ReadFile(Settings).Get("archiveAfterDays")));

            Grant(h, "settings.manage");
            await h.OkAsync("add_position", Args(("name", "חדש")), "saved");
            await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 40)), "saved");
            JsObject sys = await h.FailAsync("add_system", Args(("name", "אחרת")), "forbidden");
            Assert.Contains("products.manage", Js.AsString(sys.Get("message")));
            await h.FailAsync("add_tag", Args(("name", "אחרת")), "forbidden");
            await h.FailAsync("remove_system_owner", Args(("systemId", Stage3World.Product), ("userId", Eli)), "forbidden");

            Grant(h);
            await h.FailAsync("set_settings_parameters", Args(("refreshSeconds", 9)), "forbidden");
            await h.FailAsync("add_system", Args(("name", "ללא הרשאה")), "forbidden");
        }

        [Fact]
        public async Task ALostRaceIsAConflictAndNeverAnOverwrite()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            h.ActAsRacing(Eli, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Dana, "add_system", Args(("name", "של דנה")), 71);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            await h.FailAsync("add_system", Args(("name", "של אלי")), "conflict");
            Assert.Equal(new[] { "גבייה", "של דנה" }, ((JsArray)At(h.ReadFile(Settings), "products", "list")!).Items.Select(p => Js.AsString(Js.Get(p, "name"))!));

            bool raced = false;
            h.ActAsRacing(Eli, async (method, body) =>
            {
                if (method != "save" || raced) return;
                raced = true;
                JsObject other = await h.AsAnotherAsync(Dana, "rename_system", Args(("systemId", Stage3World.Product), ("rev", 2), ("name", "שם של דנה")), 72);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            JsObject lost = await h.FailAsync("rename_system", Args(("systemId", Stage3World.Product), ("rev", 2), ("name", "שם של אלי")), "conflict");
            Assert.NotNull(lost.Get("conflicts"));
            Assert.Equal("שם של דנה", Js.AsString(At(h.ReadFile(Settings), "products", "list", "0", "name")));
        }

        [Fact]
        public async Task OnlyTheSettingsFileIsEverWritten()
        {
            Stage3World w = await WorldAsync(Eli);
            await using McpHost h = w.H;
            var writes = new List<string>();
            h.ActAsRacing(Eli, (method, body) =>
            {
                if (method is not ("readJson" or "loadDir" or "list")) writes.Add(method + " " + Js.AsString(body.Get("path")));
                return Task.CompletedTask;
            });
            string users = h.FileText("config/users.json");
            Assert.False(h.Exists("config/permissions.json"));
            await h.OkAsync("add_system", Args(("name", "א")), "saved");
            await h.OkAsync("add_system_owner", Args(("systemId", Stage3World.Product), ("userId", Eli)), "saved");
            await h.OkAsync("add_tag", Args(("name", "ת")), "saved");
            string pos = Js.AsString((await h.OkAsync("add_position", Args(("name", "פ")), "saved")).Get("positionId"))!;
            await h.OkAsync("set_settings_parameters", Args(("archiveAfterDays", 12)), "saved");
            await h.OkAsync("set_position_hidden", Args(("positionId", pos), ("rev", 2), ("hidden", true)), "saved");
            await h.OkAsync("delete_position", Args(("positionId", pos), ("rev", 3), ("confirm", true), ("dry_run", true)), "dry-run");
            Assert.NotEmpty(writes);
            Assert.All(writes, x => Assert.True(x is "save config/settings.json" or "checkSave config/settings.json", x));
            Assert.Equal(users, h.FileText("config/users.json"));
            Assert.False(h.Exists("config/permissions.json"));
        }
    }
}
