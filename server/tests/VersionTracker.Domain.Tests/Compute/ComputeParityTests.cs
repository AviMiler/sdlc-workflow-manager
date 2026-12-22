// Parity: computed state (compute.js, rules.js dependencies, list text and my-tasks rows, side lists, dashboard rows / alerts / filter / views, my tasks and their grouping) matches the JS implementation case by case over a fixed corpus of version documents (fixture: tools/parity/computeCases.js, generated in Asia/Jerusalem; run these tests with TZ=Asia/Jerusalem).
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Users;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Compute
{
    public sealed class ComputeParityTests
    {
        private const string File = "compute";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsObject Env => (JsObject)Parity.Load(File).Get("env")!;

        private static JsObject Settings => (JsObject)Env.Get("settings")!;

        private static JsObject Doc(JsObject c) => Parity.Doc(File, Js.AsString(c.Get("docName"))!);

        private static string UserName(JsValue? id)
        {
            var names = (JsObject)Env.Get("userNames")!;
            JsValue? n = JsProps.Get(names, id);
            return Js.Truthy(n) ? Js.ToJsString(n) : Js.ToJsString(id);
        }

        private static JsValue? RiskRuleFor(string templateId) => ((JsObject)Env.Get("riskRules")!).Get(templateId);

        private static JsValue? NamedRule(JsObject c) => ((JsObject)Env.Get("rules")!).Get(Js.AsString(c.Get("rule"))!);

        private static System.Func<string, bool>? Staffing(JsObject c) => Js.Truthy(c.Get("staffing")) ? UserRules.ActiveCheck(Env.Get("usersDoc")) : null;

        private static RowContext Ctx(JsValue? viewer, Func<string, bool>? isActive = null)
        {
            JsValue ProductName(JsValue? id)
            {
                JsValue? p = ((JsArray)Js.Get(Settings.Get("products"), "list")!).Items.FirstOrDefault(x => Js.StrictEquals(Js.Get(x, "id"), id));
                return (p is not null ? Js.Get(p, "name") : id) ?? JsNull.Instance;
            }
            JsValue TagName(JsValue? id)
            {
                JsValue? t = ((JsArray)Js.Get(Settings.Get("tags"), "list")!).Items.FirstOrDefault(x => Js.StrictEquals(Js.Get(x, "id"), id));
                return t is not null ? Js.Get(t, "name")! : new JsString("");
            }
            Func<JsValue, bool>? isMine = viewer is JsString v ? doc => VersionAccess.IsMine(Js.Obj(("id", v.Value)), doc) : null;
            return new RowContext(ProductName, UserName, TagName, RiskRuleFor, isMine, isActive);
        }

        private static JsValue Stage(JsObject doc, JsObject c) => DocumentPaths.FindStage(doc, c.Get("stageId"))!;

        private static JsValue Item(JsObject doc, JsObject c) => DocumentPaths.FindItem(doc, Js.AsString(c.Get("itemId"))!)!.Item;

        private static JsValue Tasks(List<OpenTask> tasks) =>
            new JsArray(tasks.Select(t => (JsValue)Js.Obj(("rowId", t.RowId), ("title", t.Title), ("dueDate", t.DueDate is null ? JsNull.Instance : (JsValue)new JsString(t.DueDate)))));

        private static List<VersionEntry?> Entries(JsObject c) => ((JsArray)c.Get("entries")!).Items.Select(e =>
        {
            if (e is JsNull) return (VersionEntry?)null;
            JsValue? doc = Js.Get(e, "docName") is JsString n ? Parity.Doc(File, n.Value) : Js.Get(e, "doc");
            return new VersionEntry(Js.AsString(Js.Get(e, "file"))!, Js.Get(e, "state"), doc, Js.AsString(Js.Get(e, "error")));
        }).ToList();

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            string fn = Js.AsString(c.Get("fn"))!;
            string? now = Js.AsString(c.Get("now"));
            Parity.Check(c, () => Run(fn, c, now!), label);
        }

        private static JsValue? Run(string fn, JsObject c, string now)
        {
            switch (fn)
            {
                case "visibleStageIds": return new JsArray(VersionState.VisibleStages(Doc(c)).Select(s => Js.Get(s, "id")!));
                case "versionProgress": return VersionState.VersionProgress(Doc(c));
                case "stageForNow": return (JsValue?)VersionState.StageForNow(Doc(c)) ?? JsNull.Instance;
                case "stageDoneMap": return VersionState.StageDoneMap(Doc(c));
                case "lastStageDone": return VersionState.LastStageDone(Doc(c));
                case "assigneeIdsOf": return Js.StringArray(DashboardRows.AssigneeIdsOf(Doc(c)));
                case "listTextOf": return DashboardRows.ListTextOf(Doc(c), UserName);
                case "sideLists":
                    return new JsArray(SideLists.List(Doc(c), Js.Truthy(c.Get("includeHidden")), Js.AsString(c.Get("viewer")))
                        .Select(s => (JsValue)Js.Obj(("id", s.Id), ("name", s.Name), ("type", s.Type), ("hidden", s.Hidden), ("order", s.Order), ("owner", s.Owner is null ? JsNull.Instance : (JsValue)new JsString(s.Owner)))));
                case "sideListsSkipped": return SideLists.SkippedCount(Doc(c));
                case "versionState": return VersionState.Of(Doc(c), now);
                case "alerts": return DashboardRows.Alerts(Doc(c), now, Staffing(c));
                case "inlineProgress": return VersionState.VersionProgress((JsObject)c.Get("doc")!);
                case "healthOfDoc": return VersionState.HealthOfDoc(Doc(c), now, NamedRule(c));
                case "stageState": return VersionState.StageState(Stage(Doc(c), c));
                case "stageProgress": return VersionState.StageProgress(Stage(Doc(c), c));
                case "stageTarget": return VersionState.StageTarget(Stage(Doc(c), c)) is string t ? new JsString(t) : (JsValue)JsNull.Instance;
                case "stageDependencies": { JsObject d = Doc(c); return Dependencies.StageDependencies(d, c.Get("stageId")); }
                case "isStageOverdue": return VersionState.IsStageOverdue(Stage(Doc(c), c), now);
                case "item":
                {
                    JsObject d = Doc(c);
                    JsValue i = Item(d, c);
                    return Js.Obj(("complete", FieldState.IsComplete(i)), ("blocked", FieldState.IsBlocked(i)), ("filled", FieldState.IsFilled(i)), ("counted", FieldState.IsCounted(i)),
                        ("validNA", FieldState.HasValidNA(i)), ("edit", Dependencies.ItemEditState(d, Js.AsString(c.Get("itemId"))!)));
                }
                case "csvValue": return ListText.CsvValue(Item(Doc(c), c), UserName);
                case "rowTitles":
                {
                    JsValue i = Item(Doc(c), c);
                    JsValue entries = Js.Or(Js.Get(Js.Get(i, "value"), "entries"), new JsObject())!;
                    return Js.StringArray(Js.OwnKeys(entries).Concat(new[] { "row_missing1" }).Select(r => ListText.RowTitle(i, r, null)));
                }
                case "openTasksFor": return Tasks(ListText.OpenTasksFor(Item(Doc(c), c), Js.AsString(c.Get("userId"))));
                case "versionHealth": return VersionState.Health(c.Get("v")!, now, NamedRule(c));
                case "riskRuleOf": return VersionTracker.Domain.Rules.RiskRules.OfTemplate(c.Get("doc"));
                case "lifecycle": return Js.Obj(("lifecycle", VersionState.LifecycleOf(c.Get("status"))), ("active", VersionState.IsActiveStatus(c.Get("status"))));
                case "todayStr": return ComputeDates.TodayStr(now);
                case "addDays": return ComputeDates.AddDays(Js.AsString(c.Get("date"))!, (int)Js.ToNumber(c.Get("days")));
                case "dayDiff": return ComputeDates.DayDiff(Js.AsString(c.Get("a"))!, Js.AsString(c.Get("b"))!);
                case "buildDashboard":
                {
                    DashboardResult b = DashboardRows.Build(Entries(c), Ctx(c.Get("viewer"), Staffing(c)), now);
                    return Js.Obj(("rows", new JsArray(b.Rows)), ("warnings", new JsArray(b.Warnings.Select(w => (JsValue)w.ToJs()))), ("docIds", new JsArray(b.Docs.Select(d => d.Get("id")!))));
                }
                case "filterRows":
                {
                    List<JsObject> rows = BuildForFilter(c, now);
                    JsValue? f = c.Get("filters");
                    string? status = Js.AsString(Js.Get(f, "status"));
                    List<JsObject> kept = DashboardRows.FilterRows(rows, Js.AsString(Js.Get(f, "product")), Js.IsString(Js.Get(f, "view"), "mine"), status, Js.AsString(Js.Get(f, "text")));
                    return new JsArray(kept.Select(r => r.Get("file")!));
                }
                case "views":
                    return new JsArray(BuildForFilter(c, now).Select(r => (JsValue)Js.Obj(("file", r.Get("file")), ("attention", DashboardRows.NeedsAttention(r, now)), ("week", DashboardRows.InWeek(r, now)))));
                case "myTasks":
                {
                    List<string> names = Parity.Strings(c.Get("docNames"));
                    var docs = names.Select(n => (File: n + ".json", Doc: Parity.Doc(File, n))).ToList();
                    string? product = Js.AsString(c.Get("product"));
                    List<JsObject> tasks = MyTasks.Of(docs.Select(d => (JsValue)d.Doc), Js.AsString(c.Get("userId")), now, Settings, Js.AsString(c.Get("scope"))!, product, Staffing(c));
                    return new JsArray(MyTasks.Group(docs, tasks, now, RiskRuleFor));
                }
                default: throw new XunitException("unknown fn " + fn);
            }
        }

        /// <summary>The rows of the buildDashboard case with the same viewer and moment (filterRows / views cases run over them).</summary>
        private static List<JsObject> BuildForFilter(JsObject c, string now)
        {
            JsArray cases = Parity.CasesOf(File);
            JsObject build = cases.Items.Cast<JsObject>().First(x => Js.IsString(x.Get("fn"), "buildDashboard") && Js.StrictEquals(x.Get("viewer"), c.Get("viewer")) && Js.IsString(x.Get("now"), now));
            return DashboardRows.Build(Entries(build), Ctx(c.Get("viewer")), now).Rows;
        }
    }
}
