// What a save of config/settings.json, config/users.json or config/permissions.json needs (port of settingsPath / userPath / permissionsPath in the former js/model/permissionsRequired.js), including the self-service writes that are exempt (self-registration, claim, own name, resend request).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Exports;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Users;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Path rules of the config files.</summary>
    public static class ConfigFileRules
    {
        private static ObjectAlternative Global(string objectId) => new ObjectAlternative(objectId, null);

        private static bool IsEmptyList(JsValue? v) => v is null || (v is JsArray a && a.Count == 0);

        /// <summary>settingsPath: products/tags = products.manage; positions/roles/archiveAfterDays/refreshSeconds = settings.manage; exportFolder/backupFolder = settings.manage (a full folder path or ""); versionManagerGrants = permissions.manage (exact {list} of unique allowed ids); owner / lead = products.manage ({hidden} only).</summary>
        public static void SettingsPath(RequiredResult res, string path, ParsedPath p, JsValue? entry)
        {
            if (p.Kind == "list" && (p.Name == "products" || p.Name == "tags")) res.Need(path, Global("products.manage"));
            else if ((p.Kind == "list" && (p.Name == "positions" || p.Name == "roles")) || (p.Kind == "scalar" && (p.Name == "archiveAfterDays" || p.Name == "refreshSeconds"))) res.Need(path, Global("settings.manage"));
            else if (p.Kind == "scalar" && (p.Name == "exportFolder" || p.Name == "backupFolder"))
            {
                if (Js.Get(entry, "newContent") is not JsString folder || (folder.Value.Length > 0 && !ExportNames.IsFolderPath(folder.Value))) res.Refuse(path, "forbidden-content");
                else res.Need(path, Global("settings.manage"));
            }
            else if (p.Kind == "list" && p.Name == "versionManagerGrants")
            {
                JsValue? c = Js.Get(entry, "newContent");
                if (!RequiredAccess.OnlyKeys(c, "list") || !ManagerGrants.Validate(Js.Get(c, "list")).Ok) res.Refuse(path, "forbidden-content");
                else res.Need(path, Global("permissions.manage"));
            }
            else if (p.Kind == "owner" || p.Kind == "lead")
            {
                JsValue? c = Js.Get(entry, "newContent");
                if (!RequiredAccess.OnlyKeys(c, "hidden") || Js.Get(c, "hidden") is not JsBoolean) res.Refuse(path, "forbidden-content");
                else res.Need(path, Global("products.manage"));
            }
            else res.Refuse(path, "unknown-path");
        }

        private static List<string> ChangedKeys(JsObject oldContent, JsValue newContent)
        {
            var merged = new JsObject();
            Js.AssignInto(merged, oldContent);
            Js.AssignInto(merged, newContent);
            return merged.Keys.Where(k => !ElementModel.ContentEquals(oldContent.Get(k), Js.Get(newContent, k))).ToList();
        }

        /// <summary>
        /// userPath (`user:&lt;id&gt;`): a new record is exempt only as the actor's own pending self-registration (no positions, roles, directRoles, not hidden); an existing record is exempt
        /// for the actor's claim (provisioned -> active), own name change, or resending a rejected request; anything else needs permissions.manage.
        /// </summary>
        public static void UserPath(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsValue fresh, JsValue? actorId)
        {
            if (p.Kind != "user") { res.Refuse(path, "unknown-path"); return; }
            string uid = p.UserId!;
            JsValue? users = Js.Get(fresh, "users");
            JsValue? existing = JsProps.Has(users, uid) ? Js.Get(users, uid) : null;
            JsValue c = Js.Or(Js.Get(entry, "newContent"), new JsObject())!;
            bool isActor = Js.IsString(actorId, uid);
            if (!Js.Truthy(existing))
            {
                bool selfRegistration = isActor && Js.IsString(Js.Get(c, "status"), "pending") && IsEmptyList(Js.Get(c, "positions")) && IsEmptyList(Js.Get(c, "roles"))
                    && IsEmptyList(Js.Get(c, "directRoles")) && !Js.Truthy(Js.Get(c, "hidden"));
                if (selfRegistration) res.Exempt.Add(new PathReason(path, "self-registration"));
                else res.Need(path, Global("permissions.manage"));
                return;
            }
            List<string> changed = ChangedKeys(ElementModel.ContentOf(existing), c);
            if (isActor && Js.IsString(Js.Get(existing, "status"), "provisioned") && changed.Count == 1 && changed[0] == "status" && Js.IsString(Js.Get(c, "status"), "active"))
                res.Exempt.Add(new PathReason(path, "claim"));
            else if (isActor && UserRules.StatusOf(existing) == "active" && !Js.Truthy(Js.Get(existing, "hidden")) && changed.All(k => k == "name"))
                res.Exempt.Add(new PathReason(path, "own-name"));
            else if (isActor && Js.IsString(Js.Get(existing, "status"), "rejected") && !Js.Truthy(Js.Get(existing, "hidden")) && Js.IsString(Js.Get(c, "status"), "pending")
                && Js.Get(c, "rejectReason") is null && changed.All(k => k == "status" || k == "rejectReason"))
                res.Exempt.Add(new PathReason(path, "resend-request"));
            else res.Need(path, Global("permissions.manage"));
        }

        /// <summary>permissionsPath: enforcement, roles and positionRole = permissions.manage; a membership = members.manage of that system or permissions.manage.</summary>
        public static void PermissionsPath(RequiredResult res, string path, ParsedPath p)
        {
            if ((p.Kind == "scalar" && p.Name == "enforcement") || (p.Kind == "list" && p.Name == "roles") || p.Kind == "positionRole") res.Need(path, Global("permissions.manage"));
            else if (p.Kind == "membership")
            {
                var scope = PermissionScope.System(new JsString(p.Key!.Split(':')[0]));
                res.Requirements.Add(new Requirement(path, new Alternative[] { new ObjectAlternative("members.manage", scope), Global("permissions.manage") }));
            }
            else res.Refuse(path, "unknown-path");
        }
    }
}
