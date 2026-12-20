// When a field counts as complete for the release gate (port of compute.isItemComplete with the per-type "complete" rules of js/model/fieldTypes.js): NA with a reason, a valid "no content" mark, or complete by type. A rule the port cannot evaluate exactly makes the field not complete (fail closed).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Rules
{
    /// <summary>Field completeness, same behaviour as compute.isItemComplete.</summary>
    public static class ItemCompletion
    {
        private static readonly HashSet<string> KnownTypes = new HashSet<string>
        {
            "task", "status", "checklist", "approval", "gonogo", "text", "textarea", "number", "date", "datetime", "select", "multiselect", "person", "link", "testResults",
            "list_table", "list_checklist", "list_links", "list_text", "list_tasks", "list_runbook", "list_kv", "list_risks", "heading", "info"
        };

        private static readonly string[] ObjectPrototypeMembers =
        {
            "constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty", "__lookupGetter__", "__lookupSetter__", "isPrototypeOf", "propertyIsEnumerable",
            "toString", "valueOf", "__proto__", "toLocaleString"
        };

        /// <summary>fieldTypes.isDisplayOnly: heading or info (with JS key coercion).</summary>
        public static bool IsDisplayOnly(JsValue? type)
        {
            string key = JsProps.Key(type);
            return key == "heading" || key == "info";
        }

        /// <summary>compute.isItemComplete. JS TypeErrors propagate; an uncertain rule gives false.</summary>
        public static bool IsItemComplete(JsValue? item)
        {
            if (IsDisplayOnly(Js.Get(Js.Get(item, "def"), "type"))) return false;
            try
            {
                return HasValidNA(item!) || HasValidNoContent(item!) || IsCompleteByType(item!);
            }
            catch (UncertainRuleException)
            {
                return false;
            }
        }

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        private static bool IsNum(JsValue? n) => n is JsNumber x && !double.IsNaN(x.Value) && !double.IsInfinity(x.Value);

        /// <summary>compute.hasValidNA: a not-relevant mark with a non-blank reason that the def allows; never for a field counted per position.</summary>
        public static bool HasValidNA(JsValue item)
        {
            if (TeamRules.IsSlotted(item)) return false;
            JsValue? value = Js.Get(item, "value");
            JsValue? na = Js.Truthy(value) ? Js.Get(value, "na") : value;
            if (!Js.Truthy(na) || Js.Get(na, "reason") is not JsString reason || Js.Trim(reason.Value).Length == 0) return false;
            return Js.Truthy(Js.Get(Js.Get(item, "def"), "allowNA"));
        }

        /// <summary>compute.hasValidNoContent: a list field with a valid "no content" mark.</summary>
        public static bool HasValidNoContent(JsValue item) => ListRows.IsList(Js.Get(Js.Get(item, "def"), "type")) && ListRows.NoContentValid(item);

        private static JsValue EntryData(JsValue entries, JsValue? key)
        {
            JsValue? e = JsProps.Get(entries, key);
            return Js.Or(Js.And(e, () => Js.Get(e, "data")), new JsObject())!;
        }

        private static bool IsCompleteByType(JsValue item)
        {
            JsValue? def = Js.Get(item, "def");
            string type = JsProps.Key(Js.Get(def, "type"));
            if (!KnownTypes.Contains(type))
            {
                if (ObjectPrototypeMembers.Contains(type)) throw new JsTypeError("t.complete is not a function");
                return false;
            }
            JsValue v = Js.Or(Js.Get(item, "value"), new JsObject())!;
            JsValue cfg = Js.Or(Js.And(def, () => Js.Get(def, "config")), new JsObject())!;
            JsValue data = Js.Or(Js.Get(v, "data"), new JsObject())!;
            JsValue entries = Js.Or(Js.Get(v, "entries"), new JsObject())!;
            switch (type)
            {
                case "task": return Js.StrictEquals(Js.Get(data, "done"), JsBoolean.True);
                case "status": return Js.IsString(Js.Get(data, "status"), "done");
                case "checklist":
                {
                    List<JsValue> shown = Js.ArrayOrEmpty(Js.Get(cfg, "entries"), "cfg.entries").Items.Where(e => !Js.Truthy(Js.Get(e, "hidden"))).ToList();
                    return shown.Count > 0 && shown.All(e => Js.StrictEquals(Js.Get(EntryData(entries, Js.Get(e, "id")), "checked"), JsBoolean.True));
                }
                case "approval": return TeamRules.IsApproved(item);
                case "gonogo":
                {
                    List<string> keys = TeamRules.SlotKeys(item);
                    return keys.Count > 0 && keys.All(k => Js.IsString(Js.Get(EntryData(entries, new JsString(k)), "vote"), "go"));
                }
                case "text": return NonBlank(Js.Get(data, "text")) && JsPattern.Matches(Js.Get(cfg, "pattern"), ((JsString)Js.Get(data, "text")!).Value);
                case "textarea": return NonBlank(Js.Get(data, "text"));
                case "number": return NumberComplete(Js.Get(data, "number"), cfg);
                case "date": return NonBlank(Js.Get(data, "date"));
                case "datetime": return NonBlank(Js.Get(data, "datetime"));
                case "select": return SelectComplete(Js.Get(data, "selected"), Js.Get(cfg, "doneOptions"));
                case "multiselect":
                {
                    JsValue? selected = Js.Or(Js.Get(data, "selected"), new JsArray());
                    double length = Js.ToNumber(Js.Get(selected, "length"));
                    double min = IsNum(Js.Get(cfg, "min")) ? ((JsNumber)Js.Get(cfg, "min")!).Value : 1;
                    return length >= min && length > 0;
                }
                case "person": return NonBlank(Js.Get(data, "userId"));
                case "link": return NonBlank(Js.Get(data, "url"));
                case "testResults":
                {
                    JsValue? total = Js.Get(data, "total");
                    if (!IsNum(total) || !(((JsNumber)total!).Value > 0)) return false;
                    double failed = Js.ToNumber(Js.Or(Js.Get(data, "failed"), new JsNumber(0)));
                    double max = IsNum(Js.Get(cfg, "maxFailed")) ? ((JsNumber)Js.Get(cfg, "maxFailed")!).Value : 0;
                    return failed <= max;
                }
                case "heading":
                case "info": return false;
                default: return ListRows.Complete(item);
            }
        }

        private static bool NumberComplete(JsValue? n, JsValue cfg)
        {
            if (!IsNum(n)) return false;
            double x = ((JsNumber)n!).Value;
            if (IsNum(Js.Get(cfg, "min")) && x < ((JsNumber)Js.Get(cfg, "min")!).Value) return false;
            if (IsNum(Js.Get(cfg, "max")) && x > ((JsNumber)Js.Get(cfg, "max")!).Value) return false;
            if (IsNum(Js.Get(cfg, "mustEqual")) && x != ((JsNumber)Js.Get(cfg, "mustEqual")!).Value) return false;
            return true;
        }

        private static bool SelectComplete(JsValue? selected, JsValue? doneOptions)
        {
            if (!NonBlank(selected)) return false;
            JsValue options = Js.Or(doneOptions, new JsArray())!;
            if (!Js.Truthy(Js.Get(options, "length"))) return true;
            string s = ((JsString)selected!).Value;
            return doneOptions switch
            {
                JsArray a => JsProps.Includes(a.Items, selected),
                JsString text => text.Value.Contains(s),
                _ => throw new JsTypeError("p.cfg.doneOptions.indexOf is not a function")
            };
        }
    }
}
