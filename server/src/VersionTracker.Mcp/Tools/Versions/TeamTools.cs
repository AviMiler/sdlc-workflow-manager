// assign_team, unassign_team, add_version_manager, remove_version_manager (docs/MCP_STAGE2_PLAN.md §2): the team of a version (team:<position>:<user> elements) and its managers (manager:<user> elements), exactly as the version page's team tab writes them. No rev: each call states a whole state and is judged against the latest file (already in that state = 'unchanged'); the server's authorizer decides permission (manager level; a new assignment also needs a position of the version and an active holder). Locally, as the page only offers them, a person who is not an active, visible holder of the position (or not an active, visible user for a manager) is 'invalid'. Permissions management is not exposed.
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Team;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The team and manager tools.</summary>
    public static class TeamTools
    {
        private const int MaxUsers = 50;
        private static readonly Regex UserIdRe = new Regex(@"^[a-z0-9_]+\z", RegexOptions.CultureInvariant);
        private static readonly JsObject FileProp = Schema.Str("The version file name from list_versions (e.g. prd_a1b2c3d4__4.2.0__ab12.json)");

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("assign_team", "Assign to team", "Put one or more people on a position of a version's team (a position some field of the version uses; each person must be an active, visible user who holds that position, see get_version_create_options / list_users). No rev: already assigned people are reported as unchanged. To assign yourself use your own id from whoami (there is no separate assign-me tool); a user who is not a version manager gets 'forbidden', as on the page. Returns the position's team and the positions still nobody holds.",
                Schema.Object(Schema.Props(new (string, JsObject)[] { ("file", FileProp), ("positionId", Schema.Str("Position id (get_settings positions)")), ("userIds", Js.Obj(("type", "array"), ("items", Js.Obj(("type", "string"))), ("minItems", 1), ("maxItems", MaxUsers), ("description", "User ids to add (usr_xxxxxxxx)"))) }, Schema.WriteCommon()), "file", "positionId", "userIds"), false, false, AssignAsync),
            new ToolSpec("unassign_team", "Remove from team", "Take a person off a position of a version's team (the entry is hidden; delete_team_assignment deletes it). Not on the position = unchanged. Warns when the position is left unstaffed (its fields stay locked until someone is assigned).",
                Schema.Object(Schema.Props(new (string, JsObject)[] { ("file", FileProp), ("positionId", Schema.Str("Position id")), ("userId", Schema.Str("User id to remove")) }, Schema.WriteCommon()), "file", "positionId", "userId"), false, false, UnassignAsync),
            new ToolSpec("add_version_manager", "Add version manager", "Add a manager to a version (any active, visible user). Version managers edit the team and the managers; the system owner is always a manager. Already a manager = unchanged.",
                Schema.Object(Schema.Props(new (string, JsObject)[] { ("file", FileProp), ("userId", Schema.Str("User id to add")) }, Schema.WriteCommon()), "file", "userId"), false, false, AddManagerAsync),
            new ToolSpec("remove_version_manager", "Remove version manager", "Remove a listed manager from a version (the entry is hidden). A system owner cannot be removed (always a manager); not a listed manager = unchanged. Removing the last manager is allowed and warns when no manager or system owner is left.",
                Schema.Object(Schema.Props(new (string, JsObject)[] { ("file", FileProp), ("userId", Schema.Str("User id to remove")) }, Schema.WriteCommon()), "file", "userId"), false, false, RemoveManagerAsync)
        };

        private static string UserId(ToolArgs args, string key)
        {
            string id = args.String(key).Trim();
            return UserIdRe.IsMatch(id) ? id : throw ToolFailure.Invalid("'" + key + "' must be a user id like usr_xxxxxxxx, got '" + id + "'");
        }

        private static string PositionId(ToolArgs args)
        {
            string id = args.String("positionId").Trim();
            return TeamRules.IsPositionId(new JsString(id)) ? id : throw ToolFailure.Invalid("'positionId' must be a position id (lower-case letters, digits, '_'; see get_settings), got '" + id + "'");
        }

        private static List<string> UserIds(ToolArgs args)
        {
            JsArray list = args.Array("userIds");
            if (list.Count < 1 || list.Count > MaxUsers) throw ToolFailure.Invalid("'userIds' needs 1 to " + MaxUsers + " user ids");
            var ids = new List<string>();
            foreach (JsValue v in list.Items)
            {
                string id = v is JsString s ? s.Value.Trim() : "";
                if (!UserIdRe.IsMatch(id)) throw ToolFailure.Invalid("'userIds' must hold user ids like usr_xxxxxxxx");
                if (!ids.Contains(id)) ids.Add(id);
            }
            return ids;
        }

        private static JsObject Names(IEnumerable<string> ids, VersionWorld world) => Js.Obj(ids.Select(i => (i, (JsValue?)new JsString(world.UserName(new JsString(i))))).ToArray());

        private static async Task<JsObject> AssignAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string position = PositionId(ctx.Args);
            List<string> users = UserIds(ctx.Args);
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            return await VersionWriter.EditAsync(ctx, file, (session, extras) =>
            {
                JsObject doc = session.Working;
                IReadOnlyList<string> already = TeamRules.TeamIndexOf(doc).UsersAt(position);
                List<string> added = users.Where(u => !already.Contains(u)).ToList();
                var problems = new JsArray();
                foreach (string u in added)
                {
                    string? why = TeamView.WhyNotOffered(world.UsersDoc, u, position, world);
                    if (why is not null) problems.Add(Js.Obj(("userId", u), ("reason", why)));
                }
                if (problems.Count > 0) throw ToolFailure.Invalid("Cannot assign: only active, visible users who hold the position can be on it. Nothing was written.", Js.Obj(("problems", problems)));
                foreach (string u in added) session.Set("team:" + TeamRules.TeamKey(new JsString(position), new JsString(u)), Js.Obj(("hidden", false)), ctx.Args.Note);
                var warnings = new JsArray();
                if (!TeamRules.PositionsOfDoc(doc).Contains(position)) warnings.Add("No field of this version uses the position " + Js.ToJsString(world.PositionName(position)) + "; the page does not offer it, and the server may refuse the assignment.");
                if (added.Count == 0) extras.Set("message", "Everyone is already on this position.");
                extras.Set("positionId", position);
                extras.Set("assigned", Names(added, world));
                extras.Set("alreadyAssigned", Names(users.Where(u => already.Contains(u)), world));
                extras.Set("team", TeamView.Team(doc, world));
                extras.Set("unstaffedPositions", TeamView.Unstaffed(doc, world));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> UnassignAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string position = PositionId(ctx.Args);
            string user = UserId(ctx.Args, "userId");
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            return await VersionWriter.EditAsync(ctx, file, (session, extras) =>
            {
                JsObject doc = session.Working;
                bool on = TeamRules.TeamIndexOf(doc).UsersAt(position).Contains(user);
                if (on) session.Set("team:" + TeamRules.TeamKey(new JsString(position), new JsString(user)), Js.Obj(("hidden", true)), ctx.Args.Note);
                var warnings = new JsArray();
                TeamIndex staffing = world.StaffingIndex(doc);
                if (on && TeamRules.PositionsOfDoc(doc).Contains(position) && staffing.UsersAt(position).Count == 0)
                    warnings.Add("The position " + Js.ToJsString(world.PositionName(position)) + " is now unstaffed: " + TeamRules.LockedCount(doc, position, staffing) + " field(s) stay locked until someone is assigned.");
                if (!on) extras.Set("message", "The user is not on this position; nothing to remove.");
                extras.Set("positionId", position);
                extras.Set("team", TeamView.Team(doc, world));
                extras.Set("unstaffedPositions", TeamView.Unstaffed(doc, world));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> AddManagerAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string user = UserId(ctx.Args, "userId");
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            return await VersionWriter.EditAsync(ctx, file, (session, extras) =>
            {
                JsObject doc = session.Working;
                bool listed = VersionAccess.ManagersOf(doc).Contains(user);
                if (!listed)
                {
                    string? why = TeamView.WhyNotOffered(world.UsersDoc, user, null, world);
                    if (why is not null) throw ToolFailure.Invalid("Cannot add this manager: " + why + ". Nothing was written.");
                    session.Set("manager:" + user, Js.Obj(("hidden", false)), ctx.Args.Note);
                }
                else extras.Set("message", "The user is already a manager of this version.");
                extras.Set("managers", TeamView.Managers(doc, world));
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> RemoveManagerAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string user = UserId(ctx.Args, "userId");
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            return await VersionWriter.EditAsync(ctx, file, (session, extras) =>
            {
                JsObject doc = session.Working;
                List<string> owners = VersionAccess.OwnersOf(world.Settings, Js.Get(Js.Get(doc.Get("meta"), "productId"), "value"));
                if (owners.Contains(user)) throw ToolFailure.Invalid("The user is an owner of the version's system, who is always a manager and cannot be removed here. Nothing was written.");
                var warnings = new JsArray();
                if (VersionAccess.ManagersOf(doc).Contains(user))
                {
                    session.Set("manager:" + user, Js.Obj(("hidden", true)), ctx.Args.Note);
                    if (VersionAccess.ManagersOf(session.Working).Count == 0 && owners.Count == 0)
                        warnings.Add("The version now has no manager and its system has no owner: only someone with access to all versions can add a manager.");
                }
                else extras.Set("message", "The user is not a listed manager of this version; nothing to remove.");
                extras.Set("managers", TeamView.Managers(session.Working, world));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }
    }
}
