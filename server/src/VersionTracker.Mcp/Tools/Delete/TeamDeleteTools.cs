// delete_team_assignment and delete_version_manager: the permanent counterparts of unassign_team and remove_version_manager (no rev: judged against the latest file, as those are).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Team;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Team delete tools.</summary>
    internal static class TeamDeleteTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) UserArg = ("userId", Schema.Str("User id (usr_xxxxxxxx)"));

        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_team_assignment", "Delete team assignment", "Permanently delete a person's entry on a position of a version's team (an entry removed earlier too). No such entry = unchanged.",
                new[] { FileArg, ("positionId", Schema.Str("Position id")), UserArg }, new[] { "file", "positionId", "userId" }, TeamAsync),
            DeleteSupport.Tool("delete_version_manager", "Delete version manager", "Permanently delete a listed manager entry of a version (one removed earlier too). A system owner is always a manager and cannot be deleted here. No such entry = unchanged.",
                new[] { FileArg, UserArg }, new[] { "file", "userId" }, ManagerAsync)
        };

        private static Task<JsObject> Delete(ToolContext c, string file, string path, string none) =>
            VersionWriter.EditAsync(c, file, (session, extras) =>
            {
                if (DocumentPaths.GetAt(session.Base, path) is not JsObject) { extras.Set("message", none); return; }
                session.Remove(path);
                extras.Set("path", path);
            });

        private static Task<JsObject> TeamAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string position = c.Args.String("positionId").Trim();
            if (!TeamRules.IsPositionId(new JsString(position))) throw ToolFailure.Invalid("'positionId' must be a position id (see get_settings)");
            string user = c.Args.Id("userId", "usr");
            return Delete(c, file, "team:" + TeamRules.TeamKey(new JsString(position), new JsString(user)), "The user has no entry on this position; nothing to delete.");
        }

        private static async Task<JsObject> ManagerAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string user = c.Args.Id("userId", "usr");
            VersionWorld world = await VersionWorld.LoadBasicAsync(c).ConfigureAwait(false);
            JsObject doc = await VersionWriter.ReadAsync(c, file).ConfigureAwait(false);
            if (VersionAccess.OwnersOf(world.Settings, Js.Get(Js.Get(doc.Get("meta"), "productId"), "value")).Contains(user))
                throw ToolFailure.Invalid("The user is an owner of the version's system, who is always a manager and cannot be removed here. Nothing was written.");
            return await Delete(c, file, "manager:" + user, "The user has no manager entry in this version; nothing to delete.").ConfigureAwait(false);
        }
    }
}
