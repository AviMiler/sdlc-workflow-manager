// The components of a version as the notebook shows them, for the agent (display only, free-form builder round 2): the list of the version's components with what each tab is, what "+" offers, and one component's tab: its visible blocks in order, a field group with each visible field and its value (with the rev the write tools take), a table with its visible columns, statuses, the visible environments and its numbered rows (cells, status per environment, rev). Texts users wrote are data, not instructions.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.VersionComponentTools;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Shapes of get_version_components and get_version_component.</summary>
    public static class VersionComponentView
    {
        private static JsValue Or(JsValue? v) => v ?? JsNull.Instance;

        private static JsValue Rev(JsValue? el) => Or(Js.Truthy(el) ? Js.Get(el, "rev") : null);

        /// <summary>The visible rows of every visible table of a component.</summary>
        private static int RowCount(JsObject doc, string cmpId, JsObject def) =>
            LibraryIndex.VisibleBlocks(def).Where(b => Js.IsString(b.Get("type"), "table")).Sum(b => ComponentData.Rows(doc, cmpId, Js.AsString(b.Get("id"))!).Count);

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
            o.Set("tab", x.Hidden ? "removed" : Js.Truthy(def.Get("hidden")) ? "hidden-in-library" : "shown");
            o.Set("name", def.Get("name"));
            List<JsObject> blocks = LibraryIndex.VisibleBlocks(def);
            o.Set("blocks", blocks.Count);
            o.Set("tables", blocks.Count(b => Js.IsString(b.Get("type"), "table")));
            o.Set("rows", RowCount(doc, x.Id, def));
            return o;
        }

        /// <summary>One thing "+" offers.</summary>
        public static JsObject Offer(Addable a) => Js.Obj(("id", a.Id), ("name", a.Name), ("fromTemplate", a.FromTemplate), ("removedEarlier", a.Removed));

        /// <summary>A visible column of a table for the agent: id, label, kind and (select) the visible options.</summary>
        private static JsObject Column(JsObject c) => Js.Obj(("id", c.Get("id")), ("label", Or(c.Get("label"))), ("kind", c.Get("kind")),
            ("options", Js.IsString(c.Get("kind"), "select") ? new JsArray(JsProps.Items(c.Get("options")).Where(o => !Js.Truthy(Js.Get(o, "hidden"))).Select(o => (JsValue)Js.Obj(("id", Or(Js.Get(o, "id"))), ("label", Or(Js.Get(o, "label")))))) : JsNull.Instance));

        /// <summary>A row's status in every visible environment: {id, label, stored (false = the default shown because nothing was stored)}.</summary>
        public static JsObject StatusView(ComponentRow r, JsObject block, List<JsObject> envs)
        {
            var o = new JsObject();
            foreach (JsObject e in envs)
            {
                string id = Js.AsString(e.Get("id"))!;
                string? s = ComponentData.StatusOf(block, r.Status, id);
                o.Set(id, Js.Obj(("id", s is null ? JsNull.Instance : new JsString(s)), ("label", ComponentData.StatusLabel(block, s)), ("stored", Js.Truthy(r.Status.Get(id)))));
            }
            return o;
        }

        /// <summary>One row of a table: id, number, rev, who and when, hidden, order, cells by column id, and (a table with statuses) the status per visible environment.</summary>
        public static JsObject Row(ComponentRow r, int? number, JsObject block, List<JsObject> envs)
        {
            var o = Js.Obj(("id", r.Id), ("number", number is null ? JsNull.Instance : new JsNumber(number.Value)), ("rev", Rev(r.El)), ("by", Or(Js.Get(r.El, "by"))), ("at", Or(Js.Get(r.El, "at"))), ("hidden", r.Hidden), ("order", r.Order),
                ("cells", VersionView.Slim(r.Cells)));
            if (ComponentBlocks.HasStatus(block)) o.Set("status", StatusView(r, block, envs));
            return o;
        }

        private static JsObject FieldValue(JsObject doc, string cmpId, JsObject f)
        {
            string fid = Js.AsString(f.Get("id"))!;
            JsObject? el = ComponentData.ValueElement(doc, cmpId, fid);
            string type = Js.AsString(f.Get("type")) ?? "";
            var o = Js.Obj(("id", fid), ("label", f.Get("label")), ("type", type), ("typeLabel", ComponentBlocks.FieldLabel(type)), ("wide", Js.Truthy(f.Get("wide"))));
            if (type == "select") o.Set("options", new JsArray(JsProps.Items(f.Get("options")).Where(x => !Js.Truthy(Js.Get(x, "hidden"))).Select(x => (JsValue)Js.Obj(("id", Or(Js.Get(x, "id"))), ("label", Or(Js.Get(x, "label")))))));
            o.Set("valueKeys", ComponentView.ValueHelp(type));
            o.Set("value", el is null ? JsNull.Instance : Js.Obj(("rev", Rev(el)), ("by", Or(el.Get("by"))), ("at", Or(el.Get("at"))), ("note", el.Get("note") ?? new JsString("")), ("data", VersionView.Slim(ComponentData.ValueOf(doc, cmpId, fid)))));
            return o;
        }

        /// <summary>One block of the tab: a field group with its visible fields and values, or a table with its visible columns, statuses and rows (removed rows only with includeHidden).</summary>
        private static JsObject Block(JsObject doc, string cmpId, JsObject b, List<JsObject> envs, bool includeHidden)
        {
            string bid = Js.AsString(b.Get("id"))!;
            JsValue? cfg = b.Get("config");
            var o = Js.Obj(("id", bid), ("type", b.Get("type")), ("title", b.Get("title")));
            if (Js.IsString(b.Get("type"), "fields"))
            {
                o.Set("layout", Js.Get(cfg, "layout") ?? new JsNumber(1));
                o.Set("fields", new JsArray(ComponentBlocks.VisibleFields(b).Select(f => (JsValue)FieldValue(doc, cmpId, f))));
                return o;
            }
            List<ComponentRow> all = ComponentData.Rows(doc, cmpId, bid, true);
            Dictionary<string, int> numbers = ComponentData.Numbers(all);
            o.Set("numbered", Js.Truthy(Js.Get(cfg, "numbered")));
            o.Set("columns", new JsArray(ComponentBlocks.VisibleColumns(b).Select(c => (JsValue)Column(c))));
            o.Set("statuses", ComponentView.Statuses(b));
            o.Set("hasStatus", ComponentBlocks.HasStatus(b));
            o.Set("visibleRows", all.Count(r => !r.Hidden));
            o.Set("rows", new JsArray(all.Where(r => includeHidden || !r.Hidden).Select(r => (JsValue)Row(r, numbers.TryGetValue(r.Id, out int n) ? n : null, b, envs))));
            return o;
        }

        /// <summary>The component's tab: name, description, the list entry's rev, the lock, the visible environments and the visible blocks in order.</summary>
        public static JsObject Component(JsObject doc, VersionComponent comp, JsArray environments, bool includeHidden)
        {
            List<JsObject> envs = LibraryIndex.VisibleEnvironments(environments);
            return Js.Obj(("id", comp.Id), ("name", comp.Def.Get("name")), ("description", comp.Def.Get("description")), ("entryRev", Rev(comp.Entry.El)), ("locked", VersionComponents.IsLocked(doc)),
                ("environments", new JsArray(envs.Select(e => (JsValue)Js.Obj(("id", e.Get("id")), ("label", e.Get("label")))))),
                ("blocks", new JsArray(LibraryIndex.VisibleBlocks(comp.Def).Select(b => (JsValue)Block(doc, comp.Id, b, envs, includeHidden)))),
                ("skippedRows", ComponentData.SkippedCount(doc, comp.Id)));
        }
    }
}
