// The component library model (port of js/model/componentLibrary.js: normalize, environmentsOf, nextOrder, newComponent, cloneComponent, newSection, newField, newStatus, newEnvironment, newEnvironmentsDoc, templateUseCount): the read form of a component file and of the environments file, and the new documents and parts the library screen writes.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>A part that is not stored yet: its id and the content to write at its path.</summary>
    public sealed record NewPart(string Id, JsObject Content);

    /// <summary>Same behaviour as the model half of js/model/componentLibrary.js.</summary>
    public static class ComponentLibrary
    {
        /// <summary>The library folder.</summary>
        public const string Dir = "components";

        /// <summary>The environments file, inside the library folder.</summary>
        public const string EnvFile = "environments.json";

        /// <summary>The environments file's path.</summary>
        public const string EnvPath = Dir + "/" + EnvFile;

        /// <summary>The statuses a new plan starts with ("לא בוצע", "בוצע" = done).</summary>
        public static readonly (string Label, bool Done)[] DefaultStatuses = { ("לא בוצע", false), ("בוצע", true) };

        /// <summary>pathOf: the file of a component.</summary>
        public static string PathOf(string id) => Dir + "/" + id + ".json";

        private static double Num(JsValue? v) => v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : 0;

        private static string Str(JsValue? v) => Js.ToJsString(Js.Or(v, new JsString("")));

        private static bool IsPlain(JsValue? v) => v is JsObject;

        private static int ByOrder(JsObject a, JsObject b)
        {
            int c = Num(a.Get("order")).CompareTo(Num(b.Get("order")));
            if (c != 0) return c;
            c = string.CompareOrdinal(Str(a.Get("at")), Str(b.Get("at"))); // JS localeCompare; ISO times order the same
            if (c != 0) return c;
            return string.CompareOrdinal(Js.AsString(a.Get("id")), Js.AsString(b.Get("id")));
        }

        private static JsArray Sorted(IEnumerable<JsObject> items) => new JsArray(items.Select((x, i) => (x, i)).OrderBy(p => p.x, Comparer<JsObject>.Create(ByOrder)).ThenBy(p => p.i).Select(p => (JsValue)p.x));

        /// <summary>statusesOf: the stored status list, keeping only sound entries ({id, label, done, hidden}).</summary>
        private static JsArray StatusesOf(JsValue? list) => new JsArray(JsProps.Items(list).Where(s => s is JsObject && IdFactory.IsId(Js.AsString(Js.Get(s, "id")), "sts"))
            .Select(s => (JsValue)Js.Obj(("id", Js.Get(s, "id")), ("label", Str(Js.Get(s, "label"))), ("done", Js.StrictEquals(Js.Get(s, "done"), JsBoolean.True)), ("hidden", Js.StrictEquals(Js.Get(s, "hidden"), JsBoolean.True)))));

        /// <summary>
        /// normalize: the read form of a component file: {id, kind, name, description, hidden, sections (sorted, hidden ones included), statuses, fields (sorted)}; null when it is not a usable component document (no def element or no id).
        /// A section keeps `at`, a field does not.
        /// </summary>
        public static JsObject? Normalize(JsValue? doc)
        {
            if (doc is not JsObject d || d.Get("def") is not JsObject def || d.Get("id") is not JsString id) return null;
            JsObject sections = d.Get("sections") as JsObject ?? new JsObject();
            JsObject fields = d.Get("fields") as JsObject ?? new JsObject();
            var secs = sections.Keys.Where(k => IdFactory.IsId(k, "sec") && IsPlain(sections.Get(k))).Select(k =>
            {
                var el = (JsObject)sections.Get(k)!;
                return Js.Obj(("id", k), ("label", Str(el.Get("label"))), ("order", Num(el.Get("order"))), ("hidden", Js.StrictEquals(el.Get("hidden"), JsBoolean.True)),
                    ("columns", el.Get("columns") is JsArray cols ? new JsArray(cols.Items.Where(IsPlain).Select(c => Js.DeepClone(c)!)) : new JsArray()), ("at", el.Get("at")));
            });
            var flds = Sorted(fields.Keys.Where(k => IdFactory.IsId(k, "fld") && IsPlain(fields.Get(k))).Select(k =>
            {
                var el = (JsObject)fields.Get(k)!;
                return Js.Obj(("id", k), ("label", Str(el.Get("label"))), ("type", Str(el.Get("type"))), ("config", el.Get("config") is JsObject cfg ? Js.DeepClone(cfg) : new JsObject()),
                    ("order", Num(el.Get("order"))), ("hidden", Js.StrictEquals(el.Get("hidden"), JsBoolean.True)), ("at", el.Get("at")));
            })).Items.Select(f => { ((JsObject)f).Remove("at"); return f; });
            JsValue? statuses = d.Get("statuses") is JsObject st ? st.Get("list") : null;
            return Js.Obj(("id", id), ("kind", Str(def.Get("kind"))), ("name", Str(def.Get("name"))), ("description", Str(def.Get("description"))), ("hidden", Js.StrictEquals(def.Get("hidden"), JsBoolean.True)),
                ("sections", Sorted(secs)), ("statuses", StatusesOf(statuses)), ("fields", new JsArray(flds)));
        }

        /// <summary>environmentsOf: every environment of components/environments.json (hidden ones too) as {id, label, order, hidden}, sorted by order, creation time, id; damaged entries skipped.</summary>
        public static JsArray EnvironmentsOf(JsValue? doc)
        {
            JsObject map = doc is JsObject d && d.Get("environments") is JsObject m ? m : new JsObject();
            JsArray sorted = Sorted(map.Keys.Where(k => IdFactory.IsId(k, "env") && IsPlain(map.Get(k))).Select(k =>
            {
                var el = (JsObject)map.Get(k)!;
                return Js.Obj(("id", k), ("label", Str(el.Get("label"))), ("order", Num(el.Get("order"))), ("hidden", Js.StrictEquals(el.Get("hidden"), JsBoolean.True)), ("at", el.Get("at")));
            }));
            return new JsArray(sorted.Items.Select(e => (JsValue)Js.Obj(("id", Js.Get(e, "id")), ("label", Js.Get(e, "label")), ("order", Js.Get(e, "order")), ("hidden", Js.Get(e, "hidden")))));
        }

        /// <summary>nextOrder: the highest order of a map of elements (or a list) plus 10; 10 when empty.</summary>
        public static double NextOrder(JsValue? items)
        {
            IEnumerable<JsValue> list = items is JsArray a ? a.Items : items is JsObject o ? o.Keys.Select(k => o.Get(k)!) : Enumerable.Empty<JsValue>();
            return list.Aggregate(0.0, (m, x) => Math.Max(m, IsPlain(x) ? Num(Js.Get(x, "order")) : 0)) + 10;
        }

        /// <summary>
        /// newComponent: a new component file (schemaVersion 1, rev 1): a plan starts with no sections and the default statuses; a form starts with no extra fields.
        /// </summary>
        /// <exception cref="ArgumentException">For a kind the library does not know.</exception>
        public static JsObject NewComponent(string kind, string? name, string? description, Actor actor, string now, Func<double>? rng = null)
        {
            if (!ComponentCatalog.IsKnownKind(new JsString(kind))) throw new ArgumentException("Unknown component kind: " + kind);
            var doc = Js.Obj(("schemaVersion", 1), ("id", IdFactory.NewId("cmp", rng)), ("rev", 1),
                ("def", ElementModel.NewElement(Js.Obj(("kind", kind), ("name", Js.Trim(name ?? "")), ("description", description ?? ""), ("hidden", false)), actor, now)),
                ("sections", new JsObject()));
            if (kind == "form") doc.Set("fields", new JsObject());
            if (kind == "plan")
                doc.Set("statuses", ElementModel.NewElement(Js.Obj(("list", new JsArray(DefaultStatuses.Select(s => (JsValue)Js.Obj(("id", IdFactory.NewId("sts", rng)), ("label", s.Label), ("done", s.Done), ("hidden", false)))))), actor, now));
            return doc;
        }

        /// <summary>cloneComponent: a copy under a new id: the same sections (new section ids, same column ids), extra fields (new ids) and statuses (same ids), name + " (עותק)", every element at rev 1.</summary>
        public static JsObject CloneComponent(JsValue src, Actor actor, string now, Func<double>? rng = null)
        {
            JsObject def = Normalize(src) ?? throw new JsTypeError("Cannot read properties of null (reading 'kind')");
            JsObject doc = NewComponent(Js.AsString(def.Get("kind"))!, Js.AsString(def.Get("name")) + " (עותק)", Js.AsString(def.Get("description")), actor, now, rng);
            var sections = (JsObject)doc.Get("sections")!;
            foreach (JsValue s in ((JsArray)def.Get("sections")!).Items)
                sections.Set(IdFactory.NewId("sec", rng), ElementModel.NewElement(Js.Obj(("label", Js.Get(s, "label")), ("order", Js.Get(s, "order")), ("hidden", Js.Get(s, "hidden")), ("columns", Js.DeepClone(Js.Get(s, "columns")))), actor, now));
            JsObject target = doc.Get("fields") as JsObject ?? new JsObject();
            foreach (JsValue f in ((JsArray)def.Get("fields")!).Items)
                target.Set(IdFactory.NewId("fld", rng), ElementModel.NewElement(Js.Obj(("label", Js.Get(f, "label")), ("type", Js.Get(f, "type")), ("config", Js.DeepClone(Js.Get(f, "config"))), ("order", Js.Get(f, "order")), ("hidden", Js.Get(f, "hidden"))), actor, now));
            if (Js.Truthy(Js.Get(src, "statuses")))
                doc.Set("statuses", ElementModel.NewElement(Js.Obj(("list", new JsArray(((JsArray)def.Get("statuses")!).Items.Select(s => Js.DeepClone(s)!)))), actor, now));
            return doc;
        }

        /// <summary>newSection: a new section (not stored) with the next order and no columns.</summary>
        public static NewPart NewSection(JsValue doc, string? label, Func<double>? rng = null) =>
            new NewPart(IdFactory.NewId("sec", rng), Js.Obj(("label", Js.Trim(label ?? "")), ("order", NextOrder(Js.Get(doc, "sections"))), ("hidden", false), ("columns", new JsArray())));

        /// <summary>newField: a new extra field of a form (not stored) with the next order.</summary>
        public static NewPart NewField(JsValue doc, string? label, string type, JsObject? config, Func<double>? rng = null) =>
            new NewPart(IdFactory.NewId("fld", rng), Js.Obj(("label", Js.Trim(label ?? "")), ("type", type), ("config", config ?? new JsObject()), ("order", NextOrder(Js.Get(doc, "fields"))), ("hidden", false)));

        /// <summary>newStatus: a new visible status.</summary>
        public static JsObject NewStatus(string? label, bool done, Func<double>? rng = null) => Js.Obj(("id", IdFactory.NewId("sts", rng)), ("label", Js.Trim(label ?? "")), ("done", done), ("hidden", false));

        /// <summary>newEnvironment: a new environment (not stored) with the next order; envDoc is null when the file does not exist yet.</summary>
        public static NewPart NewEnvironment(JsValue? envDoc, string? label, Func<double>? rng = null) =>
            new NewPart(IdFactory.NewId("env", rng), Js.Obj(("label", Js.Trim(label ?? "")), ("order", NextOrder(Js.Truthy(envDoc) ? Js.Get(envDoc, "environments") : null)), ("hidden", false)));

        /// <summary>newEnvironmentsDoc: a new, empty environments file.</summary>
        public static JsObject NewEnvironmentsDoc() => Js.Obj(("schemaVersion", 1), ("id", "environments"), ("rev", 1), ("environments", new JsObject()));

        /// <summary>templateUseCount: how many visible templates carry the component on their list (not hidden on it).</summary>
        public static int TemplateUseCount(IEnumerable<(string State, JsObject? Doc)> templates, string componentId) => templates.Count(t => UsesComponent(t.State, t.Doc, componentId));

        /// <summary>One template (state ok, not hidden) that lists the component and has not hidden it.</summary>
        public static bool UsesComponent(string state, JsObject? doc, string componentId) =>
            state == "ok" && doc is not null && !(doc.Get("def") is JsObject def && Js.Truthy(def.Get("hidden"))) && doc.Get("components") is JsObject m && m.Get(componentId) is JsObject e && !Js.StrictEquals(e.Get("hidden"), JsBoolean.True);
    }
}
