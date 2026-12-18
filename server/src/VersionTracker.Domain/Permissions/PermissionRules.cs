// Permission rules (port of the pure functions of js/model/permissions.js): enforcement mode, a user's record and effective objects, system membership, the scope of a version, can() with the version-manager grants, the active holders and the lockout invariants.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Users;

namespace VersionTracker.Domain.Permissions
{
    /// <summary>Same behaviour as js/model/permissions.js (createAccess, the UI helper, is not ported).</summary>
    public static class PermissionRules
    {
        /// <summary>enforcementOf: a missing file is off; a corrupt, unreadable or newer file, or an unknown value, locks everything.</summary>
        public static string EnforcementOf(JsValue? perms, string? state)
        {
            string s = !string.IsNullOrEmpty(state) ? state! : (Js.Truthy(perms) ? "ok" : "missing");
            if (s == "missing") return "off";
            if (s != "ok" || !Js.Truthy(perms)) return "locked";
            JsValue? e = Js.Get(perms, "enforcement");
            return Js.IsString(e, "on") ? "on" : Js.IsString(e, "off") ? "off" : "locked";
        }

        /// <summary>userRecord: Object.assign({id}, usersDoc.users[id]), or null when there is no such own key.</summary>
        public static JsObject? UserRecord(JsValue? usersDoc, JsValue? id)
        {
            if (!Js.Truthy(usersDoc) || !Js.Truthy(id)) return null;
            JsValue? users = Js.Get(usersDoc, "users");
            if (!JsProps.Has(users, id)) return null;
            var rec = new JsObject();
            rec.Set("id", id);
            Js.AssignInto(rec, JsProps.Get(users, id));
            return rec;
        }

        private static bool IsActiveVisible(JsValue? user) => Js.Truthy(user) && !Js.Truthy(Js.Get(user, "hidden")) && UserRules.StatusOf(user) == "active";

        /// <summary>effectiveObjects: the union of the visible roles of the user's positions and directRoles (with implied objects), limited to the catalog; nothing for a missing, hidden or not-active user.</summary>
        public static List<string> EffectiveObjects(JsValue? user, JsValue? perms)
        {
            if (!Js.Truthy(perms) || !IsActiveVisible(user)) return new List<string>();
            var live = new Dictionary<string, JsValue>();
            JsValue? roles = Js.Get(perms, "roles");
            JsValue? list = Js.Truthy(roles) ? Js.Get(roles, "list") : null;
            foreach (JsValue r in JsProps.Items(list))
            {
                if (!Js.Truthy(r) || Js.Truthy(Js.Get(r, "hidden"))) continue;
                string key = JsProps.Key(Js.Get(r, "id"));
                if (key != "__proto__") live[key] = r; // assigning __proto__ sets the prototype in JS, not a key
            }
            var roleIds = new List<JsValue>();
            JsValue? positionRoles = Js.Get(perms, "positionRoles");
            foreach (JsValue pos in UserRules.PositionsOf(user))
            {
                JsValue? pr = JsProps.Has(positionRoles, pos) ? JsProps.Get(positionRoles, pos) : null;
                if (Js.Truthy(pr) && Js.Get(pr, "roleIds") is JsArray ids) roleIds.AddRange(ids.Items);
            }
            if (Js.Get(user, "directRoles") is JsArray direct) roleIds.AddRange(direct.Items);
            var held = new HashSet<string>();
            foreach (JsValue id in roleIds)
            {
                if (live.TryGetValue(JsProps.Key(id), out JsValue? role) && Js.Get(role, "objects") is JsArray objects)
                {
                    foreach (JsValue o in PermissionCatalog.WithImplied(objects)) held.Add(JsProps.Key(o));
                }
            }
            return PermissionCatalog.ObjectIds.Where(held.Contains).ToList();
        }

        /// <summary>isProductMember: a visible membership element "&lt;productId&gt;:&lt;userId&gt;".</summary>
        public static bool IsProductMember(JsValue? perms, JsValue? productId, JsValue? userId)
        {
            if (!Js.Truthy(perms) || Js.Get(perms, "memberships") is not JsObject memberships) return false;
            string key = Js.ToJsString(productId) + ":" + Js.ToJsString(userId);
            return memberships.Has(key) && !Js.Truthy(Js.Get(memberships.Get(key), "hidden"));
        }

        private static bool HasAnyMembership(JsValue? perms, JsValue? userId)
        {
            if (!Js.Truthy(perms) || Js.Get(perms, "memberships") is not JsObject memberships) return false;
            return memberships.Keys.Any(k => Js.IsString(userId, k.Substring(k.IndexOf(':') + 1)) && !Js.Truthy(Js.Get(memberships.Get(k), "hidden")));
        }

        /// <summary>scopeOfVersion: its system, its id, the team members plus the visible managers (MemberIds), and the visible managers (ManagerIds).</summary>
        public static PermissionScope ScopeOfVersion(JsValue? doc)
        {
            JsValue? m = Js.Truthy(doc) ? Js.Get(doc, "managers") : null;
            JsObject managers = m as JsObject ?? new JsObject();
            List<string> managerIds = managers.Keys.Where(id => Js.IsPlain(managers.Get(id)) && !Js.Truthy(Js.Get(managers.Get(id), "hidden"))).ToList();
            List<string> memberIds = TeamRules.TeamIndexOf(doc).Members.ToList();
            foreach (string id in managerIds) if (!memberIds.Contains(id)) memberIds.Add(id);
            JsValue? meta = Js.Truthy(doc) ? Js.Get(doc, "meta") : null;
            JsValue? productEl = Js.Truthy(meta) ? Js.Get(meta, "productId") : null;
            return new PermissionScope(Js.Truthy(productEl) ? Js.Get(productEl, "value") : null, Js.Truthy(doc) ? Js.Get(doc, "id") : null, memberIds, managerIds);
        }

        /// <summary>grantedToManager: the object is granted to version managers and the user is an active, visible manager of exactly this version scope.</summary>
        public static bool GrantedToManager(JsValue? user, string objectId, PermissionScope? scope, JsValue? settings)
        {
            if (!IsActiveVisible(user) || scope is null || scope.MemberIds is null || scope.ManagerIds is null) return false;
            return JsProps.Includes(scope.ManagerIds, Js.Get(user, "id")) && ManagerGrants.IsGranted(settings, new JsString(objectId));
        }

        /// <summary>
        /// can: off = yes, locked = no; a missing/hidden/not-active user, or an object the user does not hold = no (unless granted to managers of this version scope);
        /// global objects and scope.all = yes; a version scope needs membership of that version; a system scope (no MemberIds) needs a membership of the system for a non-version object;
        /// no scope ("anywhere"): a system-only object needs some membership.
        /// </summary>
        public static bool Can(JsValue? user, string objectId, PermissionScope? scope, AccessContext ctx)
        {
            string mode = ctx.Mode;
            if (mode == "off") return true;
            if (mode == "locked") return false;
            List<string> held = EffectiveObjects(user, ctx.Perms);
            if (!held.Contains(objectId)) return GrantedToManager(user, objectId, scope, ctx.Settings);
            CatalogObject entry = PermissionCatalog.ById(objectId)!;
            if (entry.Scope == "G" || held.Contains("scope.all")) return true;
            JsValue? userId = Js.Get(user, "id");
            if (scope is null) return entry.Scope == "P" ? HasAnyMembership(ctx.Perms, userId) : true;
            if (scope.MemberIds is not null) return entry.Scope != "P" && JsProps.Includes(scope.MemberIds, userId);
            return entry.Scope != "V" && IsProductMember(ctx.Perms, scope.ProductId, userId);
        }

        /// <summary>activeHolders: ids of the active, visible users who hold the object (default permissions.manage).</summary>
        public static List<string> ActiveHolders(JsValue? perms, JsValue? usersDoc, string? objectId = null)
        {
            if (!Js.Truthy(perms) || !Js.Truthy(usersDoc) || Js.Get(usersDoc, "users") is not JsObject users) return new List<string>();
            string obj = string.IsNullOrEmpty(objectId) ? "permissions.manage" : objectId!;
            return users.Keys.Where(id => EffectiveObjects(UserRecord(usersDoc, new JsString(id)), perms).Contains(obj)).ToList();
        }

        /// <summary>checkInvariants (the lockout guard): the last holder of permissions.manage cannot be removed, and enforcement cannot be on without one. Reason: 'last-holder' | 'enforcement-without-holder'.</summary>
        public static (bool Ok, string? Reason) CheckInvariants(JsValue? permsBefore, JsValue? permsAfter, JsValue? usersBefore, JsValue? usersAfter)
        {
            List<string> before = ActiveHolders(permsBefore, usersBefore);
            List<string> after = ActiveHolders(permsAfter, usersAfter);
            if (before.Count >= 1 && after.Count == 0) return (false, "last-holder");
            if (Js.Truthy(permsAfter) && Js.IsString(Js.Get(permsAfter, "enforcement"), "on") && after.Count == 0) return (false, "enforcement-without-holder");
            return (true, null);
        }
    }
}
