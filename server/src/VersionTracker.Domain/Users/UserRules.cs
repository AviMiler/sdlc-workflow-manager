// User record rules the permissions need (port of statusOf / positionsOf in js/model/users.js); the registration and display helpers of users.js are UI-only and not ported.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Users
{
    /// <summary>Reading a user record of config/users.json.</summary>
    public static class UserRules
    {
        /// <summary>statusOf: 'active' | 'pending' | 'provisioned' | 'rejected'. A missing status is active; an unknown value fails closed as pending.</summary>
        public static string StatusOf(JsValue? user)
        {
            JsValue? s = Js.And(user, () => Js.Get(user, "status"));
            if (s is null || s is JsNull || Js.IsString(s, "active")) return "active";
            if (Js.IsString(s, "provisioned")) return "provisioned";
            return Js.IsString(s, "rejected") ? "rejected" : "pending";
        }

        /// <summary>activeCheck: false for a listed user who is hidden or not active (their positions are unstaffed); an id that is not listed is not judged; null when there is no user data.</summary>
        public static System.Func<string, bool>? ActiveCheck(JsValue? usersDoc)
        {
            if (!Js.Truthy(usersDoc) || Js.Get(usersDoc, "users") is not JsObject users) return null;
            return id => users.Get(id) is not JsObject rec || (!Js.Truthy(rec.Get("hidden")) && StatusOf(rec) == "active");
        }

        /// <summary>positionsOf: the `positions` array, else the legacy `roles` array, else empty (a copy; the elements are whatever the file holds).</summary>
        public static List<JsValue> PositionsOf(JsValue? user)
        {
            if (!Js.Truthy(user)) return new List<JsValue>();
            if (Js.Get(user, "positions") is JsArray p) return p.Items.ToList();
            if (Js.Get(user, "roles") is JsArray r) return r.Items.ToList();
            return new List<JsValue>();
        }
    }
}
