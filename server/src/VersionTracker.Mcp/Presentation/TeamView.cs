// Team facts in the shape the version tools return (display only): who is on each position, which positions of a version nobody holds and how many fields that locks, the managers with the system owners, and the plain-English reasons a user cannot be offered.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Users;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Team presentation helpers.</summary>
    public static class TeamView
    {
        /// <summary>[{positionId, name, users:[{id,name}]}] for every position the version's fields use (in order of appearance), plus assigned positions no field uses any more.</summary>
        public static JsArray Team(JsObject doc, VersionWorld world)
        {
            TeamIndex idx = TeamRules.TeamIndexOf(doc);
            List<string> used = TeamRules.PositionsOfDoc(doc);
            var all = used.Concat(idx.ByPosition.Select(kv => kv.Key).Where(p => !used.Contains(p))).ToList();
            return new JsArray(all.Select(p => (JsValue)Js.Obj(("positionId", p), ("name", world.PositionName(p)), ("usedByFields", used.Contains(p)), ("users", new JsArray(idx.UsersAt(p).Select(u => (JsValue)world.UserRef(u)))))));
        }

        /// <summary>[{positionId, name, lockedFields}] for the version's positions no active user is assigned to.</summary>
        public static JsArray Unstaffed(JsObject doc, VersionWorld world)
        {
            TeamIndex idx = world.StaffingIndex(doc);
            return new JsArray(TeamRules.UnstaffedPositions(doc, idx).Select(p => (JsValue)Js.Obj(("positionId", p), ("name", world.PositionName(p)), ("lockedFields", TeamRules.LockedCount(doc, p, idx)))));
        }

        /// <summary>The version's managers: [{id, name, systemOwner, listed}] - the system owners (always managers) and the listed managers, owners first.</summary>
        public static JsArray Managers(JsObject doc, VersionWorld world)
        {
            List<string> owners = VersionAccess.OwnersOf(world.Settings, Js.Get(Js.Get(doc.Get("meta"), "productId"), "value"));
            List<string> listed = VersionAccess.ManagersOf(doc);
            return new JsArray(owners.Concat(listed.Where(m => !owners.Contains(m))).Select(id => (JsValue)Js.Obj(("id", id), ("name", world.UserName(new JsString(id))), ("systemOwner", owners.Contains(id)), ("listed", listed.Contains(id)))));
        }

        /// <summary>Why the user cannot be offered for a team position or as a manager (null when the screen would offer them). positionId null = no position check (manager picker).</summary>
        public static string? WhyNotOffered(JsObject usersDoc, string userId, string? positionId, VersionWorld world)
        {
            JsObject? rec = usersDoc.Get("users") is JsObject map ? map.Get(userId) as JsObject : null;
            if (rec is null) return "no such user";
            if (Js.Truthy(rec.Get("hidden"))) return "the user is removed (hidden)";
            string status = UserRules.StatusOf(rec);
            if (status != "active") return "the user is not active (" + status + ")";
            if (positionId is not null && !TeamHolders.Holds(usersDoc, userId, positionId)) return "the user does not hold the position " + Js.ToJsString(world.PositionName(positionId));
            return null;
        }
    }
}
