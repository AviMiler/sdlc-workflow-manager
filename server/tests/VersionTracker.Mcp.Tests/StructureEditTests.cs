// The stage-4b tools that define stages and fields, against the real API over a temp folder (docs/MCP_STAGE4B_PLAN.md): get_version_structure, add_version_stage, update_version_stage, add_version_field and update_version_field (validation, revs, performers, saved options kept hidden, per-position fields, warnings, needs-note, a lost race), read back through the page-shaped tools.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class StructureEditTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;

        private static JsValue Dev1() => Js.StringArray(new[] { "dev" });

        [Fact]
        public async Task TheStructureShowsHiddenThingsAndTheRevsTheToolsTake()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject s = await StructureAsync(w);
            JsObject main = MainStage(s);
            Assert.Equal(1, Js.ToNumber(main.Get("rev")));
            Assert.Equal(26, FieldIds(main).Length); // the heading, 24 fields and the hidden one, as the tab shows with "הצג מוסתרים"
            Assert.True(Js.Truthy(Field(s, w.Id("hiddenText")).Get("hidden")));
            JsObject task = Field(s, w.Id("task"));
            Assert.Equal(1, Js.ToNumber(task.Get("defRev")));
            Assert.Equal(1, Js.ToNumber(task.Get("accessRev")));
            Assert.Equal(new[] { "dev" }, Strings(task.Get("performers")));
            Assert.False(Js.Truthy(task.Get("hasValue")));
            Assert.True(Js.Truthy(task.Get("fromTemplate")));
            Assert.True(Js.Truthy(Field(s, w.Id("head")).Get("displayOnly")));
            Assert.Equal(1, Js.ToNumber(At(s, "rules", "rev")));
            Assert.Empty(((JsArray)s.Get("problems")!).Items);
            Assert.Empty(((JsArray)s.Get("unstaffedPositions")!).Items);
            Assert.Empty(((JsArray)s.Get("fieldsWithoutPerformers")!).Items);
            Assert.Equal(JsNull.Instance, main.Get("targetDate"));

            JsObject forGate = await StructureAsync(w, w.Id("gate"));
            string[] candidates = ((JsArray)At(forGate, "dependencyCandidates", "candidates")!).Items.Select(c => Js.AsString(Js.Get(c, "id"))!).ToArray();
            Assert.Contains(w.Id("task"), candidates);
            Assert.DoesNotContain(w.Id("gate"), candidates);
            Assert.DoesNotContain(w.Id("head"), candidates);
            Assert.DoesNotContain(w.Id("hiddenText"), candidates);
            Assert.Empty(((JsArray)At(await StructureAsync(w, Js.AsString(main.Get("id"))), "dependencyCandidates", "candidates")!).Items);
            await h.FailAsync("get_version_structure", Args(w, ("candidatesFor", "itm_nope0001")), "not-found");
            await h.FailAsync("get_version_structure", Args(w, ("candidatesFor", "abc")), "invalid");
            await h.FailAsync("get_version_structure", Js.Obj(("file", "nope.json")), "not-found");
        }

        [Fact]
        public async Task AStageIsAddedUpdatedAndKeptOutOfCycles()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string mainId = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            string before = w.Text();
            JsObject dry = await h.OkAsync("add_version_stage", Args(w, ("title", "בדיקות קבלה"), ("dry_run", true)), "dry-run");
            Assert.NotNull(dry.Get("dirty"));
            Assert.Equal(before, w.Text());

            JsObject added = await h.OkAsync("add_version_stage", Args(w, ("title", " בדיקות קבלה "), ("description", "לפני השחרור"), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", mainId), ("mode", "warn")) }))), "saved");
            string stageId = Js.AsString(added.Get("stageId"))!;
            Assert.Equal(20, Js.ToNumber(added.Get("order")));
            JsObject stored = StoredStage(w.Doc(), stageId);
            Assert.Equal("בדיקות קבלה", Js.AsString(At(stored, "def", "title")));
            Assert.Equal(1, Js.ToNumber(At(stored, "def", "rev")));
            Assert.Null(stored.Get("origin"));
            Assert.Empty(((JsArray)stored.Get("items")!).Items);
            Assert.Equal(mainId, Js.AsString(At(stored, "def", "dependsOn", "0", "stageId")));
            Assert.Equal(2, ((JsArray)At((await h.OkAsync("get_version", Args(w))).Get("version"), "stages")!).Count);

            await h.FailAsync("add_version_stage", Args(w, ("title", "   ")), "invalid");
            JsObject bad = await h.FailAsync("add_version_stage", Args(w, ("title", "x"), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", "stg_nope0001"), ("mode", "block")) }))), "invalid");
            Assert.Contains(((JsArray)bad.Get("problems")!).Items, p => Js.IsString(Js.Get(p, "code"), "dependency"));
            await h.FailAsync("add_version_stage", Args(w, ("title", "x"), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", mainId), ("mode", "never")) }))), "invalid");

            // update: rev, text, dependencies (a cycle is refused), unchanged
            JsObject u = await h.OkAsync("update_version_stage", Args(w, ("stageId", stageId), ("rev", 1), ("title", "קבלה"), ("description", "")), "saved");
            Assert.Equal("קבלה", Js.AsString(At(StoredStage(w.Doc(), stageId), "def", "title")));
            Assert.Equal(2, Js.ToNumber(At(StoredStage(w.Doc(), stageId), "def", "rev")));
            await h.OkAsync("update_version_stage", Args(w, ("stageId", stageId), ("rev", 2), ("title", "קבלה")), "unchanged");
            JsObject stale = await h.FailAsync("update_version_stage", Args(w, ("stageId", stageId), ("rev", 1), ("title", "אחר")), "conflict");
            Assert.Equal("קבלה", Js.AsString(At(stale, "conflicts", "0", "current", "title")));
            JsObject cycle = await h.FailAsync("update_version_stage", Args(w, ("stageId", mainId), ("rev", 1), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("stageId", stageId), ("mode", "block")) }))), "invalid");
            Assert.Contains("cycle", Js.AsString(At(cycle, "problems", "0", "message"))!);
            await h.FailAsync("update_version_stage", Args(w, ("stageId", mainId), ("rev", 1)), "invalid");
            await h.FailAsync("update_version_stage", Args(w, ("stageId", "stg_nope0001"), ("rev", 1), ("title", "x")), "not-found");
            await h.FailAsync("update_version_stage", Args(w, ("stageId", mainId), ("title", "x")), "invalid"); // no rev
            Assert.NotNull(u.Get("applied"));
        }

        [Fact]
        public async Task AFieldIsAddedWithItsPerformersAndAnEmptyValue()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string stageId = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            JsObject Add(params (string, JsValue?)[] more) => Args(w, new (string, JsValue?)[] { ("stageId", stageId) }.Concat(more).ToArray());
            string before = w.Text();
            await h.OkAsync("add_version_field", Add(("type", "text"), ("label", "ענף חדש"), ("performers", Dev1()), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());

            JsObject added = await h.OkAsync("add_version_field", Add(("type", "text"), ("label", " ענף חדש "), ("help", "שם הענף"), ("requirement", "block"), ("performers", Dev1()), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", w.Id("task")), ("mode", "warn")) }))), "saved");
            string id = Js.AsString(added.Get("fieldId"))!;
            Assert.Equal(1, Js.ToNumber(added.Get("defRev")));
            Assert.Equal(1, Js.ToNumber(added.Get("accessRev")));
            JsObject item = Stage3World.ItemOf(w.Doc(), id);
            Assert.Null(item.Get("origin"));
            Assert.Equal("ענף חדש", Js.AsString(At(item, "def", "label")));
            Assert.Equal("block", Js.AsString(At(item, "def", "requirement")));
            Assert.Equal(1, Js.ToNumber(At(item, "def", "rev")));
            Assert.Equal(1, Js.ToNumber(At(item, "access", "rev")));
            Assert.Equal(new[] { "dev" }, Strings(At(item, "access", "performers")));
            Assert.Equal(1, Js.ToNumber(At(item, "value", "rev")));
            Assert.Equal(0, ((JsObject)At(item, "value", "data")!).Count);
            Assert.Equal(w.Id("task"), Js.AsString(At(item, "def", "dependsOn", "0", "itemId")));
            Assert.Equal(id, FieldIds(MainStage(await StructureAsync(w))).Last()); // placed after the last field

            // the page-shaped tools see it: a state, and it can be filled right away
            JsObject got = (JsObject)(await h.OkAsync("get_field", Args(w, ("fieldId", id)))).Get("field")!;
            Assert.Equal("text", Js.AsString(got.Get("type")));
            JsObject filled = await h.OkAsync("set_field_value", Args(w, ("fieldId", id), ("rev", 1), ("value", Js.Obj(("text", "main")))), "saved");
            Assert.Equal("main", Js.AsString(At(Stage3World.ItemOf(w.Doc(), id), "value", "data", "text")));
            Assert.NotNull(filled);

            // a display-only field takes no performers and has no value
            JsObject head = await h.OkAsync("add_version_field", Add(("type", "heading"), ("label", ""), ("config", Js.Obj(("text", "אזור חדש")))), "saved");
            JsObject headItem = Stage3World.ItemOf(w.Doc(), Js.AsString(head.Get("fieldId"))!);
            Assert.Null(headItem.Get("access"));
            Assert.Null(headItem.Get("value"));
            Assert.Null(head.Get("accessRev"));
            await h.OkAsync("add_version_field", Add(("type", "select"), ("label", "סוג"), ("performers", Js.StringArray(new[] { "dev", "qa" })), ("config", Js.Obj(("options", new JsArray(new JsValue[] { Js.Obj(("label", "א")), Js.Obj(("label", "ב")) }))))), "saved");
        }

        [Fact]
        public async Task AFieldThatBreaksTheRulesIsRefusedBeforeAnythingIsWritten()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            string stageId = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            JsObject Add(params (string, JsValue?)[] more) => Args(w, new (string, JsValue?)[] { ("stageId", stageId) }.Concat(more).ToArray());
            string before = w.Text();
            async Task<JsObject> Refused(params (string, JsValue?)[] more) => await h.FailAsync("add_version_field", Add(more), "invalid");
            await Refused(("type", "text"), ("label", "x")); // no performers
            await Refused(("type", "heading"), ("label", ""), ("config", Js.Obj(("text", "t"))), ("performers", Dev1()));
            await Refused(("type", "nope"), ("label", "x"), ("performers", Dev1()));
            JsObject blank = await Refused(("type", "text"), ("label", "  "), ("performers", Dev1()));
            Assert.Contains(((JsArray)blank.Get("problems")!).Items, p => Js.IsString(Js.Get(p, "code"), "field"));
            JsObject unknown = await Refused(("type", "text"), ("label", "x"), ("performers", Js.StringArray(new[] { "nobody" })));
            Assert.Contains(((JsArray)unknown.Get("problems")!).Items, p => Js.IsString(Js.Get(p, "code"), "unknown-position"));
            JsObject hiddenPosition = await Refused(("type", "text"), ("label", "x"), ("performers", Js.StringArray(new[] { "ops" })));
            Assert.Contains(((JsArray)hiddenPosition.Get("problems")!).Items, p => Js.IsString(Js.Get(p, "code"), "hidden-position"));
            await Refused(("type", "gonogo"), ("label", "x"), ("performers", "all"));
            await Refused(("type", "approval"), ("label", "x"), ("performers", "all"), ("approvalMode", "all"));
            await Refused(("type", "select"), ("label", "x"), ("performers", Dev1())); // no options
            await Refused(("type", "text"), ("label", "x"), ("performers", Dev1()), ("config", Js.Obj(("pattern", "("))));
            await Refused(("type", "text"), ("label", "x"), ("performers", Dev1()), ("requirement", "must"));
            await Refused(("type", "text"), ("label", "x"), ("performers", Dev1()), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", w.Id("head")), ("mode", "block")) }))); // a heading cannot be waited for
            await Refused(("type", "text"), ("label", "x"), ("performers", Dev1()), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", w.Id("hiddenText")), ("mode", "block")) })));
            await Refused(("type", "text"), ("label", "x"), ("performers", Dev1()), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", "itm_nope0001"), ("mode", "block")) })));
            await h.FailAsync("add_version_field", Add(("type", "text"), ("label", "x"), ("performers", Dev1()), ("stageId", "stg_nope0001")), "not-found");
            Assert.Equal(before, w.Text());
        }

        [Fact]
        public async Task APerPositionFieldClearsAllowNAAndAnUnstaffedPositionIsWarnedAbout()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject settings = h.ReadFile("config/settings.json");
            ((JsArray)Js.Get(settings.Get("roles"), "list")!).Add(Js.Obj(("id", "sec"), ("name", "אבטחה")));
            h.WriteFile("config/settings.json", settings);
            string stageId = Js.AsString(MainStage(await StructureAsync(w)).Get("id"))!;
            JsObject r = await h.OkAsync("add_version_field", Args(w, ("stageId", stageId), ("type", "gonogo"), ("label", "החלטת אבטחה"), ("allowNA", true), ("performers", Js.StringArray(new[] { "sec", "qa" }))), "saved");
            Assert.False(Js.Truthy(At(Stage3World.ItemOf(w.Doc(), Js.AsString(r.Get("fieldId"))!), "def", "allowNA")));
            string[] warnings = Strings(r.Get("warnings"));
            Assert.Contains(warnings, x => x.Contains("allowNA"));
            Assert.Contains(warnings, x => x.Contains("sec") && x.Contains("assign_team"));
            JsObject s = await StructureAsync(w);
            Assert.Equal(new[] { "sec" }, Strings(s.Get("unstaffedPositions")));
            Assert.Equal(new[] { "sec" }, Strings(Field(s, Js.AsString(r.Get("fieldId"))!).Get("waitingForStaffing")));
        }

        [Fact]
        public async Task AFieldIsUpdatedWithItsRevsAndPerformers()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject Up(string key, params (string, JsValue?)[] more) => Args(w, new (string, JsValue?)[] { ("fieldId", w.Id(key)) }.Concat(more).ToArray());
            string before = w.Text();
            await h.OkAsync("update_version_field", Up("text", ("defRev", 1), ("label", "ענף ראשי"), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.Text());
            JsObject saved = await h.OkAsync("update_version_field", Up("text", ("defRev", 1), ("label", " ענף ראשי "), ("help", "עזרה"), ("requirement", "block"), ("allowNA", true), ("config", Js.Obj(("placeholder", "main")))), "saved");
            JsObject def = StoredDef(w.Doc(), w.Id("text"));
            Assert.Equal("ענף ראשי", Js.AsString(def.Get("label")));
            Assert.Equal("main", Js.AsString(At(def, "config", "placeholder")));
            Assert.Equal("^[A-Z]+$", Js.AsString(At(def, "config", "pattern"))); // the other config keys stay
            Assert.Equal(2, Js.ToNumber(def.Get("rev")));
            Assert.NotNull(saved.Get("applied"));
            await h.OkAsync("update_version_field", Up("text", ("defRev", 2), ("label", "ענף ראשי")), "unchanged");
            JsObject stale = await h.FailAsync("update_version_field", Up("text", ("defRev", 1), ("label", "אחר")), "conflict");
            Assert.Equal(2, Js.ToNumber(At(stale, "conflicts", "0", "currentRev")));

            // performers: accessRev needed; stale accessRev; the fields value and its rev are untouched
            await h.FailAsync("update_version_field", Up("text", ("defRev", 2), ("performers", Js.StringArray(new[] { "qa" }))), "invalid");
            await h.FailAsync("update_version_field", Up("text", ("defRev", 2), ("accessRev", 7), ("performers", Js.StringArray(new[] { "qa" }))), "conflict");
            JsObject moved = await h.OkAsync("update_version_field", Up("text", ("defRev", 2), ("accessRev", 1), ("performers", Js.StringArray(new[] { "qa", "dev" }))), "saved");
            Assert.Equal(new[] { "qa", "dev" }, Strings(At(Stage3World.ItemOf(w.Doc(), w.Id("text")), "access", "performers")));
            Assert.Equal(2, Js.ToNumber(At(Stage3World.ItemOf(w.Doc(), w.Id("text")), "access", "rev")));
            Assert.Equal(1, Js.ToNumber(At(Stage3World.ItemOf(w.Doc(), w.Id("text")), "value", "rev")));
            Assert.NotNull(moved);
            await h.OkAsync("update_version_field", Up("text", ("defRev", 2), ("accessRev", 2), ("performers", "all")), "saved");
            await h.OkAsync("update_version_field", Up("text", ("defRev", 2), ("accessRev", 3), ("performers", "all")), "unchanged");
            await h.FailAsync("update_version_field", Up("text", ("defRev", 2), ("accessRev", 3), ("performers", Js.StringArray(new[] { "nobody" }))), "invalid");
            await h.FailAsync("update_version_field", Up("head", ("defRev", 1), ("performers", Dev1())), "invalid");
            await h.FailAsync("update_version_field", Up("text", ("defRev", 2)), "invalid"); // nothing to change
            await h.FailAsync("update_version_field", Up("text", ("defRev", 2), ("requirement", "must")), "invalid");
            await h.FailAsync("update_version_field", Up("text", ("defRev", 2), ("approvalMode", "all")), "invalid"); // not an approval
            await h.FailAsync("update_version_field", Args(w, ("fieldId", "itm_nope0001"), ("defRev", 1), ("label", "x")), "not-found");
            await h.FailAsync("update_version_field", Up("text", ("label", "x")), "invalid"); // no defRev
        }

        [Fact]
        public async Task DependenciesAreReplacedAndCyclesRefused()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("gate")), ("defRev", 1), ("dependsOn", new JsArray())), "saved");
            Assert.Empty(((JsArray)StoredDef(w.Doc(), w.Id("gate")).Get("dependsOn")!).Items);
            JsObject cycle = await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("task")), ("defRev", 1), ("dependsOn", new JsArray(new JsValue[] { Js.Obj(("itemId", w.Id("warned")), ("mode", "block")) }))), "invalid");
            Assert.Contains("cycle", Js.AsString(At(cycle, "problems", "0", "message"))!);
            Assert.Equal(1, Js.ToNumber(StoredDef(w.Doc(), w.Id("task")).Get("rev")));
        }

        [Fact]
        public async Task SavedOptionsAndColumnsAreHiddenNeverLost()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            JsObject s = await StructureAsync(w);
            JsArray options = (JsArray)At(Field(s, w.Id("select")), "config", "options")!;
            JsValue tests = options.Items.First(o => Js.IsString(Js.Get(o, "label"), "בדיקות"));
            string production = Js.AsString(Js.Get(options.Items.First(o => Js.IsString(Js.Get(o, "label"), "ייצור")), "id"))!;
            // the agent sends only one option: the other saved ones stay (hidden), and doneOptions still names the production one
            JsObject r = await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("select")), ("defRev", 1), ("config", Js.Obj(("options", new JsArray(new[] { tests }))))), "saved");
            JsArray stored = (JsArray)At(StoredDef(w.Doc(), w.Id("select")), "config", "options")!;
            Assert.Equal(3, stored.Count);
            JsValue kept = stored.Items.First(o => Js.IsString(Js.Get(o, "id"), production));
            Assert.True(Js.Truthy(Js.Get(kept, "hidden")));
            Assert.Equal(production, Js.AsString(At(StoredDef(w.Doc(), w.Id("select")), "config", "doneOptions", "0")));
            Assert.Equal(new[] { "ייצור" }, ((JsArray)r.Get("keptHidden")!).Items.Select(x => Js.AsString(Js.Get(x, "label"))!).ToArray()); // the old hidden one came back silently
            Assert.Contains(Strings(r.Get("warnings")), x => x.Contains("kept as hidden"));
            // a hidden option can be restored by sending it without the hidden mark
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("select")), ("defRev", 2), ("config", Js.Obj(("options", new JsArray(new[] { tests, Js.Obj(("id", production), ("label", "ייצור")) }))))), "saved");
            Assert.False(Js.Truthy(Js.Get(((JsArray)At(StoredDef(w.Doc(), w.Id("select")), "config", "options")!).Items.First(o => Js.IsString(Js.Get(o, "id"), production)), "hidden")));

            // a saved table column is hidden when left out and cannot change its kind
            JsArray columns = (JsArray)At(Field(await StructureAsync(w), w.Id("table")), "config", "columns")!;
            JsValue name = columns[0];
            JsObject kindChange = await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("table")), ("defRev", 1), ("config", Js.Obj(("columns", new JsArray(new JsValue[] { Js.Obj(("id", Js.Get(name, "id")), ("label", "שם"), ("kind", "number")), columns[1], columns[2] }))))), "invalid");
            Assert.Contains("cannot change", Js.AsString(kindChange.Get("message"))!);
            JsObject left = await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("table")), ("defRev", 1), ("config", Js.Obj(("columns", new JsArray(new[] { columns[1], columns[2] }))))), "saved");
            JsArray after = (JsArray)At(StoredDef(w.Doc(), w.Id("table")), "config", "columns")!;
            Assert.Equal(3, after.Count);
            Assert.True(Js.Truthy(Js.Get(after[0], "hidden")));
            Assert.Equal(Js.AsString(Js.Get(name, "id")), Js.AsString(Js.Get(after[0], "id")));
            Assert.Equal(1, ((JsArray)left.Get("keptHidden")!).Count);
            // the checklist entries too
            JsArray entries = (JsArray)At(Field(await StructureAsync(w), w.Id("check")), "config", "entries")!;
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("check")), ("defRev", 1), ("config", Js.Obj(("entries", new JsArray(new[] { entries[1], Js.Obj(("label", "חדש")) }))))), "saved");
            JsArray entriesAfter = (JsArray)At(StoredDef(w.Doc(), w.Id("check")), "config", "entries")!;
            Assert.Equal(4, entriesAfter.Count);
            Assert.Equal(2, entriesAfter.Items.Count(x => Js.Truthy(Js.Get(x, "hidden")))); // the visible one that was left out and the old hidden one
        }

        [Fact]
        public async Task ApprovalKindChangesRespectThePerPositionRules()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            // an approval by one qa performer becomes an approval of all positions: allowNA is cleared
            JsObject r = await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("approve")), ("defRev", 1), ("approvalMode", "all"), ("allowNA", true), ("performers", Js.StringArray(new[] { "qa", "dev" })), ("accessRev", 1)), "saved");
            Assert.Equal("all", Js.AsString(At(StoredDef(w.Doc(), w.Id("approve")), "config", "approvalMode")));
            Assert.False(Js.Truthy(StoredDef(w.Doc(), w.Id("approve")).Get("allowNA")));
            Assert.Contains(Strings(r.Get("warnings")), x => x.Contains("allowNA"));
            // "all members" is not allowed for it, and not for a go/no-go
            await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("approve")), ("defRev", 2), ("accessRev", 2), ("performers", "all")), "invalid");
            await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("gonogo")), ("defRev", 1), ("accessRev", 1), ("performers", "all")), "invalid");
            // switching the kind of an approval by "all members" to "all positions" without positions is refused too
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("approveAll")), ("defRev", 1), ("approvalMode", "any")), "saved");
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("approveAll")), ("defRev", 2), ("accessRev", 1), ("performers", "all")), "saved");
            JsObject back = await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("approveAll")), ("defRev", 2), ("approvalMode", "all")), "invalid");
            Assert.NotEmpty(((JsArray)back.Get("problems")!).Items);
        }

        [Fact]
        public async Task AnotherUsersElementNeedsTheNoteTheRulesAsk()
        {
            Stage3World w = await WorldAsync(Eli); // Dana created the version
            await using McpHost h = w.H;
            JsObject r = await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("label", "ענף חדש")), "needs-note");
            Assert.Equal("item:" + w.Id("text") + ".def", Js.AsString(At(r, "overriding", "0", "path")));
            Assert.Equal("ענף", Js.AsString(StoredDef(w.Doc(), w.Id("text")).Get("label")));
            await h.OkAsync("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("label", "ענף חדש"), ("note", "rename")), "saved");
            Assert.Equal("rename", Js.AsString(At(StoredDef(w.Doc(), w.Id("text")), "note")));
        }

        [Fact]
        public async Task ALostRaceIsAConflictNotAnOverwrite()
        {
            Stage3World w = await WorldAsync(Dana);
            await using McpHost h = w.H;
            h.ActAsRacing(Dana, async (method, body) =>
            {
                if (method != "save") return;
                JsObject other = await h.AsAnotherAsync(Eli, "update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("label", "של אלי"), ("note", "race")), 91);
                Assert.Equal("saved", Js.AsString(other.Get("status")));
            });
            JsObject r = await h.FailAsync("update_version_field", Args(w, ("fieldId", w.Id("text")), ("defRev", 1), ("label", "שלי")), "conflict");
            Assert.NotNull(r.Get("conflicts"));
            Assert.Equal("של אלי", Js.AsString(StoredDef(w.Doc(), w.Id("text")).Get("label")));
        }
    }
}
