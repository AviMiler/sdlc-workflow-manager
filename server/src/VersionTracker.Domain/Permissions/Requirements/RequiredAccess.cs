// Layer B requirement helpers (port of js/model/permissionsRequiredAccess.js): the performers, team, manager and whole-add checks of a version or template save. createVersion (the new-version rule) needs the archive/template facts and the component list and is left to phase B2.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Same behaviour as the functions of js/model/permissionsRequiredAccess.js.</summary>
    public static class RequiredAccess
    {
        private static readonly string[] DecisionTypes = { "approval", "gonogo" };

        /// <summary>onlyKeys: a plain object whose keys are all in the list.</summary>
        public static bool OnlyKeys(JsValue? c, params string[] keys) => c is JsObject o && o.Keys.All(k => keys.Contains(k));

        /// <summary>legacyKeyViolation: a decision def that introduces or changes the old config.role / config.roles keys.</summary>
        public static bool LegacyKeyViolation(JsValue? def, JsValue? stored)
        {
            if (!Js.IsPlain(def) || !JsProps.Includes(DecisionTypes, Js.Get(def, "type"))) return false;
            JsValue? config = Js.Get(def, "config");
            if (!Js.IsPlain(config)) return false;
            JsValue was = Js.Truthy(stored) && Js.IsPlain(Js.Get(stored, "config")) ? Js.Get(stored, "config")! : new JsObject();
            return new[] { "role", "roles" }.Any(k => JsProps.Has(config, k) && !ElementModel.ContentEquals(Js.Get(config, k), Js.Get(was, k)));
        }

        /// <summary>modeOfDef: 'all' | 'any' for an approval def, null (undefined) for anything else.</summary>
        public static string? ModeOfDef(JsValue? def)
        {
            if (!Js.IsPlain(def) || !Js.IsString(Js.Get(def, "type"), "approval")) return null;
            JsValue? config = Js.Get(def, "config");
            return Js.IsPlain(config) && Js.IsString(Js.Get(config, "approvalMode"), "all") ? "all" : "any";
        }

        private static JsValue? ModeValue(JsValue? def) => ModeOfDef(def) is string m ? new JsString(m) : null;

        /// <summary>itemNode: the field as stored, else the field of a whole add in this save, else null.</summary>
        public static JsValue? ItemNode(JsValue fresh, JsValue dirty, string itemId)
        {
            FoundItem? f = DocumentPaths.FindItem(fresh, itemId);
            if (f is not null) return f.Item;
            JsValue? add = Js.Get(dirty, "item:" + itemId);
            return Js.Truthy(add) && Js.Get(add, "baseRev") is JsNull && Js.IsPlain(Js.Get(add, "newContent")) ? Js.Get(add, "newContent") : null;
        }

        /// <summary>effectiveDef: the def written in this save (def edit or whole add), else the stored one.</summary>
        public static JsValue? EffectiveDef(JsValue fresh, JsValue dirty, string itemId)
        {
            JsValue? pending = Js.Get(dirty, "item:" + itemId + ".def");
            if (Js.Truthy(pending) && Js.IsPlain(Js.Get(pending, "newContent"))) return Js.Get(pending, "newContent");
            JsValue? node = ItemNode(fresh, dirty, itemId);
            return Js.Truthy(node) && Js.IsPlain(Js.Get(node, "def")) ? ElementModel.ContentOf(Js.Get(node, "def")) : null;
        }

        /// <summary>effectivePerformers: the performers this save writes, else the stored ones (undefined = no readable element).</summary>
        public static JsValue? EffectivePerformers(JsValue fresh, JsValue dirty, string itemId)
        {
            JsValue? pending = Js.Get(dirty, "item:" + itemId + ".access");
            if (Js.Truthy(pending) && Js.IsPlain(Js.Get(pending, "newContent"))) return Js.Get(Js.Get(pending, "newContent"), "performers");
            JsValue? node = ItemNode(fresh, dirty, itemId);
            return Js.Truthy(node) && Js.IsPlain(Js.Get(node, "access")) ? Js.Get(Js.Get(node, "access"), "performers") : null;
        }

        /// <summary>comboViolation: a go/no-go or "all" approval def while the performers are "all".</summary>
        public static bool ComboViolation(JsValue? newDef, JsValue? performers)
        {
            if (!Js.IsPlain(newDef)) return false;
            return Js.IsString(performers, "all") && (Js.IsString(Js.Get(newDef, "type"), "gonogo") || ModeOfDef(newDef) == "all");
        }

        /// <summary>performersRequirement (`item:&lt;id&gt;.access`): valid performers for the field's type and kind; version.structure.edit (version) or template.edit (template).</summary>
        public static void PerformersRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsValue fresh, JsValue dirty, PermissionScope? scope, string fileKind)
        {
            JsValue? node = ItemNode(fresh, dirty, p.ItemId!);
            JsValue? def = EffectiveDef(fresh, dirty, p.ItemId!);
            if (!Js.Truthy(node) || !Js.Truthy(def) || TeamRules.ValidatePerformers(Js.Get(entry, "newContent"), Js.Get(def, "type"), ModeValue(def)).Count > 0)
            {
                res.Refuse(path, "forbidden-content");
                return;
            }
            res.Need(path, fileKind == "template" ? new ObjectAlternative("template.edit", null) : new ObjectAlternative("version.structure.edit", scope));
        }

        /// <summary>addAccessOk: a whole stage carries no access; a value field carries valid performers for its own type and kind; a display-only field carries none.</summary>
        public static bool AddAccessOk(JsValue? c, string kind)
        {
            if (c is not JsObject o) return false;
            if (kind == "stage") return !o.Has("access");
            if (LegacyKeyViolation(o.Get("def"), null)) return false;
            JsValue def = Js.IsPlain(o.Get("def")) ? o.Get("def")! : new JsObject();
            if (JsProps.Includes(TeamRules.DisplayOnly, Js.Get(def, "type"))) return !o.Has("access");
            if (!Js.IsPlain(o.Get("access"))) return false;
            return TeamRules.ValidatePerformers(ElementModel.ContentOf(o.Get("access")), Js.Get(def, "type"), ModeValue(def)).Count == 0;
        }

        /// <summary>managerRequirement: content exactly {hidden:boolean}; the manager tier.</summary>
        public static void ManagerRequirement(RequiredResult res, string path, JsValue? entry, PermissionScope? scope)
        {
            JsValue? c = Js.Get(entry, "newContent");
            if (!OnlyKeys(c, "hidden") || Js.Get(c, "hidden") is not JsBoolean) { res.Refuse(path, "forbidden-content"); return; }
            res.Need(path, TierAlternative.Manager(scope));
        }

        /// <summary>
        /// teamRequirement (`team:&lt;position&gt;:&lt;user&gt;`): content exactly {hidden:boolean}; the manager tier. A new or re-activated entry must name a position the version uses after
        /// this save, and a user who is active and holds that position (holders tier).
        /// </summary>
        public static void TeamRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsObject fresh, PermissionScope? scope, Func<List<string>> positionsNow)
        {
            JsValue? c = Js.Get(entry, "newContent");
            var parsed = TeamRules.ParseTeamKey(p.Key is null ? null : new JsString(p.Key));
            if (parsed is null || !OnlyKeys(c, "hidden") || Js.Get(c, "hidden") is not JsBoolean || !JsProps.Has(c, "hidden")) { res.Refuse(path, "forbidden-content"); return; }
            JsValue? stored = DocumentPaths.GetAt(fresh, path);
            bool becomesVisible = Js.StrictEquals(Js.Get(c, "hidden"), JsBoolean.False) && (!Js.IsPlain(stored) || Js.StrictEquals(Js.Get(stored, "hidden"), JsBoolean.True));
            if (becomesVisible && !positionsNow().Contains(parsed.Value.PositionId)) { res.Refuse(path, "not-version-position"); return; }
            res.Need(path, TierAlternative.Manager(scope));
            if (becomesVisible) res.Need(path, TierAlternative.Holders(new[] { parsed.Value.UserId }, new[] { parsed.Value.PositionId }));
        }
    }
}
