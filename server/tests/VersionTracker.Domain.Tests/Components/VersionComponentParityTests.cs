// Parity: the library index, the component list of a version, the plan records (reading, numbering, move order, statuses, filters, progress, new record), copying a plan and the general-info field values match the JS implementation case by case (fixture: tools/parity/versionComponentCases.js, run under TZ=Asia/Jerusalem).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Components
{
    public sealed class VersionComponentParityTests
    {
        private const string File = "version-components";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsValue Strings(IEnumerable<string> items) => Js.StringArray(items);

        private static ComponentIndex Lib(string name) =>
            LibraryIndex.FromEntries(((JsArray)Parity.Doc(File, "lib:" + name).Get("entries")!).Items.Select(e => new LibraryFile(Js.AsString(Js.Get(e, "file"))!, Js.AsString(Js.Get(e, "state"))!, Js.Get(e, "doc") as JsObject)));

        private static JsObject Def(string libName, string id) => LibraryIndex.EntryOf(Lib(libName), id)!.Def!;

        private static JsValue Name(string? s) => s is null ? JsNull.Instance : new JsString(s);

        private static JsValue Summary(PlanRecord r) => Js.Obj(("id", r.Id), ("sectionId", r.SectionId), ("cells", r.Cells), ("responsible", Name(r.Responsible)), ("status", r.Status), ("order", r.Order), ("hidden", r.Hidden));

        private static JsValue IndexView(ComponentIndex lib)
        {
            var comps = new JsObject();
            foreach (var p in lib.Components)
            {
                LibraryEntry e = p.Value;
                comps.Set(p.Key, e.State == "ok" ? Js.Obj(("state", "ok"), ("def", e.Def)) : e.State == "damaged" ? Js.Obj(("state", "damaged")) : Js.Obj(("state", e.State), ("name", e.Name)));
            }
            return Js.Obj(("components", comps), ("environments", lib.Environments));
        }

        private static JsValue PlanView(CopyPlan p) => Js.Obj(("preview", p.Preview), ("adds", new JsArray(p.Adds.Select(a => (JsValue)Js.Obj(("id", a.Id), ("content", a.Content))))));

        private static JsValue NewPartView(NewPart n) => Js.Obj(("id", n.Id), ("content", n.Content));

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            JsValue? A(string k) => c.Get(k);
            string fn = Js.AsString(c.Get("fn"))!;
            var rand = new Queue<double>((c.Get("rand") as JsArray)?.Items.Select(Js.ToNumber) ?? Enumerable.Empty<double>());
            JsObject Doc(string key = "docName") => Parity.Doc(File, Js.AsString(A(key))!);
            string Cmp() => Js.AsString(A("cmpId"))!;
            bool Flag(string k) => Js.StrictEquals(A(k), JsBoolean.True);
            IReadOnlyList<string> Ids(string k) => ((JsArray)A(k)!).Items.Select(x => Js.AsString(x)!).ToList();
            Parity.Check(c, () => fn switch
            {
                "libraryIndex.fromEntries" => IndexView(Lib(Js.AsString(A("libName"))!)),
                "libraryIndex.definitions" => Strings(LibraryIndex.Definitions(Lib(Js.AsString(A("libName"))!), Flag("includeHidden")).Select(d => Js.AsString(d.Get("id"))!)),
                "versionComponents.entries" => new JsArray(VersionComponentList.Entries(Doc(), Flag("includeHidden")).Select(x => (JsValue)Js.Obj(("id", x.Id), ("order", x.Order), ("hidden", x.Hidden)))),
                "versionComponents.nextOrder" => new JsNumber(VersionComponentList.NextOrder(Doc())),
                "versionComponents.idsOf" => Strings(VersionComponentList.IdsOf(Doc())),
                "versionComponents.tabs" => new JsArray(VersionComponentList.Tabs(Doc(), Lib(Js.AsString(A("libName"))!)).Select(t => t.State == "ok" ? Js.Obj(("id", t.Id), ("state", "ok"), ("def", t.Def)) : Js.Obj(("id", t.Id), ("state", "unavailable"), ("why", t.Why!), ("name", t.Name!)))),
                "versionComponents.hasForm" => JsBoolean.Of(VersionComponentList.HasForm(Doc(), Lib(Js.AsString(A("libName"))!))),
                "versionComponents.addable" => new JsArray(VersionComponentList.AddableFor(Doc(), Lib(Js.AsString(A("libName"))!), Ids("templateIds")).Select(x => (JsValue)Js.Obj(("id", x.Id), ("name", x.Name), ("kind", x.Kind), ("fromTemplate", x.FromTemplate), ("removed", x.Removed)))),
                "versionComponents.suggestion" => VersionComponentList.Suggestion(Doc(), Lib(Js.AsString(A("libName"))!), Ids("templateIds"), Ids("dismissed")) is { } s ? Js.Obj(("id", s.Id), ("name", s.Name)) : JsNull.Instance,
                "componentPlan.skippedCount" => new JsNumber(PlanRecords.SkippedCount(Doc(), Cmp())),
                "componentPlan.records" => new JsArray(PlanRecords.Records(Doc(), Cmp(), Flag("includeHidden"), Js.AsString(A("sectionId")) is { Length: > 0 } sec ? sec : null).Select(Summary)),
                "componentPlan.numbers" => NumbersView(PlanRecords.Numbers(PlanRecords.Records(Doc(), Cmp(), Flag("includeHidden"), Js.AsString(A("sectionId")) is { Length: > 0 } sec2 ? sec2 : null))),
                "componentPlan.progress" => new JsArray(PlanRecords.Progress(Doc(), Cmp(), Def("mixed", Cmp()), Flag("noEnvs") ? new JsArray() : Lib("mixed").Environments).Select(p => (JsValue)Js.Obj(("id", p.Id), ("label", p.Label), ("total", p.Total), ("done", p.Done)))),
                "componentPlan.sectionCounts" => new JsArray(PlanRecords.SectionCounts(Doc(), Cmp(), Def("mixed", Cmp())).Select(s => (JsValue)Js.Obj(("id", s.Id), ("label", s.Label), ("count", s.Count)))),
                "componentPlan.moveOrder" => PlanRecords.MoveOrder(PlanRecords.Records(Doc(), Cmp(), false, Js.AsString(A("sectionId"))), Js.AsString(A("id"))!, (int)Js.ToNumber(A("index"))) is { } order ? new JsNumber(order) : JsNull.Instance,
                "componentPlan.statusOf" => Name(PlanRecords.StatusOf(Def("mixed", Cmp()), PlanRecords.Records(Doc(), Cmp(), true).First(r => r.Id == Js.AsString(A("recId"))), Js.AsString(A("envId"))!)),
                "componentPlan.isDone" => JsBoolean.Of(PlanRecords.IsDone(Def("mixed", Cmp()), Js.AsString(A("statusId")))),
                "componentPlan.statusLabel" => new JsString(PlanRecords.StatusLabel(Def("mixed", Cmp()), Js.AsString(A("statusId")))),
                "componentPlan.matches" => Matches(c, Doc(), Cmp()),
                "componentPlan.isFiltering" => JsBoolean.Of(FilterOf(A("filter")!).IsFiltering),
                "componentPlan.newRecord" => NewPartView(PlanRecords.NewRecord(Doc(), Cmp(), Js.AsString(A("sectionId"))!, rand.Dequeue)),
                "componentPlan.columnsOf" => new JsArray(PlanRecords.ColumnsOf(((JsArray)Def("mixed", Cmp()).Get("sections")!).Items.OfType<JsObject>().First(s => Js.IsString(s.Get("id"), Js.AsString(A("sectionId"))!)))
                    .Select(col => (JsValue)Js.Obj(("key", col.Key), ("label", col.Label), ("kind", col.Kind), ("options", col.Options ?? JsNull.Instance)))),
                "componentPlanCopy.sourceCount" => new JsNumber(PlanCopy.SourceCount(Doc("srcDocName"), Cmp())),
                "componentPlanCopy.plan" => PlanView(PlanCopy.Plan(Doc("srcDocName"), Doc("targetDocName"), Cmp(), Def("mixed", Cmp()), u => Ids("known").Contains(u), rand.Dequeue)),
                "componentForm.itemOf" => FormData.ItemOf(Doc(), Cmp(), FieldOf(A("field")!)),
                "componentForm.holderOf" => (JsValue?)FormData.HolderOf(Doc(), Cmp(), Js.AsString(A("fieldId"))!) ?? JsNull.Instance,
                "componentForm.visibleExtras" => new JsArray(FormData.VisibleExtras(Def("mixed", Cmp())).Select(f => (JsValue)ExtraView(Def("mixed", Cmp()), f))),
                "componentForm.baseFields" => new JsArray(FormData.BaseFields.Select(b => (JsValue)Js.Obj(("id", b.Id), ("group", b.Group), ("label", b.Label), ("type", b.Type), ("config", b.Config)))),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Empty(rand);
        }

        private static JsValue NumbersView(Dictionary<string, int> numbers)
        {
            var o = new JsObject();
            foreach (var p in numbers) o.Set(p.Key, p.Value);
            return o;
        }

        private static PlanFilter FilterOf(JsValue f) => new PlanFilter(Js.AsString(Js.Get(f, "responsible")) ?? "", Js.AsString(Js.Get(f, "env")) ?? "", Js.AsString(Js.Get(f, "status")) ?? "");

        private static JsValue Matches(JsObject c, JsObject doc, string cmpId)
        {
            JsObject def = Def("mixed", cmpId);
            List<JsObject> envs = LibraryIndex.VisibleEnvironments(Lib("mixed").Environments);
            string? viewer = Js.AsString(c.Get("viewerId"));
            return new JsArray(PlanRecords.Records(doc, cmpId, true).Select(r => (JsValue)JsBoolean.Of(PlanRecords.Matches(def, r, FilterOf(c.Get("filter")!), envs, viewer))));
        }

        private static FormField FieldOf(JsValue f) => new FormField(Js.AsString(Js.Get(f, "id"))!, "", Js.AsString(Js.Get(f, "label"))!, Js.AsString(Js.Get(f, "type"))!, (JsObject)Js.Get(f, "config")!, false);

        private static JsValue ExtraView(JsObject def, FormField f)
        {
            JsObject src = ((JsArray)def.Get("fields")!).Items.OfType<JsObject>().First(x => Js.IsString(x.Get("id"), f.Id));
            return Js.Obj(("id", f.Id), ("label", f.Label), ("type", f.Type), ("config", f.Config), ("order", src.Get("order")), ("hidden", src.Get("hidden")));
        }
    }
}
