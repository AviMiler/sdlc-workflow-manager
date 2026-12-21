// Template builders (port of js/model/templates.js newTemplate/newStage/newItem/nextOrder/cloneTemplate): a new empty template, a new stage, a new field (config from the type defaults, performers in its own access element), and a copy with all new ids.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Templates
{
    /// <summary>Same behaviour as js/model/templates.js. Props are JS-like objects (undefined keys fall back to the JS defaults).</summary>
    public static class TemplateFactory
    {
        /// <summary>The schemaVersion every new template carries.</summary>
        public const int SchemaVersion = 3;

        /// <summary>newTemplate: {schemaVersion:3, id, rev:1, def:{name, description, hidden:false}, rules: default rules, stages:[]}.</summary>
        public static JsObject NewTemplate(JsValue props, Actor actor, string now, Func<double>? rng = null, string? id = null) => Js.Obj(
            ("schemaVersion", SchemaVersion),
            ("id", id ?? IdFactory.NewId("tpl", rng)),
            ("rev", 1),
            ("def", ElementModel.NewElement(Js.Obj(("name", Js.Get(props, "name")), ("description", Js.Or(Js.Get(props, "description"), "")), ("hidden", false)), actor, now)),
            ("rules", ElementModel.NewElement(FieldConfigRules.DefaultRules(), actor, now)),
            ("stages", new JsArray()));

        /// <summary>newStage: {id, def:{title, order (10), description, dependsOn, hidden}, items:[]}.</summary>
        public static JsObject NewStage(JsValue props, Actor actor, string now, Func<double>? rng = null, string? id = null)
        {
            JsValue? order = Js.Get(props, "order");
            var def = Js.Obj(("title", Js.Get(props, "title")), ("order", order ?? new JsNumber(10)), ("description", Js.Or(Js.Get(props, "description"), "")),
                ("dependsOn", Js.Or(Js.Get(props, "dependsOn"), () => new JsArray())), ("hidden", Js.Truthy(Js.Get(props, "hidden"))));
            return Js.Obj(("id", id ?? IdFactory.NewId("stg", rng)), ("def", ElementModel.NewElement(def, actor, now)), ("items", new JsArray()));
        }

        /// <summary>newItem: a field of a known type (throws 'Unknown field type: x'). props.access = {performers} (ignored for display-only types); withValue adds the empty value element (versions).</summary>
        public static JsObject NewItem(string type, JsValue props, Actor actor, string now, Func<double>? rng = null, string? id = null, bool withValue = false)
        {
            if (!FieldTypeCatalog.IsKnown(type)) throw new Exception("Unknown field type: " + type);
            bool display = FieldTypeCatalog.Get(type)!.DisplayOnly;
            JsObject config = FieldTypeCatalog.DefaultConfig(type);
            Js.AssignInto(config, Js.Or(Js.Get(props, "config"), () => new JsObject()));
            JsValue? order = Js.Get(props, "order");
            var def = Js.Obj(("type", type), ("label", Js.Or(Js.Get(props, "label"), "")), ("help", Js.Or(Js.Get(props, "help"), "")),
                ("requirement", display ? new JsString("optional") : Js.Or(Js.Get(props, "requirement"), "warn")), ("allowNA", Js.Truthy(Js.Get(props, "allowNA"))),
                ("dependsOn", Js.Or(Js.Get(props, "dependsOn"), () => new JsArray())), ("order", order ?? new JsNumber(10)), ("config", config), ("hidden", Js.Truthy(Js.Get(props, "hidden"))));
            var item = Js.Obj(("id", id ?? IdFactory.NewId("itm", rng)), ("def", ElementModel.NewElement(def, actor, now)));
            JsValue? access = Js.Get(props, "access");
            if (Js.Truthy(access) && !display) item.Set("access", ElementModel.NewElement(access, actor, now));
            if (withValue && !display) item.Set("value", ElementModel.NewElement(Js.Obj(("data", new JsObject()), ("na", JsNull.Instance)), actor, now));
            return item;
        }

        /// <summary>nextOrder: max order + 10 (10 for an empty list).</summary>
        public static double NextOrder(IEnumerable<JsValue> defs) => defs.Aggregate(0.0, (m, d) => Math.Max(m, Js.ToNumber(Js.Get(d, "order")))) + 10;

        private static JsArray Remap(JsValue? deps, string key, IReadOnlyDictionary<string, string> map)
        {
            var output = new JsArray();
            foreach (JsValue d in Js.ArrayOrEmpty(deps, "dependsOn").Items)
            {
                var copy = new JsObject();
                Js.AssignInto(copy, d);
                string? old = Js.AsString(Js.Get(d, key));
                copy.Set(key, old is not null && map.TryGetValue(old, out string? mapped) ? new JsString(mapped) : Js.Get(d, key));
                output.Add(copy);
            }
            return output;
        }

        /// <summary>The rule for the copy: every soon rule follows its stage to the new stage id ('last' stays); a rule naming a stage the source does not have is dropped.</summary>
        private static JsObject RemapRiskRule(JsObject rule, JsArray srcStages, IReadOnlyDictionary<string, string> map)
        {
            var stageIds = new HashSet<string>(srcStages.Items.Select(s => Js.ToJsString(Js.Get(s, "id"))), StringComparer.Ordinal);
            var soon = new JsArray();
            foreach (JsValue r in ((JsArray)rule.Get("soonRules")!).Items)
            {
                string stage = Js.ToJsString(Js.Get(r, "stage"));
                if (stage != "last" && !stageIds.Contains(stage)) continue;
                var copy = new JsObject();
                Js.AssignInto(copy, r);
                copy.Set("stage", stage == "last" ? "last" : map[stage]);
                soon.Add(copy);
            }
            var output = new JsObject();
            Js.AssignInto(output, rule);
            output.Set("soonRules", soon);
            return output;
        }

        /// <summary>cloneTemplate: all new ids (stages and fields first, then the template), dependencies remapped, fresh rev-1 elements, a valid risk rule and the visible components copied, name + " (עותק)".</summary>
        public static JsObject CloneTemplate(JsObject src, Actor actor, string now, Func<double>? rng = null)
        {
            var map = new Dictionary<string, string>(StringComparer.Ordinal);
            JsArray stages = Js.ArrayOrEmpty(src.Get("stages"), "src.stages");
            foreach (JsValue s in stages.Items)
            {
                map[Js.ToJsString(Js.Get(s, "id"))] = IdFactory.NewId("stg", rng);
                foreach (JsValue i in Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items) map[Js.ToJsString(Js.Get(i, "id"))] = IdFactory.NewId("itm", rng);
            }
            JsObject srcDef = ElementModel.ContentOf(src.Get("def"));
            JsObject copy = NewTemplate(Js.Obj(("name", Js.ToJsString(srcDef.Get("name")) + " (עותק)"), ("description", Js.Get(src.Get("def"), "description"))), actor, now, rng);
            copy.Set("rules", ElementModel.NewElement(ElementModel.ContentOf(src.Get("rules")), actor, now));
            JsValue? risk = src.Get("riskRule");
            if (Js.Truthy(risk) && RiskRules.IsRiskRule(ElementModel.ContentOf(risk))) copy.Set("riskRule", ElementModel.NewElement(RemapRiskRule(ElementModel.ContentOf(risk), stages, map), actor, now));
            JsObject components = CopyComponentList(src, actor, now);
            if (components.Count > 0) copy.Set("components", components);
            var newStages = new JsArray();
            foreach (JsValue s in stages.Items)
            {
                JsObject sdef = ElementModel.ContentOf(Js.Get(s, "def"));
                sdef.Set("dependsOn", Remap(Js.Get(Js.Get(s, "def"), "dependsOn"), "stageId", map));
                var items = new JsArray();
                foreach (JsValue i in Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items)
                {
                    JsObject idef = ElementModel.ContentOf(Js.Get(i, "def"));
                    idef.Set("dependsOn", Remap(Js.Get(Js.Get(i, "def"), "dependsOn"), "itemId", map));
                    var item = Js.Obj(("id", map[Js.ToJsString(Js.Get(i, "id"))]), ("def", ElementModel.NewElement(idef, actor, now)));
                    JsValue? access = Js.Get(i, "access");
                    if (Js.Truthy(access)) item.Set("access", ElementModel.NewElement(ElementModel.ContentOf(access), actor, now));
                    items.Add(item);
                }
                newStages.Add(Js.Obj(("id", map[Js.ToJsString(Js.Get(s, "id"))]), ("def", ElementModel.NewElement(sdef, actor, now)), ("items", items)));
            }
            copy.Set("stages", newStages);
            return copy;
        }

        /// <summary>versionComponents.copyList: every visible list entry (same order) as a new element {order, hidden:false} by the creator.</summary>
        public static JsObject CopyComponentList(JsValue? srcDoc, Actor actor, string now)
        {
            var output = new JsObject();
            JsObject visible = VersionComponents.VisibleContent(srcDoc);
            foreach (string id in visible.Keys) output.Set(id, ElementModel.NewElement(visible.Get(id), actor, now));
            return output;
        }
    }
}
