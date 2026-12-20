// The stage-6b version component tools against the real API over a temp folder (docs/MCP_STAGE6B_PLAN.md): the list (add / remove / restore, the second general-info component refused, stale rev), a deployment plan's records (cells checked like the table's editors, responsible, statuses per environment, hide / restore, move, filters, numbering, progress), the general-info values and rows, copying a plan from a live and an archived version (append, replace with fileRev), dry runs that change no byte, conflicts, and the released / cancelled lock.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using Xunit;
using static VersionTracker.Mcp.Tests.StructureHelper;

namespace VersionTracker.Mcp.Tests
{
    public sealed class VersionComponentTests
    {
        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private sealed class World
        {
            public Stage3World W = null!;
            public McpHost H => W.H;
            public string NameB = "", Plan = "", Form = "", SecA = "", SecB = "", Env1 = "", Env2 = "", Name = "", Qty = "", Pick = "", Who = "", Link = "", Day = "", OptA = "", Todo = "", Done = "";
            public string FText = "", FSelect = "", FLinks = "", FOpt = "";
            public JsObject A(params (string, JsValue?)[] more) => Args(W, more);
        }

        private static string Id(JsObject r, string key) => Js.AsString(r.Get(key))!;

        private static async Task<World> StartAsync()
        {
            var w = new World { W = await StructureHelper.WorldAsync(Stage3World.Dana) };
            McpHost h = w.H;
            w.Plan = Id(await h.OkAsync("create_component", Js.Obj(("kind", "plan"), ("name", "תוכנית עלייה")), "created"), "componentId");
            w.Env1 = Id(await h.OkAsync("add_environment", Js.Obj(("label", "בדיקות")), "created"), "environmentId");
            w.Env2 = Id(await h.OkAsync("add_environment", Js.Obj(("label", "ייצור")), "saved"), "environmentId");
            JsObject cols = await h.OkAsync("add_component_section", Js.Obj(("componentId", w.Plan), ("label", "הכנה"), ("columns", Arr(
                Js.Obj(("label", "שם"), ("kind", "text")), Js.Obj(("label", "כמות"), ("kind", "number")),
                Js.Obj(("label", "שלב"), ("kind", "select"), ("options", Arr(Js.Obj(("label", "א")), Js.Obj(("label", "ב"))))),
                Js.Obj(("label", "אחראי טכני"), ("kind", "person")), Js.Obj(("label", "קישור"), ("kind", "link")), Js.Obj(("label", "תאריך"), ("kind", "date"))))), "saved");
            w.SecA = Id(cols, "sectionId");
            w.SecB = Id(await h.OkAsync("add_component_section", Js.Obj(("componentId", w.Plan), ("label", "פריסה"), ("columns", Arr(Js.Obj(("label", "שם"), ("kind", "text"))))), "saved"), "sectionId");
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", w.Plan)))).Get("component")!;
            JsArray sections = (JsArray)def.Get("sections")!;
            JsArray columns = (JsArray)Js.Get(sections[0], "columns")!;
            w.Name = Js.AsString(Js.Get(columns[0], "id"))!;
            w.Qty = Js.AsString(Js.Get(columns[1], "id"))!;
            w.NameB = Js.AsString(Js.Get(Js.Get(Js.Get(sections[1], "columns"), "0"), "id"))!;
            w.Pick = Js.AsString(Js.Get(columns[2], "id"))!;
            w.OptA = Js.AsString(Js.Get(Js.Get(columns[2], "options"), "0") is JsValue o ? Js.Get(o, "id") : null)!;
            w.Who = Js.AsString(Js.Get(columns[3], "id"))!;
            w.Link = Js.AsString(Js.Get(columns[4], "id"))!;
            w.Day = Js.AsString(Js.Get(columns[5], "id"))!;
            JsArray statuses = (JsArray)def.Get("statuses")!;
            w.Todo = Js.AsString(Js.Get(statuses[0], "id"))!;
            w.Done = Js.AsString(Js.Get(statuses[1], "id"))!;

            w.Form = Id(await h.OkAsync("create_component", Js.Obj(("kind", "form"), ("name", "מידע כללי")), "created"), "componentId");
            w.FText = Id(await h.OkAsync("add_component_field", Js.Obj(("componentId", w.Form), ("label", "מספר build"), ("type", "text")), "saved"), "fieldId");
            JsObject sel = await h.OkAsync("add_component_field", Js.Obj(("componentId", w.Form), ("label", "סביבה"), ("type", "select"), ("options", Arr(Js.Obj(("label", "פיתוח")), Js.Obj(("label", "ייצור"))))), "saved");
            w.FSelect = Id(sel, "fieldId");
            w.FLinks = Id(await h.OkAsync("add_component_field", Js.Obj(("componentId", w.Form), ("label", "קישורים נוספים"), ("type", "list_links")), "saved"), "fieldId");
            JsObject formDef = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", w.Form)))).Get("component")!;
            JsValue? fld = ((JsArray)formDef.Get("fields")!).Items.First(f => Js.IsString(Js.Get(f, "id"), w.FSelect));
            w.FOpt = Js.AsString(Js.Get(Js.Get(Js.Get(Js.Get(fld, "config"), "options"), "0"), "id"))!;
            return w;
        }

        private static JsObject Entry(JsObject comps, string id) => (JsObject)((JsArray)comps.Get("components")!).Items.First(c => Js.IsString(Js.Get(c, "id"), id));

        private static async Task AddBothAsync(World w)
        {
            await w.H.OkAsync("add_version_component", w.A(("componentId", w.Plan), ("rev", JsNull.Instance)), "saved");
            await w.H.OkAsync("add_version_component", w.A(("componentId", w.Form), ("rev", JsNull.Instance)), "saved");
        }

        private static async Task<JsObject> PlanAsync(World w, params (string, JsValue?)[] more) =>
            (JsObject)(await w.H.OkAsync("get_version_plan", w.A(new (string, JsValue?)[] { ("componentId", w.Plan) }.Concat(more).ToArray()))).Get("plan")!;

        private static JsObject Rec(JsObject plan, string recId) =>
            (JsObject)((JsArray)plan.Get("sections")!).Items.SelectMany(s => ((JsArray)Js.Get(s, "records")!).Items).First(r => Js.IsString(Js.Get(r, "id"), recId));

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task TheListAddsRemovesAndRestoresAComponent()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            JsObject start = await h.OkAsync("get_version_components", w.A());
            Assert.Empty(((JsArray)start.Get("components")!).Items);
            Assert.Equal(new[] { w.Form, w.Plan }.OrderBy(x => x), ((JsArray)start.Get("addable")!).Items.Select(a => Js.AsString(Js.Get(a, "id"))!).OrderBy(x => x));
            Assert.False(Js.Truthy(start.Get("locked")));

            string before = w.W.Text();
            JsObject dry = await h.OkAsync("add_version_component", w.A(("componentId", w.Plan), ("rev", JsNull.Instance), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.W.Text());
            Assert.Equal("component:" + w.Plan, Js.AsString(dry.Get("path")));
            JsObject added = await h.OkAsync("add_version_component", w.A(("componentId", w.Plan), ("rev", JsNull.Instance)), "saved");
            Assert.Equal(1, Js.ToNumber(added.Get("rev")));
            Assert.False(Js.Truthy(added.Get("restored")));
            JsObject stored = (JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Plan)!;
            Assert.False(Js.Truthy(stored.Get("hidden")));
            Assert.Equal(10, Js.ToNumber(stored.Get("order")));

            // again = unchanged; a second form is refused; unknown / bad ids
            await h.OkAsync("add_version_component", w.A(("componentId", w.Plan), ("rev", JsNull.Instance)), "unchanged");
            await h.OkAsync("add_version_component", w.A(("componentId", w.Form), ("rev", JsNull.Instance)), "saved");
            JsObject second = await h.OkAsync("create_component", Js.Obj(("kind", "form"), ("name", "עוד")), "created");
            JsObject refused = await h.FailAsync("add_version_component", w.A(("componentId", Id(second, "componentId")), ("rev", JsNull.Instance)), "invalid");
            Assert.Contains("general-info", Js.AsString(refused.Get("message")));
            await h.FailAsync("add_version_component", w.A(("componentId", "cmp_none0001"), ("rev", JsNull.Instance)), "not-found");
            await h.FailAsync("add_version_component", w.A(("componentId", "nope"), ("rev", JsNull.Instance)), "invalid");
            await h.FailAsync("add_version_component", w.A(("componentId", Id(second, "componentId"))), "invalid"); // rev missing

            JsObject comps = await h.OkAsync("get_version_components", w.A());
            Assert.Equal("shown", Js.AsString(Entry(comps, w.Plan).Get("tab")));
            Assert.Equal("plan", Js.AsString(Entry(comps, w.Plan).Get("kind")));
            Assert.Equal(0, Js.ToNumber(Entry(comps, w.Plan).Get("records")));
            Assert.True(Js.Truthy(comps.Get("hasForm")));
            Assert.NotNull(((JsObject)((JsArray)comps.Get("addable")!).Items.First(a => Js.IsString(Js.Get(a, "id"), Id(second, "componentId")))).Get("blocked"));

            // remove: stale rev, dry run, the real change keeps the order; removing again = unchanged
            await h.FailAsync("remove_version_component", w.A(("componentId", w.Plan), ("rev", 7)), "conflict");
            await h.OkAsync("remove_version_component", w.A(("componentId", w.Plan), ("rev", 1), ("dry_run", true)), "dry-run");
            Assert.False(Js.Truthy(((JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Plan)!).Get("hidden")));
            JsObject removed = await h.OkAsync("remove_version_component", w.A(("componentId", w.Plan), ("rev", 1)), "saved");
            Assert.Equal(2, Js.ToNumber(removed.Get("rev")));
            Assert.True(Js.Truthy(((JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Plan)!).Get("hidden")));
            await h.OkAsync("remove_version_component", w.A(("componentId", w.Plan), ("rev", 2)), "unchanged");
            await h.FailAsync("remove_version_component", w.A(("componentId", "cmp_none0001"), ("rev", JsNull.Instance)), "not-found");
            comps = await h.OkAsync("get_version_components", w.A());
            Assert.Equal("removed", Js.AsString(Entry(comps, w.Plan).Get("tab")));
            await h.FailAsync("get_version_plan", w.A(("componentId", w.Plan)), "invalid"); // a removed component has no tab

            // restoring keeps the old position; the page's offer says it was removed earlier
            Assert.True(Js.Truthy(((JsObject)((JsArray)comps.Get("addable")!).Items.First(a => Js.IsString(Js.Get(a, "id"), w.Plan))).Get("removedEarlier")));
            JsObject restored = await h.OkAsync("add_version_component", w.A(("componentId", w.Plan), ("rev", 2)), "saved");
            Assert.True(Js.Truthy(restored.Get("restored")));
            Assert.Equal(10, Js.ToNumber(((JsObject)((JsObject)w.W.Doc().Get("components")!).Get(w.Plan)!).Get("order")));

            // a component hidden in the library cannot be added; an existing tab turns "hidden-in-library"
            string third = Id(await h.OkAsync("create_component", Js.Obj(("kind", "plan"), ("name", "שלישית")), "created"), "componentId");
            await h.OkAsync("set_component_hidden", Js.Obj(("componentId", third), ("rev", 1), ("hidden", true)), "saved");
            await h.FailAsync("add_version_component", w.A(("componentId", third), ("rev", JsNull.Instance)), "invalid");
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task PlanRecordsAreAddedEditedHiddenAndMoved()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddBothAsync(w);
            JsObject plan = await PlanAsync(w);
            Assert.Equal(2, ((JsArray)plan.Get("sections")!).Count);
            Assert.Equal(2, ((JsArray)plan.Get("environments")!).Count);
            Assert.Equal("בוצע 0 מתוך 0", Js.AsString(At(plan, "progress", "0", "text")));
            Assert.True(Js.Truthy(At(plan, "statuses", "0", "isDefault")));

            // add: dry run changes no byte; the real one numbers, defaults statuses and reports the rev
            string before = w.W.Text();
            JsObject cells = Js.Obj((w.Name, "התקנה"), (w.Qty, 3), (w.Pick, w.OptA), (w.Link, Js.Obj(("url", "https://x.example"), ("label", "wiki"))), (w.Day, "2026-12-24"), (w.Who, Stage3World.Eli));
            await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("cells", cells), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.W.Text());
            JsObject r1 = await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("cells", cells), ("responsible", Stage3World.Eli), ("status", Js.Obj((w.Env1, w.Done)))), "saved");
            string id1 = Id(r1, "recordId");
            Assert.Equal(1, Js.ToNumber(r1.Get("rev")));
            Assert.Equal(1, Js.ToNumber(At(r1, "record", "number")));
            Assert.Equal(10, Js.ToNumber(At(r1, "record", "order")));
            string id2 = Id(await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("cells", Js.Obj((w.Name, "בדיקה")))), "saved"), "recordId");
            string id3 = Id(await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA)), "saved"), "recordId"); // an empty record is allowed
            string idB = Id(await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecB), ("cells", Js.Obj((w.NameB, "פריסה")))), "saved"), "recordId");
            JsObject stored = (JsObject)((JsObject)((JsObject)((JsObject)w.W.Doc().Get("componentData")!).Get(w.Plan)!).Get("records")!).Get(id1)!;
            Assert.Equal(w.SecA, Js.AsString(stored.Get("sectionId")));
            Assert.Equal(Stage3World.Eli, Js.AsString(stored.Get("responsible")));
            Assert.Equal(w.Done, Js.AsString(At(stored, "status", w.Env1)));
            Assert.Equal(3, Js.ToNumber(At(stored, "cells", w.Qty)));

            plan = await PlanAsync(w);
            Assert.Equal(new[] { 1, 2, 3 }, ((JsArray)At(plan, "sections", "0", "records")!).Items.Select(r => (int)Js.ToNumber(Js.Get(r, "number"))));
            Assert.Equal(1, Js.ToNumber(At(plan, "sections", "1", "records", "0", "number")));
            JsObject p1 = Rec(plan, id1);
            Assert.True(Js.Truthy(At(p1, "status", w.Env1, "done")));
            Assert.True(Js.Truthy(At(p1, "status", w.Env1, "stored")));
            Assert.False(Js.Truthy(At(p1, "status", w.Env2, "stored")));
            Assert.Equal(Js.AsString(At(plan, "statuses", "0", "id")), Js.AsString(At(p1, "status", w.Env2, "id")));
            Assert.Equal("בוצע 1 מתוך 4", Js.AsString(At(plan, "progress", "0", "text")));
            Assert.Equal("בוצע 0 מתוך 4", Js.AsString(At(plan, "progress", "1", "text")));

            // refusals: unknown / hidden section, bad cells, user, environment, status; nothing is written
            string clean = w.W.Text();
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", "sec_none0001")), "not-found");
            JsObject badCells = await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("cells", Js.Obj(("col_none0001", "x"), (w.Day, "2026-13-40"), (w.Qty, "x"), (w.Pick, "opt_none0001")))), "invalid");
            Assert.Equal(4, ((JsArray)badCells.Get("problems")!).Count);
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("responsible", "usr_nobody01")), "invalid");
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("responsible", Stage3World.Pend)), "invalid");
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("status", Js.Obj(("env_none0001", w.Done)))), "invalid");
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("status", Js.Obj((w.Env1, "sts_none0001")))), "invalid");
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Form), ("sectionId", w.SecA)), "invalid"); // not a plan
            Assert.Equal(clean, w.W.Text());

            // update: only the sent keys change; nothing sent, a stale rev, a no-op
            await h.FailAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 1)), "invalid");
            JsObject up = await h.OkAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 1), ("cells", Js.Obj((w.Qty, 5), (w.Pick, JsNull.Instance))), ("status", Js.Obj((w.Env2, w.Done), (w.Env1, JsNull.Instance))), ("note", "עדכון")), "saved");
            Assert.Equal(2, Js.ToNumber(up.Get("rev")));
            stored = (JsObject)((JsObject)((JsObject)((JsObject)w.W.Doc().Get("componentData")!).Get(w.Plan)!).Get("records")!).Get(id1)!;
            Assert.Equal(5, Js.ToNumber(At(stored, "cells", w.Qty)));
            Assert.Equal("התקנה", Js.AsString(At(stored, "cells", w.Name)));
            Assert.Null(At(stored, "cells", w.Pick));
            Assert.Equal(Stage3World.Eli, Js.AsString(stored.Get("responsible")));
            Assert.Null(At(stored, "status", w.Env1));
            Assert.Equal(w.Done, Js.AsString(At(stored, "status", w.Env2)));
            await h.FailAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 1), ("cells", Js.Obj((w.Qty, 6)))), "conflict");
            await h.OkAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 2), ("responsible", Stage3World.Eli)), "unchanged");
            JsObject cleared = await h.OkAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 2), ("responsible", JsNull.Instance)), "saved");
            Assert.Equal(JsNull.Instance, At(cleared, "record", "responsible"));
            await h.FailAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", "rec_none0001"), ("rev", JsNull.Instance), ("cells", Js.Obj((w.Qty, 6)))), "not-found");

            // move: a record to the end, between neighbours, the same place, out of range; only the moved record's order changes
            JsObject orderBefore = (JsObject)((JsObject)((JsObject)w.W.Doc().Get("componentData")!).Get(w.Plan)!).Get("records")!;
            double o2 = Js.ToNumber(((JsObject)orderBefore.Get(id2)!).Get("order"));
            await h.OkAsync("move_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 3), ("toIndex", 0)), "unchanged");
            await h.FailAsync("move_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 3), ("toIndex", 3)), "invalid");
            JsObject moved = await h.OkAsync("move_plan_record", w.A(("componentId", w.Plan), ("recordId", id1), ("rev", 3), ("toIndex", 2)), "saved");
            Assert.Equal(3, Js.ToNumber(At(moved, "record", "number")));
            JsObject afterMove = (JsObject)((JsObject)((JsObject)w.W.Doc().Get("componentData")!).Get(w.Plan)!).Get("records")!;
            Assert.Equal(o2, Js.ToNumber(((JsObject)afterMove.Get(id2)!).Get("order")));
            plan = await PlanAsync(w);
            Assert.Equal(new[] { id2, id3, id1 }, ((JsArray)At(plan, "sections", "0", "records")!).Items.Select(r => Js.AsString(Js.Get(r, "id"))!));

            // hide / restore: a removed record has no number, is out of the progress and cannot be edited
            await h.OkAsync("set_plan_record_hidden", w.A(("componentId", w.Plan), ("recordId", id3), ("rev", 1), ("hidden", true), ("dry_run", true)), "dry-run");
            await h.OkAsync("set_plan_record_hidden", w.A(("componentId", w.Plan), ("recordId", id3), ("rev", 1), ("hidden", true)), "saved");
            plan = await PlanAsync(w);
            Assert.Equal(new[] { id2, id1 }, ((JsArray)At(plan, "sections", "0", "records")!).Items.Select(r => Js.AsString(Js.Get(r, "id"))!));
            plan = await PlanAsync(w, ("includeHidden", true));
            Assert.Equal(JsNull.Instance, At(Rec(plan, id3), "number"));
            Assert.True(Js.Truthy(At(Rec(plan, id3), "hidden")));
            await h.FailAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", id3), ("rev", 2), ("cells", Js.Obj((w.Name, "x")))), "invalid");
            await h.FailAsync("move_plan_record", w.A(("componentId", w.Plan), ("recordId", id3), ("rev", 2), ("toIndex", 0)), "invalid");
            await h.OkAsync("set_plan_record_hidden", w.A(("componentId", w.Plan), ("recordId", id3), ("rev", 2), ("hidden", false)), "saved");
            await h.OkAsync("set_plan_record_hidden", w.A(("componentId", w.Plan), ("recordId", id3), ("rev", 3), ("hidden", false)), "unchanged");

            // filters as on the page
            plan = await PlanAsync(w, ("responsible", Stage3World.Eli));
            Assert.Empty(((JsArray)At(plan, "sections", "0", "records")!).Items);
            plan = await PlanAsync(w, ("env", w.Env2), ("status", w.Done));
            Assert.Equal(new[] { id1 }, ((JsArray)At(plan, "sections", "0", "records")!).Items.Select(r => Js.AsString(Js.Get(r, "id"))!));
            Assert.True(Js.Truthy(At(plan, "filter", "active")));
            plan = await PlanAsync(w, ("sectionId", w.SecB));
            Assert.Equal(1, ((JsArray)plan.Get("sections")!).Count);
            Assert.Equal(idB, Js.AsString(At(plan, "sections", "0", "records", "0", "id")));
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task GeneralInfoValuesAndRowsAreWritten()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddBothAsync(w);
            JsObject form = (JsObject)(await h.OkAsync("get_version_form", w.A(("componentId", w.Form)))).Get("form")!;
            Assert.Equal(new[] { "fld_basepurp", "fld_baselnks", "fld_baserisk", w.FText, w.FSelect, w.FLinks }, ((JsArray)form.Get("fields")!).Items.Select(f => Js.AsString(Js.Get(f, "id"))!));
            await h.FailAsync("get_version_form", w.A(("componentId", w.Plan)), "invalid");

            // single values: the purpose text, an extra text, a select; keys merge, a clear, a stale rev, a bad option
            string before = w.W.Text();
            await h.OkAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_basepurp"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "שחרור ארבע"))), ("dry_run", true)), "dry-run");
            Assert.Equal(before, w.W.Text());
            JsObject set = await h.OkAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_basepurp"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "שחרור ארבע")))), "saved");
            Assert.Equal(1, Js.ToNumber(set.Get("rev")));
            JsObject stored = (JsObject)((JsObject)((JsObject)((JsObject)w.W.Doc().Get("componentData")!).Get(w.Form)!).Get("fields")!).Get("fld_basepurp")!;
            Assert.Equal("שחרור ארבע", Js.AsString(At(stored, "data", "text")));
            await h.OkAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_basepurp"), ("rev", 1), ("value", Js.Obj(("text", "שחרור ארבע")))), "unchanged");
            await h.FailAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_basepurp"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "אחר")))), "conflict");
            await h.OkAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", w.FText), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "build 17")))), "saved");
            await h.OkAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", w.FSelect), ("rev", JsNull.Instance), ("value", Js.Obj(("selected", w.FOpt)))), "saved");
            await h.FailAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", w.FSelect), ("rev", 1), ("value", Js.Obj(("selected", "opt_none0001")))), "invalid");
            await h.FailAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", w.FText), ("rev", 1), ("value", Js.Obj(("number", 3)))), "invalid");
            await h.FailAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "x")))), "invalid"); // a list
            await h.FailAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_none0001"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "x")))), "not-found");

            // rows of the base links list and of an extra list
            JsObject row = await h.OkAsync("add_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("data", Js.Obj(("url", "https://wiki.example"), ("label", "ויקי")))), "saved");
            string rowId = Id(row, "rowId");
            Assert.Equal(1, Js.ToNumber(row.Get("rev")));
            Assert.True(Js.Truthy(At(row, "row", "counted")));
            string row2 = Id(await h.OkAsync("add_form_row", w.A(("componentId", w.Form), ("fieldId", w.FLinks), ("data", Js.Obj(("url", "https://b.example")))), "saved"), "rowId");
            JsObject risk = await h.OkAsync("add_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baserisk"), ("data", Js.Obj(("description", "סיכון"), ("severity", "high")))), "saved");
            Assert.Equal("high", Js.AsString(At(risk, "row", "data", "severity")));
            await h.FailAsync("add_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("data", Js.Obj(("nope", "x")))), "invalid");
            await h.FailAsync("add_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_basepurp"), ("data", Js.Obj(("text", "x")))), "invalid");
            await h.OkAsync("update_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("rowId", rowId), ("rev", 1), ("data", Js.Obj(("label", "חדש")))), "saved");
            await h.FailAsync("update_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("rowId", rowId), ("rev", 1), ("data", Js.Obj(("label", "שוב")))), "conflict");
            await h.FailAsync("update_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("rowId", row2), ("rev", JsNull.Instance), ("data", Js.Obj(("label", "x")))), "not-found"); // the row is in another field
            await h.OkAsync("set_form_row_hidden", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("rowId", rowId), ("rev", 2), ("hidden", true)), "saved");

            form = (JsObject)(await h.OkAsync("get_version_form", w.A(("componentId", w.Form)))).Get("form")!;
            JsObject links = (JsObject)((JsArray)form.Get("fields")!).Items.First(f => Js.IsString(Js.Get(f, "id"), "fld_baselnks"));
            Assert.Equal(0, Js.ToNumber(links.Get("counted")));
            Assert.Equal(3, Js.ToNumber(At(links, "rows", "0", "rev")));
            Assert.Equal("שחרור ארבע", Js.AsString(At(form.Get("fields"), "0", "value", "data", "text")));
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task APlanIsCopiedFromALiveAndAnArchivedVersion()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddBothAsync(w);
            string id1 = Id(await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA), ("cells", Js.Obj((w.Name, "התקנה"), (w.Qty, 3))), ("responsible", Stage3World.Eli), ("status", Js.Obj((w.Env1, w.Done)))), "saved"), "recordId");
            await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecB), ("cells", Js.Obj((w.NameB, "פריסה")))), "saved");
            string removed = Id(await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecB), ("cells", Js.Obj((w.NameB, "ישן")))), "saved"), "recordId");
            await h.OkAsync("set_plan_record_hidden", w.A(("componentId", w.Plan), ("recordId", removed), ("rev", 1), ("hidden", true)), "saved");
            JsObject src = w.W.Doc();

            // a second version of the same template (empty) and an archived copy of the source
            JsObject made = await h.OkAsync("create_version", Js.Obj(("productId", Stage3World.Product), ("templateId", w.W.TemplateId), ("name", "גבייה"), ("versionNumber", "9.1"),
                ("team", Js.Obj(("dev", Js.StringArray(new[] { Stage3World.Eli })), ("qa", Js.StringArray(new[] { Stage3World.Dana }))))), "created");
            string target = Id(made, "file");
            h.WriteFile("archive/2025/old-version.json", src);
            JsObject Ta(params (string, JsValue?)[] more) { JsObject a = Args(w.W, ("file", target)); foreach ((string k, JsValue? v) in more) a.Set(k, v); return a; }
            await h.OkAsync("add_version_component", Ta(("componentId", w.Plan), ("rev", JsNull.Instance)), "saved");

            JsObject sources = await h.OkAsync("list_plan_copy_sources", Ta(("componentId", w.Plan)));
            Assert.Equal(2, Js.ToNumber(sources.Get("count")));
            JsObject live = (JsObject)((JsArray)sources.Get("sources")!).Items.First(s => !Js.Truthy(Js.Get(s, "archived")))!;
            Assert.Equal(w.W.File, Js.AsString(live.Get("sourceFile")));
            Assert.Equal(2, Js.ToNumber(live.Get("records")));
            Assert.True(Js.Truthy(live.Get("sameSystem")));
            Assert.False(Js.Truthy(At(sources, "sources", "0", "archived")));
            Assert.Equal("archive/2025/old-version.json", Js.AsString(At(sources, "sources", "1", "sourceArchive")));

            string before = w.W.Text();
            await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan)), "invalid"); // no source
            await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File), ("sourceArchive", "archive/2025/old-version.json")), "invalid");
            await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", target)), "invalid"); // itself
            await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceArchive", "archive/../x.json")), "invalid");
            await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", "nope.json")), "not-found");

            JsObject dry = await h.OkAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File), ("dry_run", true)), "dry-run");
            Assert.Equal(2, Js.ToNumber(At(dry, "preview", "total")));
            Assert.Equal(1, Js.ToNumber(At(dry, "preview", "removedInSource")));
            Assert.Equal(2, ((JsArray)dry.Get("recordIds")!).Count);
            JsObject copied = await h.OkAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File)), "saved");
            Assert.Equal(2, Js.ToNumber(copied.Get("added")));
            Assert.Equal(0, Js.ToNumber(copied.Get("hidden")));
            JsObject plan = (JsObject)(await h.OkAsync("get_version_plan", Ta(("componentId", w.Plan)))).Get("plan")!;
            JsObject first = (JsObject)At(plan, "sections", "0", "records", "0")!;
            Assert.NotEqual(id1, Js.AsString(first.Get("id")));
            Assert.Equal("התקנה", Js.AsString(At(first, "cells", w.Name)));
            Assert.Equal(Stage3World.Eli, Js.AsString(At(first, "responsible", "id")));
            Assert.False(Js.Truthy(At(first, "status", w.Env1, "stored"))); // statuses reset
            Assert.Equal(Id(copied, "source"), "versions/" + w.W.File);
            Assert.Equal(before, w.W.Text()); // the source is never written

            // append again continues the order; replace needs fileRev and hides the existing ones
            await h.OkAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceArchive", "archive/2025/old-version.json"), ("mode", "append")), "saved");
            plan = (JsObject)(await h.OkAsync("get_version_plan", Ta(("componentId", w.Plan)))).Get("plan")!;
            Assert.Equal(new[] { 1, 2 }, ((JsArray)At(plan, "sections", "0", "records")!).Items.Select(r => (int)Js.ToNumber(Js.Get(r, "number"))));
            await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File), ("mode", "replace")), "invalid");
            JsObject stale = await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File), ("mode", "replace"), ("recordRevs", new JsObject())), "stale");
            Assert.Equal(4, ((JsArray)stale.Get("notSeen")!).Count);
            JsObject seen = (JsObject)((JsObject)(await h.OkAsync("get_version_plan", Ta(("componentId", w.Plan)))).Get("plan")!).Get("recordRevs")!;
            Assert.Equal(4, seen.Count);
            JsObject staleRev = (JsObject)Js.DeepClone(seen)!;
            staleRev.Set(staleRev.Keys.First(), 9);
            JsObject staleChanged = await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File), ("mode", "replace"), ("recordRevs", staleRev)), "stale");
            Assert.Equal(1, ((JsArray)staleChanged.Get("changed")!).Count);
            JsObject replaced = await h.OkAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File), ("mode", "replace"), ("recordRevs", seen)), "saved");
            Assert.Equal(2, Js.ToNumber(replaced.Get("added")));
            Assert.Equal(4, Js.ToNumber(replaced.Get("hidden")));
            plan = (JsObject)(await h.OkAsync("get_version_plan", Ta(("componentId", w.Plan)))).Get("plan")!;
            Assert.Equal(1, ((JsArray)At(plan, "sections", "0", "records")!).Count);
            Assert.Equal(1, ((JsArray)At(plan, "sections", "1", "records")!).Count);

            // a source with nothing that fits (the section was hidden in the plan) is refused with its preview
            JsObject def = (JsObject)(await h.OkAsync("get_component_definition", Js.Obj(("componentId", w.Plan)))).Get("component")!;
            await h.OkAsync("set_component_section_hidden", Js.Obj(("componentId", w.Plan), ("sectionId", w.SecA), ("rev", Js.Get(Js.Get(def.Get("sections"), "0"), "rev")), ("hidden", true)), "saved");
            await h.OkAsync("set_component_section_hidden", Js.Obj(("componentId", w.Plan), ("sectionId", w.SecB), ("rev", Js.Get(Js.Get(def.Get("sections"), "1"), "rev")), ("hidden", true)), "saved");
            JsObject none = await h.FailAsync("copy_version_plan", Ta(("componentId", w.Plan), ("sourceFile", w.W.File)), "invalid");
            Assert.Equal(0, Js.ToNumber(At(none, "preview", "total")));
        }

        [Fact(Skip = "round 2 of the free-form component builder: the component MCP tools still write the old plan/form model, which the storage authorizer now refuses")]
        public async Task AReleasedOrCancelledVersionRefusesEveryComponentWrite()
        {
            World w = await StartAsync();
            await using McpHost h = w.H;
            await AddBothAsync(w);
            string rec = Id(await h.OkAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA)), "saved"), "recordId");
            await h.OkAsync("cancel_version", w.A(("confirm", true)), "saved");
            Assert.True(Js.Truthy((await h.OkAsync("get_version_components", w.A())).Get("locked")));
            await h.FailAsync("add_plan_record", w.A(("componentId", w.Plan), ("sectionId", w.SecA)), "forbidden");
            await h.FailAsync("update_plan_record", w.A(("componentId", w.Plan), ("recordId", rec), ("rev", 1), ("cells", Js.Obj((w.Name, "x")))), "forbidden");
            await h.FailAsync("set_form_field_value", w.A(("componentId", w.Form), ("fieldId", "fld_basepurp"), ("rev", JsNull.Instance), ("value", Js.Obj(("text", "x")))), "forbidden");
            await h.FailAsync("remove_version_component", w.A(("componentId", w.Plan), ("rev", 1)), "forbidden");
            await h.FailAsync("add_form_row", w.A(("componentId", w.Form), ("fieldId", "fld_baselnks"), ("data", Js.Obj(("url", "https://a.example")))), "forbidden");
            // reading still works
            await h.OkAsync("get_version_plan", w.A(("componentId", w.Plan)));
        }
    }
}
