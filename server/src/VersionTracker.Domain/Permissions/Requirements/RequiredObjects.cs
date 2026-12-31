// What a save needs (port of requiredObjects with versionPath / templatePath / statusRequirements in the former js/model/permissionsRequired.js): per dirty path, the catalog objects and access tiers required, exempt and invalid paths (side lists through SideListRules, component paths and library files through ComponentRules; config/mcp-admin.json entries = mcp.manage; a permanent deletion needs what hiding the element needs).
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Merge;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>requiredObjects.</summary>
    public static class RequiredObjects
    {
        private static readonly string[] MetaEditFields = { "name", "versionNumber", "tags", "plannedRelease", "jiraLink", "notes" };
        private static readonly string[] TemplateEditKinds = { "templateDef", "rules", "stage", "stageDef", "item", "itemDef" };

        /// <summary>
        /// What a save (a dirty map against the freshly read document) needs. Requirements are ANDed, alternatives ORed; exempt paths need nothing; invalid paths are never allowed.
        /// </summary>
        public static RequiredResult Of(JsObject dirty, JsObject fresh, string file, Actor? actor)
        {
            var res = new RequiredResult();
            string kind = FileKinds.Of(file);
            PermissionScope? scope = kind == "version" ? PermissionRules.ScopeOfVersion(fresh) : null;
            TeamIndex? team = kind == "version" ? TeamRules.TeamIndexOf(fresh) : null; // always the stored team: a team change in the same save never grants anything
            List<string>? preview = null;
            List<string> PositionsNow() => preview ??= TeamRules.PositionsOfDoc(PreviewApply.Apply(fresh, dirty, actor));
            foreach (string path in dirty.Keys)
            {
                ParsedPath p;
                try
                {
                    p = PathGrammar.Parse(path);
                }
                catch (PathException)
                {
                    res.Refuse(path, "unknown-path");
                    continue;
                }
                JsValue? entry = dirty.Get(path);
                if (JsProps.Has(entry, "deleted"))
                {
                    bool sound = Js.StrictEquals(Js.Get(entry, "deleted"), JsBoolean.True) && Deletion.Deletable(p.Kind) && Js.Get(entry, "baseRev") is JsNumber;
                    if (!sound) res.Refuse(path, "forbidden-content");
                    else if (kind == "template" && (p.Kind == "stage" || p.Kind == "item" || p.Kind == "component")) res.Need(path, new ObjectAlternative("template.edit", null));
                    else if (kind == "component" && p.Kind == "block") res.Need(path, new ObjectAlternative("components.manage", null));
                    else if (kind == "settings" && (p.Kind == "owner" || p.Kind == "lead")) res.Need(path, new ObjectAlternative("products.manage", null));
                    else if (kind == "users" && p.Kind == "user") res.Need(path, new ObjectAlternative("permissions.manage", null));
                    else if (kind == "version" && (p.Kind == "stage" || p.Kind == "item")) res.Need(path, new ObjectAlternative("version.structure.edit", scope));
                    else if (kind == "version" && p.Kind != "block" && p.Kind != "owner" && p.Kind != "lead" && p.Kind != "user")
                    {
                        // deleting an element needs what hiding it needs: judge the same element with hidden set
                        JsValue? node = DocumentPaths.GetAt(fresh, path);
                        if (!Js.Truthy(node)) continue; // already gone
                        var content = (JsObject)ElementModel.ContentOf(node)!;
                        content.Set("hidden", JsBoolean.True);
                        VersionPath(res, path, p, Js.Obj(("baseRev", Js.Get(entry, "baseRev")), ("newContent", content)), fresh, dirty, actor, scope!, team!, PositionsNow);
                    }
                    else res.Refuse(path, "forbidden-content");
                    continue;
                }
                if (!p.Whole && p.Kind != "scalar" && HasForbiddenKeys(Js.Get(entry, "newContent"))) { res.Refuse(path, "forbidden-content"); continue; }
                switch (kind)
                {
                    case "version": VersionPath(res, path, p, entry, fresh, dirty, actor, scope!, team!, PositionsNow); break;
                    case "template": TemplatePath(res, path, p, entry, fresh, dirty); break;
                    case "settings": ConfigFileRules.SettingsPath(res, path, p, entry); break;
                    case "users": ConfigFileRules.UserPath(res, path, p, entry, fresh, actor is null ? null : new JsString(actor.Id)); break;
                    case "permissions": ConfigFileRules.PermissionsPath(res, path, p); break;
                    case "component": ComponentRules.LibraryRequirement(res, path, p, entry, fresh); break;
                    case "mcpAdmin": res.Need(path, new ObjectAlternative("mcp.manage", null)); break; // the entry shape is checked by the authorizer in every mode (Mcp/McpAdmin.Judge)
                    default: res.Refuse(path, "unknown-path"); break;
                }
            }
            return res;
        }

        /// <summary>hasForbiddenKeys: an element's content carrying metadata or child entries.</summary>
        public static bool HasForbiddenKeys(JsValue? content) => content is JsObject o && (ElementModel.MetaKeys.Any(o.Has) || o.Has("entries"));

        private static bool IsPlainAdd(ParsedPath p, JsValue? entry)
        {
            JsValue? c = Js.Get(entry, "newContent");
            if (Js.Get(entry, "baseRev") is not JsNull || c is not JsObject o || ElementModel.MetaKeys.Any(o.Has)) return false;
            if (p.Kind != "stage") return true;
            JsValue? items = o.Get("items");
            return items is null || (items is JsArray a && a.Count == 0);
        }

        private static void VersionPath(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsObject fresh, JsObject dirty, Actor? actor, PermissionScope scope, TeamIndex team, Func<List<string>> positionsNow)
        {
            void Need(string objectId) => res.Need(path, new ObjectAlternative(objectId, scope));
            switch (p.Kind)
            {
                case "meta":
                    if (p.Field == "productId")
                    {
                        Need("version.meta.edit");
                        JsValue? c = Js.Get(entry, "newContent");
                        res.Need(path, TierAlternative.Owner(Js.And(c, () => Js.Get(c, "value"))));
                    }
                    else if (p.Field == "status") StatusRequirements(res, path, Js.Get(entry, "newContent"), scope, fresh, dirty, actor);
                    else if (MetaEditFields.Contains(p.Field)) Need("version.meta.edit");
                    else res.Refuse(path, "unknown-path");
                    return;
                case "rules": Need("version.rules.edit"); return;
                case "stage":
                case "item":
                {
                    if (!IsPlainAdd(p, entry) || !RequiredAccess.AddAccessOk(Js.Get(entry, "newContent"), p.Kind)) { res.Refuse(path, "forbidden-content"); return; }
                    Need("version.structure.edit");
                    if (p.Kind == "item")
                    {
                        List<Requirement>? extra = FieldValueRules.FoldedValueRequirements(path, Js.Get(entry, "newContent")!, team);
                        if (extra is null) res.Refuse(path, "forbidden-content");
                        else res.Requirements.AddRange(extra);
                    }
                    return;
                }
                case "stageDef": Need("version.structure.edit"); return;
                case "itemDef":
                    if (ItemDefViolation(Js.Get(entry, "newContent"), fresh, dirty, p.ItemId!)) { res.Refuse(path, "forbidden-content"); return; }
                    Need("version.structure.edit");
                    return;
                case "stageAccess": res.Refuse(path, "forbidden-content"); return; // a stage derives its positions from its fields
                case "itemAccess": RequiredAccess.PerformersRequirement(res, path, p, entry, fresh, dirty, scope, "version"); return;
                case "itemValue":
                case "entry": FieldValueRules.ValueRequirement(res, path, p, entry, fresh, dirty, team); return;
                case "screen": Need("version.screens.edit"); return;
                case "sideList":
                case "sideEntry": SideListRules.SideListRequirement(res, path, p, entry, fresh, dirty, scope, team, actor); return; // the member-or-manager tier, no catalog object
                case "component":
                case "cmpRecord":
                case "cmpField":
                case "cmpFieldEntry": ComponentRules.VersionRequirement(res, path, p, entry, fresh, dirty, scope, team); return; // the component list, table rows and field values: the same tier as side lists
                case "team": RequiredAccess.TeamRequirement(res, path, p, entry, fresh, scope, positionsNow); return;
                case "manager": RequiredAccess.ManagerRequirement(res, path, entry, scope); return;
                default: res.Refuse(path, "unknown-path"); return;
            }
        }

        /// <summary>
        /// statusRequirements: a status other than "released" needs version.status.set; "released" needs version.release plus the release gate on the document as this save would leave it
        /// (blocked = refused; warnings = version.gate.override as well).
        /// </summary>
        public static void StatusRequirements(RequiredResult res, string path, JsValue? newContent, PermissionScope? scope, JsObject fresh, JsObject dirty, Actor? actor)
        {
            JsValue? value = Js.And(newContent, () => Js.Get(newContent, "value"));
            if (!Js.IsString(value, "released")) { res.Need(path, new ObjectAlternative("version.status.set", scope)); return; }
            res.Need(path, new ObjectAlternative("version.release", scope));
            GateResult gate = ReleaseGate.CheckStatusChange(PreviewApply.Apply(fresh, dirty, actor), new JsString("released"));
            if (!gate.Allowed) res.Requirements.Add(new Requirement(path, new Alternative[0], "blocked"));
            else if (gate.NeedsConfirm) res.Need(path, new ObjectAlternative("version.gate.override", scope));
        }

        /// <summary>itemDefViolation: a def write that brings back the old role keys, or makes the field a go/no-go / "all" approval while its performers are "all".</summary>
        public static bool ItemDefViolation(JsValue? newDef, JsValue fresh, JsValue dirty, string itemId)
        {
            FoundItem? stored = DocumentPaths.FindItem(fresh, itemId);
            return RequiredAccess.LegacyKeyViolation(newDef, stored is null ? null : Js.Get(stored.Item, "def"))
                || RequiredAccess.ComboViolation(newDef, RequiredAccess.EffectivePerformers(fresh, dirty, itemId));
        }

        private static void TemplatePath(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsObject fresh, JsObject dirty)
        {
            void Edit() => res.Need(path, new ObjectAlternative("template.edit", null));
            if (p.Kind == "stageAccess") res.Refuse(path, "forbidden-content");
            else if (p.Kind == "itemAccess") RequiredAccess.PerformersRequirement(res, path, p, entry, fresh, dirty, null, "template");
            else if (p.Kind == "component") ComponentRules.TemplateRequirement(res, path, p, entry); // the template's component list (template.edit)
            else if (p.Kind == "riskRule")
            {
                if (!RiskRules.IsRiskRule(Js.Get(entry, "newContent"))) res.Refuse(path, "forbidden-content");
                else Edit();
            }
            else if (TemplateEditKinds.Contains(p.Kind))
            {
                JsValue? c = Js.Get(entry, "newContent");
                if ((p.Kind == "stage" || p.Kind == "item") && !RequiredAccess.AddAccessOk(c, p.Kind)) { res.Refuse(path, "forbidden-content"); return; }
                if (p.Kind == "itemDef" && ItemDefViolation(c, fresh, dirty, p.ItemId!)) { res.Refuse(path, "forbidden-content"); return; }
                Edit();
            }
            else res.Refuse(path, "unknown-path");
        }
    }
}
