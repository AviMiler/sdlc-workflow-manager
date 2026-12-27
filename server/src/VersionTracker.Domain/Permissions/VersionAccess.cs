// Version access rules (port of js/model/versionAccess.js): system owners, version managers, "my versions", and the access tiers (manager, owner, holders, perform, slot, member-or-manager) the authorizer evaluates.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Users;

namespace VersionTracker.Domain.Permissions
{
    /// <summary>Same behaviour as js/model/versionAccess.js (canUseSideLists, a UI helper of the side lists, is not ported).</summary>
    public static class VersionAccess
    {
        private static JsObject OwnersMap(JsValue? settings) => Js.Truthy(settings) && Js.Get(settings, "owners") is JsObject o ? o : new JsObject();

        private static JsObject ManagersMap(JsValue? doc) => Js.Truthy(doc) && Js.Get(doc, "managers") is JsObject m ? m : new JsObject();

        /// <summary>ownersOf: ids of the non-hidden owners of the system (settings.owners["&lt;prd&gt;:&lt;usr&gt;"]).</summary>
        public static List<string> OwnersOf(JsValue? settings, JsValue? productId)
        {
            JsObject owners = OwnersMap(settings);
            string prefix = Js.ToJsString(productId) + ":";
            return owners.Keys.Where(k => k.StartsWith(prefix, System.StringComparison.Ordinal) && Js.IsPlain(owners.Get(k)) && !Js.Truthy(Js.Get(owners.Get(k), "hidden")))
                .Select(k => k.Substring(prefix.Length)).ToList();
        }

        /// <summary>malformedOwners: keys of owner entries that are not objects.</summary>
        public static List<string> MalformedOwners(JsValue? settings)
        {
            JsObject owners = OwnersMap(settings);
            return owners.Keys.Where(k => !Js.IsPlain(owners.Get(k))).ToList();
        }

        /// <summary>malformedManagers: ids of manager entries that are not objects.</summary>
        public static List<string> MalformedManagers(JsValue? doc)
        {
            JsObject managers = ManagersMap(doc);
            return managers.Keys.Where(k => !Js.IsPlain(managers.Get(k))).ToList();
        }

        /// <summary>managersOf: ids of the version's non-hidden managers.</summary>
        public static List<string> ManagersOf(JsValue? doc)
        {
            JsObject managers = ManagersMap(doc);
            return managers.Keys.Where(id => Js.IsPlain(managers.Get(id)) && !Js.Truthy(Js.Get(managers.Get(id), "hidden"))).ToList();
        }

        /// <summary>leadsOf: ids of the non-hidden team leads of the system (settings.leads["&lt;prd&gt;:&lt;usr&gt;"]). Display only.</summary>
        public static List<string> LeadsOf(JsValue? settings, JsValue? productId) =>
            OwnersOf(Js.Obj(("owners", Js.Truthy(settings) ? Js.Get(settings, "leads") ?? JsNull.Instance : JsNull.Instance)), productId);

        /// <summary>May the user be made a team lead: active, visible and holding products.manage (every such user when there is no permissions file; nobody when it cannot be used).</summary>
        public static bool MayBeLead(JsValue? user, JsValue? perms, string permsState) =>
            IsActiveUser(user) && (permsState == "missing" || (permsState == "ok" && PermissionRules.EffectiveObjects((JsObject)user!, (JsObject?)perms).Contains("products.manage")));

        /// <summary>isMine: assigned to a position on the version team, a manager of it, or an owner or team lead of its system.</summary>
        public static bool IsMine(JsValue? user, JsValue? doc, JsValue? settings = null)
        {
            if (!Js.Truthy(user) || !Js.Truthy(doc)) return false;
            JsValue? id = Js.Get(user, "id");
            if (JsProps.Includes(TeamRules.TeamIndexOf(doc).Members, id) || JsProps.Includes(ManagersOf(doc), id)) return true;
            JsValue? meta = Js.Get(doc, "meta");
            JsValue? product = Js.Truthy(meta) ? Js.Get(meta, "productId") : null;
            JsValue? productId = Js.Truthy(product) ? Js.Get(product, "value") : null;
            return Js.Truthy(productId) && (JsProps.Includes(OwnersOf(settings, productId), id) || JsProps.Includes(LeadsOf(settings, productId), id));
        }

        private static bool IsActiveUser(JsValue? user) => Js.Truthy(user) && !Js.Truthy(Js.Get(user, "hidden")) && UserRules.StatusOf(user) == "active";

        private static bool HoldersOk(TierAlternative alt, AccessContext ctx)
        {
            if (alt.UserIds is null || alt.Positions is null) return false;
            return alt.UserIds.All(id =>
            {
                JsObject? rec = PermissionRules.UserRecord(ctx.UsersDoc, new JsString(id));
                return IsActiveUser(rec) && UserRules.PositionsOf(rec).Any(p => JsProps.Includes(alt.Positions, p));
            });
        }

        /// <summary>
        /// tierAllows: off = yes; locked = no; a missing, hidden or not-active user = no. manager: scope.all, a listed manager of the version, or an owner of its system.
        /// owner: scope.all or an owner of the system. holders: every listed user is active and holds one of the positions. perform / slot: the assignment on the STORED team alone.
        /// member-or-manager: on the team, or the manager tier.
        /// </summary>
        public static bool TierAllows(JsValue? user, TierAlternative alt, AccessContext ctx)
        {
            string mode = ctx.Mode;
            if (mode == "off") return true;
            if (mode == "locked") return false;
            if (!IsActiveUser(user)) return false;
            JsValue? userId = Js.Get(user, "id");
            if (alt.Tier == "holders") return HoldersOk(alt, ctx);
            if (alt.Tier == "perform") return alt.Team is not null && TeamRules.SpecAllows(userId, alt.Spec, alt.Team);
            if (alt.Tier == "slot") return alt.Team is not null && alt.Key is not null && TeamRules.SlotAllows(userId, alt.Spec, alt.Key, alt.Team);
            bool all = PermissionRules.EffectiveObjects(user, ctx.Perms).Contains("scope.all");
            PermissionScope? scope = alt.Scope;
            bool ManagerOk() => all || (scope?.ManagerIds is not null && JsProps.Includes(scope.ManagerIds, userId)) || JsProps.Includes(OwnersOf(ctx.Settings, scope?.ProductId), userId);
            switch (alt.Tier)
            {
                case "manager": return ManagerOk();
                case "owner": return all || JsProps.Includes(OwnersOf(ctx.Settings, alt.ProductId), userId);
                case "member-or-manager": return (alt.Team is not null && JsProps.Includes(alt.Team.Members, userId)) || ManagerOk();
                default: return false;
            }
        }

        /// <summary>ownsAny: owns at least one system, or holds scope.all (off: yes; locked: no).</summary>
        public static bool OwnsAny(JsValue? user, AccessContext ctx)
        {
            string mode = ctx.Mode;
            if (mode == "off") return true;
            if (mode == "locked" || !IsActiveUser(user)) return false;
            JsObject owners = OwnersMap(ctx.Settings);
            JsValue? userId = Js.Get(user, "id");
            return PermissionRules.EffectiveObjects(user, ctx.Perms).Contains("scope.all")
                || owners.Keys.Any(k => Js.IsPlain(owners.Get(k)) && !Js.Truthy(Js.Get(owners.Get(k), "hidden")) && Js.IsString(userId, k.Substring(k.IndexOf(':') + 1)));
        }

        /// <summary>isManager (also canManageTeam): the manager tier on a version scope.</summary>
        public static bool IsManager(JsValue? user, PermissionScope? scope, AccessContext ctx) => TierAllows(user, TierAlternative.Manager(scope), ctx);

        /// <summary>isOwner: the owner tier for a system.</summary>
        public static bool IsOwner(JsValue? user, JsValue? productId, AccessContext ctx) => TierAllows(user, TierAlternative.Owner(productId), ctx);

        /// <summary>canPerform: may fill the field (the perform tier on the version's team).</summary>
        public static bool CanPerform(JsValue? user, JsValue? item, JsValue? doc, AccessContext ctx) =>
            TierAllows(user, TierAlternative.Perform(TeamRules.PerformersSpecOf(item), TeamRules.TeamIndexOf(doc)), ctx);

        /// <summary>canActForSlot: may act for that slot of a go/no-go or "all" approval field.</summary>
        public static bool CanActForSlot(JsValue? user, JsValue? item, string key, JsValue? doc, AccessContext ctx) =>
            TierAllows(user, TierAlternative.Slot(TeamRules.PerformersSpecOf(item), TeamRules.TeamIndexOf(doc), key), ctx);
    }
}
