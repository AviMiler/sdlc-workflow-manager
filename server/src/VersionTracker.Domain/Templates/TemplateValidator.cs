// Whole-template (and, through ValidateIds / ValidateStages with exempt positions, version-structure) validation before an agent save (docs/MCP_PLAN.md §7): shape and ids, name, rules, risk rule, stages, field definitions and configs, mandatory performers on existing visible positions, dependencies (no hidden target, no cycle) and the component list. Each problem names the element it belongs to so the caller can block only on the elements it changed.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Templates
{
    /// <summary>One problem: the element path it belongs to ("def", "rules", "riskRule", "stage:&lt;id&gt;.def", "item:&lt;id&gt;.def", "item:&lt;id&gt;.access", "component:&lt;id&gt;", or "" for the file), a code and an English or Hebrew message.</summary>
    public sealed record TemplateProblem(string Element, string Code, string Message)
    {
        /// <summary>{at, code, message}.</summary>
        public JsObject ToJs() => Js.Obj(("at", Element), ("code", Code), ("message", Message));
    }

    /// <summary>What the validator knows about a library component: whether it is hidden, whether its file could be read.</summary>
    public sealed record ComponentInfo(bool Hidden, bool Readable);

    /// <summary>The rules of docs/MCP_PLAN.md §7. Stricter than the builder in two places, both on purpose: performers must name existing visible positions, and a risk rule may only name stages of the template.</summary>
    public static class TemplateValidator
    {
        /// <summary>The code of a dependency that closes a cycle only through stages and fields together. The writers never block an edit for one the file already had.</summary>
        public const string MixedCycle = "dependency-mixed-cycle";

        /// <summary>The visible positions of a settings document (v2 positions.list, else roles.list): id -> hidden.</summary>
        public static Dictionary<string, bool> PositionsOf(JsValue? settings)
        {
            var output = new Dictionary<string, bool>(System.StringComparer.Ordinal);
            JsValue? holder = Js.Truthy(settings) ? Js.Or(Js.Get(settings, "positions"), () => Js.Get(settings, "roles")) : null;
            JsValue? list = Js.Truthy(holder) ? Js.Get(holder, "list") : null;
            if (list is JsArray a)
            {
                foreach (JsValue p in a.Items)
                {
                    if (Js.Get(p, "id") is JsString id) output[id.Value] = Js.Truthy(Js.Get(p, "hidden"));
                }
            }
            return output;
        }

        /// <summary>Validates the whole template. positions = PositionsOf(settings); library = component id -> info.</summary>
        public static List<TemplateProblem> Validate(JsObject doc, IReadOnlyDictionary<string, bool> positions, IReadOnlyDictionary<string, ComponentInfo> library)
        {
            var problems = new List<TemplateProblem>();
            void Add(string element, string code, string message) => problems.Add(new TemplateProblem(element, code, message));

            if (!Js.StrictEquals(doc.Get("schemaVersion"), new JsNumber(TemplateFactory.SchemaVersion))) Add("", "schema-version", "schemaVersion must be 3");
            if (!IdFactory.IsId(Js.AsString(doc.Get("id")), "tpl")) Add("", "template-id", "template id must look like tpl_xxxxxxxx");
            if (Js.Trim(Js.ToJsString(Js.Or(Js.Get(doc.Get("def"), "name"), ""))) == "") Add("def", "template-name", "יש להזין שם לתבנית");
            if (!Js.IsPlain(doc.Get("rules"))) Add("rules", "rules", "rules element is missing");
            else foreach (string e in FieldConfigRules.ValidateRules(ElementModel.ContentOf(doc.Get("rules")))) Add("rules", "rules", e);

            HashSet<string> stageIds = ValidateIds(doc, Add);

            JsValue? risk = doc.Get("riskRule");
            if (risk is not null)
            {
                JsObject content = ElementModel.ContentOf(risk);
                if (!RiskRules.IsRiskRule(content)) Add("riskRule", "risk-rule", "riskRule must be exactly {blocked:boolean, soonRules:[{stage:'last'|stage id, days:0-60}]} with at most 10 rules and one rule per stage");
                else foreach (JsValue r in ((JsArray)content.Get("soonRules")!).Items)
                {
                    string st = Js.ToJsString(Js.Get(r, "stage"));
                    if (st != "last" && !stageIds.Contains(st)) Add("riskRule", "risk-rule-stage", "riskRule names a stage that is not in the template: " + st);
                }
            }

            ValidateStages(doc, positions, null, Add);

            JsObject visibleComponents = Components.VersionComponents.VisibleContent(doc);
            foreach (string cid in visibleComponents.Keys)
            {
                string el = "component:" + cid;
                if (!library.TryGetValue(cid, out ComponentInfo? info) || !info.Readable) { Add(el, "component-missing", "component is not in the library or cannot be read: " + cid); continue; }
                if (info.Hidden) Add(el, "component-hidden", "component is hidden in the library: " + cid);
            }
            return problems;
        }


        /// <summary>The ids of every stage and field: right shape and unique. Returns the stage ids.</summary>
        internal static HashSet<string> ValidateIds(JsObject doc, System.Action<string, string, string> add)
        {
            var stageIds = new HashSet<string>(System.StringComparer.Ordinal);
            var itemIds = new HashSet<string>(System.StringComparer.Ordinal);
            foreach (JsValue s in doc.Get("stages") is JsArray stages ? stages.Items : Enumerable.Empty<JsValue>())
            {
                string sid = Js.ToJsString(Js.Get(s, "id"));
                string sel = "stage:" + sid + ".def";
                if (!IdFactory.IsId(sid, "stg")) add(sel, "stage-id", "stage id must look like stg_xxxxxxxx: " + sid);
                if (!stageIds.Add(sid)) add(sel, "duplicate-id", "duplicate stage id: " + sid);
                JsValue? def = Js.Get(s, "def");
                if (Js.Trim(Js.ToJsString(Js.Or(Js.Get(def, "title"), ""))) == "") add(sel, "stage-title", "יש להזין שם לשלב");
                if (Js.Get(def, "order") is not JsNumber) add(sel, "order", "order must be a number");
                foreach (JsValue i in Js.Get(s, "items") is JsArray items ? items.Items : Enumerable.Empty<JsValue>())
                {
                    string iid = Js.ToJsString(Js.Get(i, "id"));
                    if (!IdFactory.IsId(iid, "itm")) add("item:" + iid + ".def", "field-id", "field id must look like itm_xxxxxxxx: " + iid);
                    if (!itemIds.Add(iid)) add("item:" + iid + ".def", "duplicate-id", "duplicate field id: " + iid);
                }
            }
            return stageIds;
        }

        /// <summary>Stage dependencies and every field of every stage. exempt(itemId) = positions already on the saved field (exempt from the existence check), or null.</summary>
        internal static void ValidateStages(JsObject doc, IReadOnlyDictionary<string, bool> positions, System.Func<string, ISet<string>?>? exempt, System.Action<string, string, string> add)
        {
            foreach (JsValue s in doc.Get("stages") is JsArray stages ? stages.Items : Enumerable.Empty<JsValue>())
            {
                string sid = Js.ToJsString(Js.Get(s, "id"));
                string sel = "stage:" + sid + ".def";
                JsValue? def = Js.Get(s, "def");
                if (Js.Get(def, "dependsOn") is not JsArray sdeps) add(sel, "dependency", "dependsOn must be an array");
                else
                {
                    HashSet<string> allowed = new HashSet<string>(StructureOps.StageCandidates(doc, sid).Select(c => c.Id), System.StringComparer.Ordinal);
                    foreach (JsValue d in sdeps.Items)
                    {
                        string target = Js.ToJsString(Js.Get(d, "stageId"));
                        if (!(Js.Get(d, "mode") is JsString m && FieldConfigRules.DependencyModes.Contains(m.Value))) add(sel, "dependency-mode", "dependency mode must be block or warn");
                        if (!allowed.Contains(target)) add(sel, StructureOps.StageCandidates(doc, sid, false).Any(c => c.Id == target) ? MixedCycle : "dependency", "stage dependency must name another visible stage without a cycle: " + target);
                    }
                }
                foreach (JsValue i in Js.Get(s, "items") is JsArray items ? items.Items : Enumerable.Empty<JsValue>()) ValidateItem(doc, i, positions, exempt?.Invoke(Js.ToJsString(Js.Get(i, "id"))), add);
            }
        }

        private static void ValidateItem(JsObject doc, JsValue item, IReadOnlyDictionary<string, bool> positions, ISet<string>? exempt, System.Action<string, string, string> add)
        {
            string iid = Js.ToJsString(Js.Get(item, "id"));
            string del = "item:" + iid + ".def";
            string ael = "item:" + iid + ".access";
            JsValue? def = Js.Get(item, "def");
            foreach (string e in FieldConfigRules.ValidateDef(def)) add(del, "field-type", e);
            JsValue? type = Js.Get(def, "type");
            if (!FieldTypeCatalog.IsKnown(type)) return;
            bool display = FieldTypeCatalog.IsDisplayOnly(type);
            foreach (string e in FieldConfigRules.ValidateItemDef(def)) add(del, "field", e);
            string? typeName = Js.AsString(type);
            foreach (string e in ConfigControlRules.Validate(typeName, FieldConfigRules.Clean(typeName, Js.Or(Js.Get(def, "config"), () => new JsObject())), positions)) add(del, "field-config", e);
            if (Js.Get(def, "order") is not JsNumber) add(del, "order", "order must be a number");
            if (display)
            {
                if (!Js.IsString(Js.Get(def, "requirement"), "optional")) add(del, "requirement", "a display-only field has requirement 'optional'");
                if (Js.Truthy(Js.Get(item, "access"))) add(ael, "performers", "a display-only field has no performers");
            }
            else
            {
                JsValue? access = Js.Get(item, "access");
                if (!Js.IsPlain(access)) add(ael, "performers-missing", "every value field needs performers: \"all\" or a list of position ids");
                else
                {
                    JsObject content = ElementModel.ContentOf(access);
                    List<string> errs = TeamRules.ValidatePerformers(content, type, new JsString(TeamRules.ApprovalModeOf(item)));
                    foreach (string e in errs) add(ael, "performers", e);
                    if (errs.Count == 0 && content.Get("performers") is JsArray list)
                    {
                        foreach (JsValue p in list.Items)
                        {
                            string pid = Js.ToJsString(p);
                            if (exempt is not null && exempt.Contains(pid)) continue;
                            if (!positions.TryGetValue(pid, out bool hidden)) add(ael, "unknown-position", "position does not exist in the settings: " + pid);
                            else if (hidden) add(ael, "hidden-position", "position is hidden in the settings: " + pid);
                        }
                    }
                }
            }
            if (Js.Get(def, "dependsOn") is not JsArray deps) { add(del, "dependency", "dependsOn must be an array"); return; }
            HashSet<string> allowed = new HashSet<string>(StructureOps.ItemCandidates(doc, iid).Select(c => c.Id), System.StringComparer.Ordinal);
            foreach (JsValue d in deps.Items)
            {
                string target = Js.ToJsString(Js.Get(d, "itemId"));
                if (!(Js.Get(d, "mode") is JsString m && FieldConfigRules.DependencyModes.Contains(m.Value))) add(del, "dependency-mode", "dependency mode must be block or warn");
                if (!allowed.Contains(target)) add(del, StructureOps.ItemCandidates(doc, iid, null, false).Any(c => c.Id == target) ? MixedCycle : "dependency", "field dependency must name another visible value field without a cycle: " + target);
            }
        }
    }
}
