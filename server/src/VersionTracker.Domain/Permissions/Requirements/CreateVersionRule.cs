// The new-version rule (port of createVersion / itemsToCheck in the former js/model/permissionsRequiredAccess.js and templatePerformers in the former js/model/authorize.js): a new version file is a faithful copy of an existing template (stages, fields, defs, performers, component list), opened by an owner of its system as creator and only manager, with a team of position holders.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using static VersionTracker.Domain.Permissions.Requirements.ShapeChecks;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>createVersion and the template facts it checks against.</summary>
    public static class CreateVersionRule
    {
        /// <summary>What versions.createVersionFromTemplate writes as meta.status.</summary>
        public const string InitialStatus = "planning";

        /// <summary>
        /// templatePerformers: {stages: id -&gt; true, items: id -&gt; {performers} ("all" or positions; null for a display-only field; {damaged:true} for unreadable performers),
        /// stageDefs / itemDefs: id -&gt; def content (null when the def is not an object), components: the visible list entries}. Ids are used as JS property keys; an id "__proto__"
        /// creates no own key in JS (the assignment changes the prototype), so it is skipped here too.
        /// </summary>
        public static JsObject TemplateFactsOf(JsObject tpl)
        {
            JsObject stages = new JsObject(), items = new JsObject(), stageDefs = new JsObject(), itemDefs = new JsObject();
            void Put(JsObject map, JsValue? id, JsValue value)
            {
                string key = JsProps.Key(id);
                if (key != "__proto__") map.Set(key, value);
            }
            foreach (JsValue s in JsProps.Items(tpl.Get("stages")).Where(x => x is JsObject))
            {
                Put(stages, Js.Get(s, "id"), JsBoolean.True);
                Put(stageDefs, Js.Get(s, "id"), Js.Get(s, "def") is JsObject sd ? ElementModel.ContentOf(sd) : JsNull.Instance);
                foreach (JsValue i in JsProps.Items(Js.Get(s, "items")).Where(x => x is JsObject))
                {
                    Put(itemDefs, Js.Get(i, "id"), Js.Get(i, "def") is JsObject id ? ElementModel.ContentOf(id) : JsNull.Instance);
                    PerformersSpec spec = TeamRules.PerformersSpecOf(i);
                    JsValue want = spec.Damaged ? Js.Obj(("damaged", true))
                        : spec.Mode == "none" ? JsNull.Instance
                        : Js.Obj(("performers", spec.Mode == "all" ? new JsString("all") : Js.StringArray(spec.Positions)));
                    Put(items, Js.Get(i, "id"), want);
                }
            }
            return Js.Obj(("stages", stages), ("items", items), ("stageDefs", stageDefs), ("itemDefs", itemDefs), ("components", VersionComponents.VisibleContent(tpl)));
        }

        /// <summary>valueIsEmpty: nothing filled in a new field's value element (no data, NA, "no content" mark or entries).</summary>
        private static bool ValueIsEmpty(JsValue? v)
        {
            if (v is null) return true;
            if (v is not JsObject o) return false;
            JsValue? entries = o.Get("entries");
            return ElementModel.IsEmptyValueContent(ElementModel.ContentOf(o)) && (entries is null || (entries is JsObject e && e.Count == 0));
        }

        /// <summary>sameDef: the def element is exactly the template's def of that id (fails closed when the template fact is missing).</summary>
        private static bool SameDef(JsValue? el, JsValue? defs, JsValue? id) =>
            el is JsObject && defs is JsObject && JsProps.Has(defs, id) && JsProps.Get(defs, id) is JsObject want && ElementModel.ContentEquals(ElementModel.ContentOf(el), want);

        /// <summary>exact: a plain element whose content equals `want`.</summary>
        private static bool Exact(JsValue? el, JsValue? want) => el is JsObject && ElementModel.ContentEquals(ElementModel.ContentOf(el), want);

        /// <summary>itemsToCheck: each field of the new version with the template's performers for it; null when a stage or field is not the template's (def included), a stage carries access, a template field is damaged, or a value is filled.</summary>
        private static List<(JsValue Item, JsValue? Want)>? ItemsToCheck(JsValue doc, JsValue tpl)
        {
            var output = new List<(JsValue, JsValue?)>();
            JsValue? tplStages = Js.Get(tpl, "stages"), tplItems = Js.Get(tpl, "items");
            foreach (JsValue s in JsProps.Items(Js.Get(doc, "stages")))
            {
                if (s is not JsObject || !JsProps.Has(tplStages, Js.Get(s, "id")) || JsProps.Has(s, "access") || !SameDef(Js.Get(s, "def"), Js.Get(tpl, "stageDefs"), Js.Get(s, "id"))) return null;
                foreach (JsValue i in JsProps.Items(Js.Get(s, "items")))
                {
                    if (i is not JsObject || !JsProps.Has(tplItems, Js.Get(i, "id")) || !ValueIsEmpty(Js.Get(i, "value")) || !SameDef(Js.Get(i, "def"), Js.Get(tpl, "itemDefs"), Js.Get(i, "id"))) return null;
                    JsValue? want = JsProps.Get(tplItems, Js.Get(i, "id"));
                    if (want is not JsNull && !(want is JsObject w && w.Has("performers"))) return null;
                    output.Add((i, want));
                }
            }
            return output;
        }

        /// <summary>
        /// createVersion: only an owner of its system (or scope.all) opens a new version, from a template that exists, as its creator and only manager, at schemaVersion 3 with no members
        /// list, no side lists and the template's visible component list (no data, no snapshot). Every stage and field is the template's, def included; each field's performers are exactly
        /// the template's; the team holds only {hidden:false} elements of positions the version uses (one holders requirement per position).
        /// </summary>
        public static void CreateVersion(RequiredResult res, string file, JsValue? doc, Actor? actor, DocumentFacts facts)
        {
            void Bad() => res.Refuse(file, "forbidden-document");
            JsValue? origin = Js.Get(doc, "origin");
            JsValue? by = Js.Truthy(origin) && Js.Truthy(Js.Get(origin, "createdBy")) ? Js.Get(Js.Get(origin, "createdBy"), "id") : null;
            JsObject managers = Js.Get(doc, "managers") as JsObject ?? new JsObject();
            if (facts.TemplateExists != true) { res.Refuse(file, "forbidden-document", "template-missing"); return; }
            JsValue? meta = Js.Get(doc, "meta");
            if (actor is null || !Js.StrictEquals(Js.Get(doc, "schemaVersion"), new JsNumber(3)) || !Js.StrictEquals(by, actor.Id is null ? null : new JsString(actor.Id))
                || !Js.Truthy(meta) || !Js.Truthy(Js.Get(meta, "productId")) || Has(doc, "members")) { Bad(); return; }
            if (!SideListRules.StartsEmpty(doc)) { Bad(); return; }
            JsValue? tp = facts.TemplatePerformers;
            if (!ComponentShapes.NewVersionOk(doc, Js.And(tp, () => Js.Get(tp, "components")))) { Bad(); return; }
            if (tp is not JsObject || Js.Get(tp, "stages") is not JsObject || Js.Get(tp, "items") is not JsObject) { Bad(); return; }
            if (managers.Count != 1 || actor.Id is null || !managers.Has(actor.Id) || !Exact(managers.Get(actor.Id), Js.Obj(("hidden", false)))) { Bad(); return; }
            JsValue? status = Js.Get(meta, "status");
            if (!Js.Truthy(status) || !Js.IsString(Js.Get(status, "value"), InitialStatus)) { Bad(); return; }
            List<(JsValue Item, JsValue? Want)>? fields = ItemsToCheck(doc!, tp);
            if (fields is null) { Bad(); return; }
            foreach (var (item, want) in fields)
            {
                if (want is JsNull ? Has(item, "access") : !Exact(Js.Get(item, "access"), want)) { Bad(); return; }
            }
            if (Js.Get(doc, "team") is not JsObject team) { Bad(); return; }
            List<string> used = TeamRules.PositionsOfDoc(doc);
            var byPosition = new List<KeyValuePair<string, List<string>>>();
            foreach (string key in team.Keys)
            {
                var parsed = TeamRules.ParseTeamKey(new JsString(key));
                if (parsed is null || !used.Contains(parsed.Value.PositionId) || !Exact(team.Get(key), Js.Obj(("hidden", false)))) { Bad(); return; }
                int at = byPosition.FindIndex(kv => kv.Key == parsed.Value.PositionId);
                if (at == -1) byPosition.Add(new KeyValuePair<string, List<string>>(parsed.Value.PositionId, new List<string> { parsed.Value.UserId }));
                else byPosition[at].Value.Add(parsed.Value.UserId);
            }
            res.Need(file, TierAlternative.Owner(Js.Get(Js.Get(meta, "productId"), "value")));
            foreach (var kv in byPosition) res.Need(file, TierAlternative.Holders(kv.Value, new[] { kv.Key }));
        }
    }
}
