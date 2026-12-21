// What writing a field's value needs (port of valueRequirement / foldedValueRequirements in the former js/model/permissionsRequired.js): the perform tier on the STORED performers and team, the slot tier for an entry of a go/no-go or "all" approval, and the combinations refused outright.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Value and entry requirements of a version save.</summary>
    public static class FieldValueRules
    {
        private static readonly string[] DecisionTypes = { "approval", "gonogo" };

        /// <summary>carriesMark: a not-relevant or "no content" mark (refused on a decision counted per position).</summary>
        public static bool CarriesMark(JsValue? content)
        {
            if (!(content is JsObject || content is JsArray)) return false;
            JsValue? na = Js.Get(content, "na");
            JsValue? noContent = Js.Get(content, "noContent");
            return (na is not null && na is not JsNull) || (noContent is not null && noContent is not JsNull && !Js.StrictEquals(noContent, JsBoolean.False));
        }

        /// <summary>
        /// foldedValueRequirements: what the value folded into a whole item add needs. Empty value = nothing; anything filled in = the perform tier, plus the slot tier per entry of a
        /// slotted field. Null = refused (a malformed value, a mark on a slotted field, or an entry of a position the field does not list).
        /// </summary>
        public static List<Requirement>? FoldedValueRequirements(string path, JsValue item, TeamIndex team)
        {
            JsValue? v = Js.Get(item, "value");
            if (v is null) return new List<Requirement>();
            if (!(v is JsObject || v is JsArray)) return null;
            JsValue? rawEntries = Js.Get(v, "entries");
            JsValue entries = Js.Truthy(rawEntries) && (rawEntries is JsObject || rawEntries is JsArray) ? rawEntries! : new JsObject();
            if (ElementModel.IsEmptyValueContent(v) && Js.OwnKeys(entries).Count == 0) return new List<Requirement>();
            bool slotted = TeamRules.IsSlotted(item);
            if (slotted && CarriesMark(v)) return null;
            PerformersSpec spec = TeamRules.PerformersSpecOf(item);
            var out_ = new List<Requirement> { new Requirement(path, new Alternative[] { TierAlternative.Perform(spec, team) }) };
            if (slotted)
            {
                IReadOnlyList<string> keys = Js.OwnKeys(entries);
                List<string> slots = TeamRules.SlotKeys(item);
                if (keys.Any(k => !slots.Contains(k))) return null;
                foreach (string k in keys) out_.Add(new Requirement(path, new Alternative[] { TierAlternative.Slot(spec, team, k) }));
            }
            return out_;
        }

        private static bool IsDecision(JsValue? d) => Js.Truthy(d) && JsProps.Includes(DecisionTypes, Js.Get(d, "type"));

        /// <summary>
        /// valueRequirement (`item:&lt;id&gt;.value` and its entries): the perform tier on the field's STORED performers and the STORED team; an entry of a slotted field needs the slot tier of
        /// its own position (a position the field does not list: role-not-configured). Refused: retyping a decision field and filling it in one save, or changing the approval kind and
        /// writing the value in one save, and a mark on a slotted field.
        /// </summary>
        public static void ValueRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsValue fresh, JsValue dirty, TeamIndex team)
        {
            string itemId = p.ItemId!;
            FoundItem? f = DocumentPaths.FindItem(fresh, itemId);
            JsValue? pendingDef = Js.Get(dirty, "item:" + itemId + ".def");
            JsValue? pendingContent = Js.Truthy(pendingDef) ? Js.Get(pendingDef, "newContent") : null;
            if (f is not null && Js.Truthy(pendingDef) && Js.Truthy(pendingContent))
            {
                JsValue? storedDef = Js.Get(f.Item, "def");
                if (!Js.StrictEquals(Js.Get(pendingContent, "type"), Js.Get(storedDef, "type")) && (IsDecision(storedDef) || IsDecision(pendingContent)))
                {
                    res.Refuse(path, "forbidden-content");
                    return;
                }
                if (RequiredAccess.ModeOfDef(pendingContent) != RequiredAccess.ModeOfDef(ElementModel.ContentOf(storedDef)))
                {
                    res.Refuse(path, "forbidden-content");
                    return;
                }
            }
            JsValue? node = RequiredAccess.ItemNode(fresh, dirty, itemId);
            if (!Js.Truthy(node)) { res.Refuse(path, "unknown-path"); return; }
            PerformersSpec spec = TeamRules.PerformersSpecOf(node);
            bool slotted = TeamRules.IsSlotted(node);
            if (p.Kind == "itemValue" && slotted && CarriesMark(Js.And(entry, () => Js.Get(entry, "newContent")))) { res.Refuse(path, "forbidden-content"); return; }
            if (p.Kind == "entry" && slotted)
            {
                if (!TeamRules.SlotKeys(node).Contains(p.Key!)) { res.Refuse(path, "role-not-configured"); return; }
                res.Need(path, TierAlternative.Slot(spec, team, p.Key!));
                return;
            }
            res.Need(path, TierAlternative.Perform(spec, team));
        }
    }
}
