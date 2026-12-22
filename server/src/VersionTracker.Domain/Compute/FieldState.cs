// Field-level computed state (port of compute.isItemBlocked / isItemFilled / isCounted / hasValidNA with the per-type "blocked" and "filled" rules of js/model/fieldTypes.js and listTypes.js): blocked = blocked status, rejected approval, a no-go vote or an open high risk row (a valid not-relevant mark clears it); filled = anything entered or marked. A rule the port cannot evaluate exactly reads as false (fail closed), like ItemCompletion.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Compute
{
    /// <summary>Same behaviour as the compute.js field helpers.</summary>
    public static class FieldState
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

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        private static bool IsNum(JsValue? n) => n is JsNumber x && !double.IsNaN(x.Value) && !double.IsInfinity(x.Value);

        /// <summary>fieldTypes.parts: (type key, data, entries) with `v.data || {}` and `v.entries || {}`.</summary>
        private static (string Type, JsValue Data, JsValue Entries) Parts(JsValue item)
        {
            JsValue v = Js.Or(Js.Get(item, "value"), new JsObject())!;
            return (JsProps.Key(Js.Get(Js.Get(item, "def"), "type")), Js.Or(Js.Get(v, "data"), new JsObject())!, Js.Or(Js.Get(v, "entries"), new JsObject())!);
        }

        /// <summary>`(entries[key] &amp;&amp; entries[key].data) || {}`.</summary>
        private static JsValue EntryData(JsValue entries, JsValue? key)
        {
            JsValue? e = JsProps.Get(entries, key);
            return Js.Or(Js.And(e, () => Js.Get(e, "data")), new JsObject())!;
        }

        /// <summary>compute.isCounted: visible, has a value, and is block/warn.</summary>
        public static bool IsCounted(JsValue item) => ReleaseGate.IsCounted(item);

        /// <summary>compute.isItemComplete.</summary>
        public static bool IsComplete(JsValue item) => ItemCompletion.IsItemComplete(item);

        /// <summary>compute.hasValidNA.</summary>
        public static bool HasValidNA(JsValue item) => ItemCompletion.HasValidNA(item);

        /// <summary>fieldTypes.isBlocked: rejected approval, blocked status, any no_go vote, an open high risk row.</summary>
        public static bool IsTypeBlocked(JsValue item)
        {
            var (type, data, entries) = Parts(item);
            switch (type)
            {
                case "status": return Js.IsString(Js.Get(data, "status"), "blocked");
                case "approval": return TeamRules.IsRejected(item);
                case "gonogo": return TeamRules.SlotKeys(item).Any(k => Js.IsString(Js.Get(EntryData(entries, new JsString(k)), "vote"), "no_go"));
                default:
                    if (!ListRows.IsList(new JsString(type))) return false;
                    try { return ListRows.Blocked(item); }
                    catch (UncertainRuleException) { return false; }
            }
        }

        private static IEnumerable<JsValue> ShownEntryIds(JsValue item) =>
            Js.ArrayOrEmpty(Js.Get(Js.Get(Js.Get(item, "def"), "config"), "entries"), "cfg.entries").Items.Where(e => !Js.Truthy(Js.Get(e, "hidden"))).Select(e => Js.Get(e, "id")!);

        /// <summary>fieldTypes.isFilled: something meaningful was entered (display-only and unknown types: false).</summary>
        public static bool IsTypeFilled(JsValue item)
        {
            var (type, data, entries) = Parts(item);
            if (!KnownTypes.Contains(type))
            {
                if (ObjectPrototypeMembers.Contains(type)) throw new JsTypeError("t.filled is not a function");
                return false;
            }
            switch (type)
            {
                case "task": return Js.StrictEquals(Js.Get(data, "done"), JsBoolean.True);
                case "status": return Js.Truthy(Js.Get(data, "status")) && !Js.IsString(Js.Get(data, "status"), "not_started");
                case "checklist": return ShownEntryIds(item).Any(k => Js.StrictEquals(Js.Get(EntryData(entries, k), "checked"), JsBoolean.True));
                case "approval":
                    if (TeamRules.ApprovalModeOf(item) == "all")
                    {
                        return TeamRules.SlotKeys(item).Any(k => Js.Get(EntryData(entries, new JsString(k)), "decision") is JsString d && (d.Value == "approved" || d.Value == "rejected"));
                    }
                    return Js.IsString(Js.Get(data, "decision"), "approved") || Js.IsString(Js.Get(data, "decision"), "rejected");
                case "gonogo": return TeamRules.SlotKeys(item).Any(k => Js.Get(EntryData(entries, new JsString(k)), "vote") is JsString v && (v.Value == "go" || v.Value == "no_go"));
                case "text":
                case "textarea": return NonBlank(Js.Get(data, "text"));
                case "number": return IsNum(Js.Get(data, "number"));
                case "date": return NonBlank(Js.Get(data, "date"));
                case "datetime": return NonBlank(Js.Get(data, "datetime"));
                case "select": return NonBlank(Js.Get(data, "selected"));
                case "multiselect": return Js.ToNumber(Js.Get(Js.Or(Js.Get(data, "selected"), new JsArray()), "length")) > 0;
                case "person": return NonBlank(Js.Get(data, "userId"));
                case "link": return NonBlank(Js.Get(data, "url"));
                case "testResults": return IsNum(Js.Get(data, "total")) && ((JsNumber)Js.Get(data, "total")!).Value > 0;
                case "heading":
                case "info": return false;
                default:
                    try { return ListRows.Filled(item); }
                    catch (UncertainRuleException) { return false; }
            }
        }

        /// <summary>compute.isItemBlocked: blocked by type, unless a valid not-relevant mark clears it.</summary>
        public static bool IsBlocked(JsValue item) => !HasValidNA(item) && IsTypeBlocked(item);

        /// <summary>compute.isItemFilled: something entered, or a not-relevant / "no content" mark (any, valid or not).</summary>
        public static bool IsFilled(JsValue item)
        {
            JsValue? value = Js.Get(item, "value");
            if (Js.Truthy(value) && (Js.Truthy(Js.Get(value, "na")) || Js.Truthy(Js.Get(value, "noContent")))) return true;
            return IsTypeFilled(item);
        }
    }
}
