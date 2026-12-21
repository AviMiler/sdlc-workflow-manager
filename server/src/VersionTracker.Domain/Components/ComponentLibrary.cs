// The component library model (port of js/model/componentLibrary.js: normalize, environmentsOf, nextOrder, newComponent, cloneComponent, newBlock, newEnvironment, newEnvironmentsDoc, templateUseCount): the read form of a component file (def and blocks: field groups and tables) and of the environments file, and the new documents and parts the library screen writes.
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

        /// <summary>pathOf: the file of a component.</summary>
        public static string PathOf(string id) => Dir + "/" + id + ".json";

        /// <summary>The dirty path of a block in a component file.</summary>
        public static string BlockPath(string blockId) => "block:" + blockId;

        private static double Num(JsValue? v) => v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : 0;

        private static string Str(JsValue? v) => Js.ToJsString(Js.Or(v, new JsString("")));

        private static int ByOrder(JsObject a, JsObject b)
        {
            int c = Num(a.Get("order")).CompareTo(Num(b.Get("order")));
            if (c != 0) return c;
            c = string.CompareOrdinal(Str(a.Get("at")), Str(b.Get("at"))); // JS localeCompare; ISO times order the same
            if (c != 0) return c;
            return string.CompareOrdinal(Js.AsString(a.Get("id")), Js.AsString(b.Get("id")));
        }

        private static JsArray Sorted(IEnumerable<JsObject> items) => new JsArray(items.Select((x, i) => (x, i)).OrderBy(p => p.x, Comparer<JsObject>.Create(ByOrder)).ThenBy(p => p.i).Select(p => (JsValue)p.x));

        /// <summary>
        /// normalize: the read form of a component file: {id, name, description, hidden, blocks (sorted, hidden ones included; a block of an unknown type is left out)}; null when it is not a usable component document (no def element or no id).
        /// A block is {id, type, title, order, hidden, config (copied as stored)}.
        /// </summary>
        public static JsObject? Normalize(JsValue? doc)
        {
            if (doc is not JsObject d || d.Get("def") is not JsObject def || d.Get("id") is not JsString id) return null;
            JsObject blocks = d.Get("blocks") as JsObject ?? new JsObject();
            JsArray sorted = Sorted(blocks.Keys.Where(k => IdFactory.IsId(k, "blk") && blocks.Get(k) is JsObject el && ComponentBlocks.IsBlockType(el.Get("type"))).Select(k =>
            {
                var el = (JsObject)blocks.Get(k)!;
                return Js.Obj(("id", k), ("type", Str(el.Get("type"))), ("title", Str(el.Get("title"))), ("order", Num(el.Get("order"))), ("hidden", Js.StrictEquals(el.Get("hidden"), JsBoolean.True)),
                    ("config", el.Get("config") is JsObject cfg ? Js.DeepClone(cfg) : new JsObject()), ("at", el.Get("at")));
            }));
            foreach (JsValue b in sorted.Items) ((JsObject)b).Remove("at");
            return Js.Obj(("id", id), ("name", Str(def.Get("name"))), ("description", Str(def.Get("description"))), ("hidden", Js.StrictEquals(def.Get("hidden"), JsBoolean.True)), ("blocks", sorted));
        }

        /// <summary>environmentsOf: every environment of components/environments.json (hidden ones too) as {id, label, order, hidden}, sorted by order, creation time, id; damaged entries skipped.</summary>
        public static JsArray EnvironmentsOf(JsValue? doc)
        {
            JsObject map = doc is JsObject d && d.Get("environments") is JsObject m ? m : new JsObject();
            JsArray sorted = Sorted(map.Keys.Where(k => IdFactory.IsId(k, "env") && map.Get(k) is JsObject).Select(k =>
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
            return list.Aggregate(0.0, (m, x) => Math.Max(m, x is JsObject ? Num(Js.Get(x, "order")) : 0)) + 10;
        }

        /// <summary>newComponent: a new, empty component file (schemaVersion 1, rev 1, no blocks).</summary>
        public static JsObject NewComponent(string? name, string? description, Actor actor, string now, Func<double>? rng = null) =>
            Js.Obj(("schemaVersion", 1), ("id", IdFactory.NewId("cmp", rng)), ("rev", 1),
                ("def", ElementModel.NewElement(Js.Obj(("name", Js.Trim(name ?? "")), ("description", description ?? ""), ("hidden", false)), actor, now)),
                ("blocks", new JsObject()));

        /// <summary>cloneComponent: a copy under a new id: the same blocks (new block ids; field, column and status ids are kept), name + " (עותק)", every element at rev 1.</summary>
        public static JsObject CloneComponent(JsValue? src, Actor actor, string now, Func<double>? rng = null)
        {
            JsObject def = Normalize(src) ?? throw new JsTypeError("Cannot read properties of null (reading 'name')");
            JsObject doc = NewComponent(Js.AsString(def.Get("name")) + " (עותק)", Js.AsString(def.Get("description")), actor, now, rng);
            var blocks = (JsObject)doc.Get("blocks")!;
            foreach (JsValue b in ((JsArray)def.Get("blocks")!).Items)
                blocks.Set(IdFactory.NewId("blk", rng), ElementModel.NewElement(Js.Obj(("type", Js.Get(b, "type")), ("title", Js.Get(b, "title")), ("order", Js.Get(b, "order")), ("hidden", Js.Get(b, "hidden")), ("config", Js.DeepClone(Js.Get(b, "config")))), actor, now));
            return doc;
        }

        /// <summary>newBlock: a new, empty block at the end of the component (not stored).</summary>
        /// <exception cref="Exception">'Unknown block type: x' for an unknown type (the id is drawn first, as in JS).</exception>
        public static NewPart NewBlock(JsValue? doc, string? type, Func<double>? rng = null)
        {
            string id = IdFactory.NewId("blk", rng);
            return new NewPart(id, ComponentBlocks.NewBlockContent(type, NextOrder(Js.Get(doc, "blocks"))));
        }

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
