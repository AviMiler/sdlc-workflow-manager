// Who the version screen offers for the team (port of holders in js/ui/teamChips.js and the choices of managerPicker): the active, visible users who hold a position, and the active, visible users not yet managers.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Users;

namespace VersionTracker.Domain.Team
{
    /// <summary>A user the screen offers: id and name.</summary>
    public sealed record UserChoice(string Id, string Name)
    {
        /// <summary>{id, label}.</summary>
        public JsObject ToJs() => Js.Obj(("id", Id), ("label", Name));
    }

    /// <summary>Display and pre-check only; the authorizer decides every write.</summary>
    public static class TeamHolders
    {
        private static IEnumerable<(string Id, JsObject Record)> Users(JsValue? usersDoc)
        {
            if (!Js.Truthy(usersDoc) || Js.Get(usersDoc, "users") is not JsObject map) yield break;
            foreach (string id in map.Keys) if (map.Get(id) is JsObject rec) yield return (id, rec);
        }

        private static bool ActiveAndVisible(JsObject rec) => !Js.Truthy(rec.Get("hidden")) && UserRules.StatusOf(rec) == "active";

        private static string NameOf(JsObject rec) => Js.ToJsString(rec.Get("name"));

        /// <summary>holds: the user exists and holds the position now.</summary>
        public static bool Holds(JsValue? usersDoc, string userId, string positionId) =>
            Js.Truthy(usersDoc) && Js.Get(usersDoc, "users") is JsObject map && map.Get(userId) is JsObject rec && JsProps.Includes(UserRules.PositionsOf(rec), new JsString(positionId));

        /// <summary>holders: the active, visible users who hold the position (the only ones who can be added to it), in file order.</summary>
        public static List<UserChoice> Holders(JsValue? usersDoc, string positionId) =>
            Users(usersDoc).Where(u => ActiveAndVisible(u.Record) && Holds(usersDoc, u.Id, positionId)).Select(u => new UserChoice(u.Id, NameOf(u.Record))).ToList();

        /// <summary>The manager picker's choices: every active, visible user not in skip, in file order.</summary>
        public static List<UserChoice> ManagerCandidates(JsValue? usersDoc, IReadOnlyCollection<string> skip) =>
            Users(usersDoc).Where(u => ActiveAndVisible(u.Record) && !skip.Contains(u.Id)).Select(u => new UserChoice(u.Id, NameOf(u.Record))).ToList();
    }
}
