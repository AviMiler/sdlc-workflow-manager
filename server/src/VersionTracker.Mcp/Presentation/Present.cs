// Output shapes for the agent (display only, docs/MCP_PLAN.md §4.7): national IDs masked to the last 3 digits, users without personal data beyond that, and a template as stages and fields in screen order with the rev of every element the write tools take.
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Users;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Presentation helpers.</summary>
    public static class Present
    {
        /// <summary>"******123": every character but the last 3 replaced by '*'; short or missing values fully masked (or null).</summary>
        public static JsValue Mask(JsValue? nationalId)
        {
            if (nationalId is not JsString s || s.Value.Length == 0) return JsNull.Instance;
            string v = s.Value;
            return v.Length <= 3 ? new string('*', v.Length) : new string('*', v.Length - 3) + v.Substring(v.Length - 3);
        }

        /// <summary>A user record ({id, ...element}) for listing: id, name, positions, status, hidden, masked national id.</summary>
        public static JsObject User(JsObject record) => Js.Obj(
            ("id", record.Get("id")), ("name", record.Get("name") ?? new JsString("")),
            ("positions", new JsArray(UserRules.PositionsOf(record))), ("status", UserRules.StatusOf(record)),
            ("hidden", Js.Truthy(record.Get("hidden"))), ("nationalId", Mask(record.Get("nationalId"))));

        private static JsValue Rev(JsValue? el) => Js.Get(el, "rev") ?? JsNull.Instance;

        /// <summary>The template as the builder shows it: details, rules, risk rule (value, valid, effective), components, stages and fields by order with performers and revs.</summary>
        public static JsObject Template(JsObject doc)
        {
            JsValue? def = doc.Get("def");
            JsValue? risk = doc.Get("riskRule");
            JsObject? riskContent = risk is JsObject ? ElementModel.ContentOf(risk) : null;
            var components = new JsArray();
            if (doc.Get("components") is JsObject map)
            {
                foreach (string cid in map.Keys)
                {
                    JsValue? el = map.Get(cid);
                    components.Add(Js.Obj(("id", cid), ("order", Js.Get(el, "order")), ("hidden", Js.Truthy(Js.Get(el, "hidden"))), ("rev", Rev(el))));
                }
            }
            var stages = new JsArray(StructureOps.StagesOf(doc).Select(s => (JsValue)Stage(s)));
            return Js.Obj(
                ("id", doc.Get("id")), ("templateRev", doc.Get("rev")), ("schemaVersion", doc.Get("schemaVersion")),
                ("def", Js.Obj(("rev", Rev(def)), ("name", Js.Get(def, "name")), ("description", Js.Get(def, "description") ?? new JsString("")), ("hidden", Js.Truthy(Js.Get(def, "hidden"))))),
                ("rules", doc.Get("rules") is JsObject rules ? Js.Obj(("rev", Rev(rules)), ("value", ElementModel.ContentOf(rules))) : JsNull.Instance),
                ("riskRule", Js.Obj(("rev", risk is JsObject ? Rev(risk) : JsNull.Instance), ("value", riskContent ?? (JsValue)JsNull.Instance), ("valid", riskContent is not null && RiskRules.IsRiskRule(riskContent)), ("effective", RiskRules.OrDefault(riskContent)))),
                ("components", components),
                ("visibleComponents", Js.StringArray(VersionComponents.VisibleContent(doc).Keys)),
                ("stages", stages));
        }

        private static JsObject Stage(JsValue s)
        {
            JsValue? def = Js.Get(s, "def");
            return Js.Obj(
                ("id", Js.Get(s, "id")), ("rev", Rev(def)), ("title", Js.Get(def, "title")), ("description", Js.Get(def, "description") ?? new JsString("")),
                ("order", Js.Get(def, "order")), ("hidden", Js.Truthy(Js.Get(def, "hidden"))), ("dependsOn", Js.Get(def, "dependsOn") ?? new JsArray()),
                ("fields", new JsArray(StructureOps.ItemsOf(s).Select(i => (JsValue)Field(i)))));
        }

        internal static JsObject Field(JsValue i)
        {
            JsValue? def = Js.Get(i, "def");
            JsValue? access = Js.Get(i, "access");
            JsValue? type = Js.Get(def, "type");
            bool display = FieldTypeCatalog.IsDisplayOnly(type);
            JsObject o = Js.Obj(
                ("id", Js.Get(i, "id")), ("defRev", Rev(def)), ("type", type), ("label", Js.Get(def, "label") ?? new JsString("")),
                ("help", Js.Get(def, "help") ?? new JsString("")), ("requirement", Js.Get(def, "requirement")), ("allowNA", Js.Truthy(Js.Get(def, "allowNA"))),
                ("order", Js.Get(def, "order")), ("hidden", Js.Truthy(Js.Get(def, "hidden"))), ("config", Js.Get(def, "config") ?? new JsObject()),
                ("dependsOn", Js.Get(def, "dependsOn") ?? new JsArray()));
            if (Js.IsString(type, "approval")) o.Set("approvalMode", TeamRules.ApprovalModeOf(i));
            if (!display)
            {
                o.Set("performers", access is JsObject ? Js.Get(access, "performers") ?? JsNull.Instance : JsNull.Instance);
                o.Set("accessRev", access is JsObject ? Rev(access) : JsNull.Instance);
                o.Set("performersDamaged", TeamRules.PerformersSpecOf(i).Damaged);
            }
            return o;
        }
    }
}
