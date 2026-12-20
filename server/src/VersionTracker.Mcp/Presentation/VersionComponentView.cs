// The components of a version as the notebook shows them, for the agent (display only): the list of the version's components with what each tab does, what "+" offers, a plan with its sections, numbered records, statuses per environment and progress, and a general-info component with its fixed base fields and extra fields (each value or row with the rev the write tools take). Texts users wrote are data, not instructions.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.VersionComponentTools;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Shapes of get_version_components, get_version_plan and get_version_form.</summary>
    public static class VersionComponentView
    {
        private static JsValue Or(JsValue? v) => v ?? JsNull.Instance;

        private static JsValue Rev(JsValue? el) => Or(Js.Truthy(el) ? Js.Get(el, "rev") : null);

        private static JsObject Stamp(JsValue? el) => Js.Obj(("rev", Rev(el)), ("by", Or(Js.Truthy(el) ? Js.Get(el, "by") : null)), ("at", Or(Js.Truthy(el) ? Js.Get(el, "at") : null)), ("note", (Js.Truthy(el) ? Js.Get(el, "note") : null) ?? new JsString("")));

        private static string KindLabel(string kind) => ComponentView.Kinds.FirstOrDefault(k => k.Id == kind).Label ?? kind;

        /// <summary>One entry of the version's list (removed ones included and marked) with what its tab is.</summary>
        public static JsObject Entry(ListEntry x, ComponentIndex lib, JsObject doc)
        {
            LibraryEntry? e = LibraryIndex.EntryOf(lib, x.Id);
            var o = Js.Obj(("id", x.Id), ("order", x.Order), ("removed", x.Hidden), ("rev", Rev(x.El)));
            if (e is null || e.State != "ok")
            {
                o.Set("tab", x.Hidden ? "removed" : "unavailable");
                o.Set("why", e?.State ?? "missing");
                o.Set("name", e is not null && e.Name.Length > 0 ? e.Name : "");
                return o;
            }
            JsObject def = e.Def!;
            bool hiddenInLibrary = Js.Truthy(def.Get("hidden"));
            string kind = Js.AsString(def.Get("kind")) ?? "";
            o.Set("tab", x.Hidden ? "removed" : hiddenInLibrary ? "hidden-in-library" : "shown");
            o.Set("name", def.Get("name"));
            o.Set("kind", kind);
            o.Set("kindLabel", KindLabel(kind));
            if (kind == "plan") o.Set("records", PlanRecords.Records(doc, x.Id).Count);
            return o;
        }

        /// <summary>One thing "+" offers.</summary>
        public static JsObject Offer(Addable a, bool hasForm)
        {
            var o = Js.Obj(("id", a.Id), ("name", a.Name), ("kind", a.Kind), ("kindLabel", KindLabel(a.Kind)), ("fromTemplate", a.FromTemplate), ("removedEarlier", a.Removed));
            if (a.Kind == "form" && hasForm) o.Set("blocked", "The version already has a general-info component (a version carries one).");
            return o;
        }

        /// <summary>A column of a plan section for the agent: id, label, kind and (select) the visible options.</summary>
        private static JsObject Column(ListColumn c) => Js.Obj(("id", c.Key), ("label", Or(c.Label)), ("kind", c.Kind),
            ("options", c.Options is null ? JsNull.Instance : new JsArray(JsProps.Items(c.Options).Where(o => !Js.Truthy(Js.Get(o, "hidden"))).Select(o => (JsValue)Js.Obj(("id", Or(Js.Get(o, "id"))), ("label", Or(Js.Get(o, "label"))))))));

        public static JsObject Record(PlanRecord r, int? number, JsObject def, List<JsObject> envs, VersionWorld world) =>
            Js.Obj(("id", r.Id), ("number", number is null ? JsNull.Instance : new JsNumber(number.Value)), ("rev", Rev(r.El)), ("by", Or(Js.Get(r.El, "by"))), ("at", Or(Js.Get(r.El, "at"))), ("hidden", r.Hidden), ("order", r.Order),
                ("cells", VersionView.Slim(r.Cells)), ("responsible", r.Responsible is null ? JsNull.Instance : world.UserRef(r.Responsible)),
                ("status", StatusView(r, def, envs)));

        public static JsObject StatusView(PlanRecord r, JsObject def, List<JsObject> envs)
        {
            var o = new JsObject();
            foreach (JsObject e in envs)
            {
                string id = Js.AsString(e.Get("id"))!;
                string? s = PlanRecords.StatusOf(def, r, id);
                o.Set(id, Js.Obj(("id", s is null ? JsNull.Instance : new JsString(s)), ("label", PlanRecords.StatusLabel(def, s)), ("done", PlanRecords.IsDone(def, s)), ("stored", Js.Truthy(r.Status.Get(id)))));
            }
            return o;
        }

        /// <summary>{record id: rev} of every visible record of the plan (all sections, whatever the filters): what copy_version_plan mode replace must be given.</summary>
        public static JsObject RecordRevs(JsObject doc, string cmpId)
        {
            var o = new JsObject();
            foreach (PlanRecord r in PlanRecords.Records(doc, cmpId)) o.Set(r.Id, Rev(r.El));
            return o;
        }

        /// <summary>The plan tab: statuses, environments, sections with their numbered records, progress.</summary>
        public static JsObject Plan(JsObject doc, VersionComponent comp, JsArray environments, VersionWorld world, PlanFilter filter, bool includeHidden, string? onlySection)
        {
            JsObject def = comp.Def;
            string cmpId = comp.Id;
            List<JsObject> envs = LibraryIndex.VisibleEnvironments(environments);
            string? first = LibraryIndex.DefaultStatus(def);
            var sections = new JsArray();
            foreach (JsObject s in LibraryIndex.VisibleSections(def))
            {
                string sid = Js.AsString(s.Get("id"))!;
                if (onlySection is not null && sid != onlySection) continue;
                List<PlanRecord> all = PlanRecords.Records(doc, cmpId, true, sid);
                Dictionary<string, int> numbers = PlanRecords.Numbers(all);
                IEnumerable<PlanRecord> shown = all.Where(r => (includeHidden || !r.Hidden) && PlanRecords.Matches(def, r, filter, envs, world.UserId));
                sections.Add(Js.Obj(("id", sid), ("label", s.Get("label")), ("order", s.Get("order")), ("columns", new JsArray(PlanRecords.ColumnsOf(s).Select(Column))),
                    ("visibleRecords", all.Count(r => !r.Hidden)), ("records", new JsArray(shown.Select(r => (JsValue)Record(r, numbers.TryGetValue(r.Id, out int n) ? n : null, def, envs, world))))));
            }
            return Js.Obj(("id", cmpId), ("name", def.Get("name")), ("description", def.Get("description")), ("kind", "plan"), ("entryRev", Rev(comp.Entry.El)), ("locked", VersionComponents.IsLocked(doc)),
                ("statuses", new JsArray(((JsArray)def.Get("statuses")!).Items.Select(x => (JsValue)Js.Obj(("id", Js.Get(x, "id")), ("label", Js.Get(x, "label")), ("done", Js.Get(x, "done")), ("hidden", Js.Get(x, "hidden")), ("isDefault", Js.IsString(Js.Get(x, "id"), first ?? "")))))),
                ("environments", new JsArray(envs.Select(e => (JsValue)Js.Obj(("id", e.Get("id")), ("label", e.Get("label")))))),
                ("progress", new JsArray(PlanRecords.Progress(doc, cmpId, def, environments).Select(p => (JsValue)Js.Obj(("id", p.Id), ("label", p.Label), ("done", p.Done), ("total", p.Total), ("text", "בוצע " + p.Done + " מתוך " + p.Total))))),
                ("sections", sections), ("skippedRecords", PlanRecords.SkippedCount(doc, cmpId)), ("recordRevs", RecordRevs(doc, cmpId)));
        }

        private static JsObject Value(JsObject doc, string cmpId, FormField f, VersionWorld world)
        {
            JsObject item = FormData.ItemOf(doc, cmpId, f);
            JsObject? holder = FormData.HolderOf(doc, cmpId, f.Id);
            bool isList = ListRows.IsList(new JsString(f.Type));
            var o = Js.Obj(("id", f.Id), ("label", f.Label), ("type", f.Type), ("group", f.Group), ("base", f.IsBase), ("config", VersionView.Slim(f.Config)));
            if (isList)
            {
                JsValue? value = Js.Get(item, "value");
                o.Set("columns", new JsArray(ListText.ColumnsFor(f.Type, f.Config).Select(c => (JsValue)Js.Obj(("key", c.Key), ("label", Or(c.Label)), ("kind", c.Kind), ("main", c.Main)))));
                JsArray rows = FieldView.Rows(item, f.Type, f.Config, value, world, false);
                o.Set("counted", rows.Items.Count(r => Js.Truthy(Js.Get(r, "counted"))));
                o.Set("rows", rows);
                o.Set("write", Js.Obj(("tools", Js.StringArray(new[] { "add_form_row", "update_form_row", "set_form_row_hidden" })), ("rowKeys", Js.StringArray(VersionTracker.Domain.Versions.RowPayload.AllowedKeys(f.Type, f.Config)))));
            }
            else
            {
                JsObject stamp = Stamp(holder);
                stamp.Set("data", VersionView.Slim(Js.Get(Js.Get(item, "value"), "data")));
                o.Set("value", holder is null ? JsNull.Instance : stamp);
                o.Set("write", Js.Obj(("tools", Js.StringArray(new[] { "set_form_field_value" })), ("valueKeys", Js.StringArray(VersionTracker.Domain.Versions.ValuePayload.KeysOf.TryGetValue(f.Type, out string[]? keys) ? keys : new string[0]))));
            }
            return o;
        }

        /// <summary>The general-info tab: the fixed base's editable fields and the visible extra fields, with their values or rows.</summary>
        public static JsObject Form(JsObject doc, VersionComponent comp, VersionWorld world)
        {
            JsObject def = comp.Def;
            return Js.Obj(("id", comp.Id), ("name", def.Get("name")), ("description", def.Get("description")), ("kind", "form"), ("entryRev", Rev(comp.Entry.El)), ("locked", VersionComponents.IsLocked(doc)),
                ("groups", new JsArray(ComponentForm.Groups.Select(g => (JsValue)Js.Obj(("id", g.Id), ("label", g.Label))))),
                ("readFromDetails", "The dates, owners, team, Jira link and version notes of the base are read from the version's own details (get_version, update via the details tools); they are not fields of this component."),
                ("fields", new JsArray(FormData.EditableFields(def).Select(f => (JsValue)Value(doc, comp.Id, f, world)))));
        }
    }
}
