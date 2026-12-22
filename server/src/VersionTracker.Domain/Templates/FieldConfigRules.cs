// Field definition rules (port of fieldConfig.clean/validate, listTypes.cleanConfig/validateConfig, structure.validateItemDef, fieldTypes.validateDef and rules.validateRules/DEFAULT_RULES): config normalization before a save and the Hebrew problems that block saving a field.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Templates
{
    /// <summary>Same behaviour as the JS functions named above. One deliberate, stricter deviation: a text pattern outside the JS-compatible subset (<see cref="JsPattern.InSubset"/>) is a problem.</summary>
    public static class FieldConfigRules
    {
        /// <summary>fieldConfig.validate's problem for a text pattern that is not a valid regular expression.</summary>
        public const string InvalidPattern = "תבנית התקינות אינה ביטוי רגולרי חוקי";

        /// <summary>Server-only deviation (docs/MCP_PLAN.md §7): a pattern JS accepts but the server cannot evaluate exactly like JS.</summary>
        public const string UnsupportedPattern = "תבנית התקינות משתמשת בתחביר שהשרת אינו תומך בו";

        /// <summary>rules.js GATES.</summary>
        public static readonly string[] Gates = { "enforce", "warn", "off" };

        /// <summary>rules.js DEP_MODES.</summary>
        public static readonly string[] DependencyModes = { "block", "warn" };

        /// <summary>rules.DEFAULT_RULES (a fresh copy).</summary>
        public static JsObject DefaultRules() => Js.Obj(("releaseGate", "warn"), ("requireNoteOnOverride", true));

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value) != "";

        private static bool Blank(JsValue? s) => !NonBlank(s);

        /// <summary>labelled(list): {id, label trimmed, hidden:true?} for entries with a non-blank label.</summary>
        private static JsArray Labelled(JsValue? list)
        {
            var output = new JsArray();
            foreach (JsValue x in Js.ArrayOrEmpty(list, "list").Items)
            {
                var o = Js.Obj(("id", Js.Get(x, "id")), ("label", Js.Trim(Js.ToJsString(Js.Or(Js.Get(x, "label"), "")))));
                if (Js.Truthy(Js.Get(x, "hidden"))) o.Set("hidden", true);
                if (Js.AsString(o.Get("label")) != "") output.Add(o);
            }
            return output;
        }

        private static int VisibleCount(JsValue? list) => Labelled(list).Items.Count(x => !Js.Truthy(Js.Get(x, "hidden")));

        /// <summary>fieldConfig.clean: a normalized copy (blank entries dropped, labels trimmed, hidden marks kept, doneOptions limited to existing options; list types via cleanConfig).</summary>
        public static JsObject Clean(string? type, JsValue? config)
        {
            JsObject output = Js.DeepClone(config) as JsObject ?? new JsObject();
            if (type == "approval" || type == "gonogo") { output.Remove("role"); output.Remove("roles"); }
            if (type == "checklist") output.Set("entries", Labelled(output.Get("entries")));
            if (type == "select" || type == "multiselect")
            {
                JsArray options = Labelled(output.Get("options"));
                output.Set("options", options);
                JsValue? done = output.Get("doneOptions");
                if (Js.Truthy(done))
                {
                    JsArray kept = new JsArray(Js.ArrayOrEmpty(done, "doneOptions").Items.Where(id => options.Items.Any(o => Js.StrictEquals(Js.Get(o, "id"), id))));
                    output.Set("doneOptions", kept);
                }
            }
            if (type is not null && FieldTypeCatalog.ListTypes.Contains(type)) return CleanListConfig(type, output);
            return output;
        }

        /// <summary>listTypes.cleanConfig.</summary>
        public static JsObject CleanListConfig(string type, JsObject config)
        {
            var output = (JsObject)Js.DeepClone(config)!;
            output.Set("allowNoContent", Js.Truthy(output.Get("allowNoContent")));
            if (type == "list_table")
            {
                var columns = new JsArray();
                foreach (JsValue c in Js.ArrayOrEmpty(output.Get("columns"), "columns").Items)
                {
                    var o = Js.Obj(("id", Js.Get(c, "id")), ("label", Js.Trim(Js.ToJsString(Js.Or(Js.Get(c, "label"), "")))), ("kind", Js.Get(c, "kind")));
                    if (Js.Truthy(Js.Get(c, "hidden"))) o.Set("hidden", true);
                    if (Js.IsString(Js.Get(c, "kind"), "select")) o.Set("options", Labelled(Js.Get(c, "options")));
                    columns.Add(o);
                }
                output.Set("columns", columns);
            }
            return output;
        }

        private static bool IsInteger(JsValue? v) => v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) && System.Math.Floor(n.Value) == n.Value;

        /// <summary>listTypes.validateConfig.</summary>
        public static List<string> ValidateListConfig(string type, JsValue? config)
        {
            var errors = new List<string>();
            JsValue cfg = Js.Truthy(config) ? config! : new JsObject();
            JsValue? minRows = Js.Get(cfg, "minRows");
            if (!IsInteger(minRows) || ((JsNumber)minRows!).Value < 1) errors.Add("מספר השורות המינימלי חייב להיות מספר שלם, 1 לפחות");
            if (type == "list_table")
            {
                List<JsValue> visible = Js.ArrayOrEmpty(Js.Get(cfg, "columns"), "columns").Items.Where(c => !Js.Truthy(Js.Get(c, "hidden"))).ToList();
                if (visible.Count == 0) errors.Add("בטבלה חייבת להיות לפחות עמודה אחת");
                if (visible.Any(c => !NonBlank(Js.Get(c, "label")))) errors.Add("לכל עמודה חייב להיות שם");
                if (visible.Any(c => !(Js.Get(c, "kind") is JsString k && FieldTypeCatalog.TableKinds.Contains(k.Value)))) errors.Add("סוג עמודה לא מוכר");
                if (visible.Any(c => Js.IsString(Js.Get(c, "kind"), "select")
                    && !Js.ArrayOrEmpty(Js.Get(c, "options"), "options").Items.Any(o => !Js.Truthy(Js.Get(o, "hidden")) && NonBlank(Js.Get(o, "label")))))
                    errors.Add("בעמודת בחירה יש להגדיר לפחות אפשרות אחת");
            }
            return errors;
        }

        /// <summary>fieldConfig.validate: Hebrew problems that block saving the config (empty = valid).</summary>
        public static List<string> Validate(string? type, JsValue? config)
        {
            JsValue c = Js.Truthy(config) ? config! : new JsObject();
            switch (type)
            {
                case "checklist": return VisibleCount(Js.Get(c, "entries")) > 0 ? new List<string>() : new List<string> { "צ׳קליסט חייב לכלול לפחות פריט אחד" };
                case "select": return VisibleCount(Js.Get(c, "options")) > 0 ? new List<string>() : new List<string> { "יש להגדיר לפחות אפשרות אחת" };
                case "multiselect":
                    int count = VisibleCount(Js.Get(c, "options"));
                    if (count == 0) return new List<string> { "יש להגדיר לפחות אפשרות אחת" };
                    return Js.Get(c, "min") is JsNumber atLeast && atLeast.Value > count ? new List<string> { "מינימום הבחירות גדול ממספר האפשרויות" } : new List<string>();
                case "approval":
                    JsValue? mode = Js.Get(c, "approvalMode");
                    return mode is null || Js.IsString(mode, "any") || Js.IsString(mode, "all") ? new List<string>() : new List<string> { "סוג האישור אינו תקין" };
                case "heading": return Blank(Js.Get(c, "text")) ? new List<string> { "יש להזין טקסט לכותרת" } : new List<string>();
                case "info": return Blank(Js.Get(c, "text")) ? new List<string> { "יש להזין טקסט להנחיה" } : new List<string>();
                case "text":
                    JsValue? pattern = Js.Get(c, "pattern");
                    if (!Js.Truthy(pattern)) return new List<string>();
                    if (pattern is not JsString p || !JsPattern.InSubset(p.Value)) return new List<string> { UnsupportedPattern };
                    return JsPattern.Compiles(p.Value) ? new List<string>() : new List<string> { InvalidPattern };
                case "number":
                    return Js.Get(c, "min") is JsNumber min && Js.Get(c, "max") is JsNumber max && min.Value > max.Value ? new List<string> { "המינימום גדול מהמקסימום" } : new List<string>();
                default:
                    return type is not null && FieldTypeCatalog.ListTypes.Contains(type) ? ValidateListConfig(type, c) : new List<string>();
            }
        }

        /// <summary>structure.validateItemDef: a label for value fields, then the cleaned config's problems.</summary>
        public static List<string> ValidateItemDef(JsValue? def)
        {
            var errors = new List<string>();
            JsValue? type = Js.Get(def, "type");
            if (!FieldTypeCatalog.IsDisplayOnly(type) && Js.Trim(Js.ToJsString(Js.Or(Js.Get(def, "label"), ""))) == "") errors.Add("יש להזין שם לשדה");
            string? t = Js.AsString(type);
            errors.AddRange(Validate(t, Clean(t, Js.Or(Js.Get(def, "config"), () => new JsObject()))));
            return errors;
        }

        /// <summary>fieldTypes.validateDef: a known type and, when present, a known requirement.</summary>
        public static List<string> ValidateDef(JsValue? def)
        {
            var errors = new List<string>();
            JsValue? type = Js.Get(def, "type");
            if (!FieldTypeCatalog.IsKnown(type)) errors.Add("unknown type: " + Js.ToJsString(type));
            JsValue? req = Js.Get(def, "requirement");
            if (req is not null && !(req is JsString r && FieldTypeCatalog.Requirements.Contains(r.Value))) errors.Add("bad requirement: " + Js.ToJsString(req));
            return errors;
        }

        /// <summary>rules.validateRules.</summary>
        public static List<string> ValidateRules(JsValue? rules)
        {
            var errors = new List<string>();
            if (!(Js.Get(rules, "releaseGate") is JsString g && Gates.Contains(g.Value))) errors.Add("releaseGate must be one of " + string.Join("/", Gates));
            if (Js.Get(rules, "requireNoteOnOverride") is not JsBoolean) errors.Add("requireNoteOnOverride must be boolean");
            return errors;
        }
    }
}
