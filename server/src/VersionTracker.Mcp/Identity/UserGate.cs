// Identity gate run before every tool call (docs/MCP_PLAN.md §4): reads config/users.json through the API; only an existing, visible, active user passes (no status = active, an unknown status = pending, as SPEC §5.2א). Anything else is 'not-active' and no further request is sent.
using System.Threading.Tasks;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Users;
using VersionTracker.Mcp.Api;

namespace VersionTracker.Mcp.Identity
{
    /// <summary>The gate's answer. Ok: User is the record ({id, ...element}) and UsersDoc the file read. Not ok: Reason explains.</summary>
    public sealed record GateResult(bool Ok, string Status, JsObject? User, JsObject? UsersDoc, string? Reason);

    /// <summary>Checks that the configured user may act.</summary>
    public sealed class UserGate
    {
        private readonly IApi api;
        private readonly string userId;

        /// <summary>Creates the gate for one user id.</summary>
        public UserGate(IApi api, string userId)
        {
            this.api = api;
            this.userId = userId;
        }

        /// <summary>The configured user id.</summary>
        public string UserId => userId;

        /// <summary>Reads users.json and decides. Throws ApiUnavailableException when the API cannot be reached.</summary>
        public async Task<GateResult> CheckAsync()
        {
            JsValue read = await api.CallAsync("readJson", Js.Obj(("path", ConfigDefaults.UsersPath))).ConfigureAwait(false);
            string state = Js.AsString(Js.Get(read, "state")) ?? "unreadable";
            if (state != "ok") return new GateResult(false, "unknown", null, null, "config/users.json could not be read (" + state + "), so the user cannot be confirmed.");
            var doc = (JsObject)Js.Get(read, "doc")!;
            JsObject? user = PermissionRules.UserRecord(doc, new JsString(userId));
            if (user is null) return new GateResult(false, "unknown", null, doc, "User " + userId + " does not exist in config/users.json. Register in the page first.");
            if (Js.Truthy(user.Get("hidden"))) return new GateResult(false, "hidden", user, doc, "User " + userId + " is removed (hidden).");
            string status = UserRules.StatusOf(user);
            if (status != "active") return new GateResult(false, status, user, doc, "User " + userId + " is " + status + "; only active users can use the MCP server.");
            return new GateResult(true, status, user, doc, null);
        }
    }
}
