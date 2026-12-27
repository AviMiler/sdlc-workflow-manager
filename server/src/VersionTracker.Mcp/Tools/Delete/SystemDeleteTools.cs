// delete_system and delete_system_owner: the permanent counterparts of set_system_hidden and remove_system_owner. The server refuses a system that still has active versions.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Settings;
using VersionTracker.Mcp.Tools.Settings;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>System delete tools.</summary>
    internal static class SystemDeleteTools
    {
        private static readonly (string, JsObject) SystemIdArg = ("systemId", Schema.Str("System id (prd_xxxxxxxx, get_settings systems[].id)"));

        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_system", "Delete system", "Permanently delete a system and its owner entries. Refused while an active version belongs to it (verdict.denied lists them; archived versions are not checked). Needs products.manage.",
                new[] { SystemIdArg, ("rev", Schema.Rev("The systems list's rev from get_settings revs.systems")) }, new[] { "systemId", "rev" }, SystemAsync),
            DeleteSupport.Tool("delete_system_owner", "Delete system owner", "Permanently delete an owner entry of a system (one removed earlier too). No such entry = unchanged. Needs products.manage.",
                new[] { SystemIdArg, ("userId", Schema.Str("User id (usr_xxxxxxxx)")) }, new[] { "systemId", "userId" }, OwnerAsync)
        };

        private static Task<JsObject> SystemAsync(ToolContext c)
        {
            string id = c.Args.Id("systemId", "prd");
            int? rev = c.Args.Rev();
            return SettingsWriter.EditAsync(c, (session, extras) =>
            {
                SettingsChange change = SettingsOps.DeleteProduct(session.Base, id, out List<string> owners);
                if (!change.Ok) throw SettingsWriter.Problem(change, "system", id);
                FieldAccess.CheckRev(session.Base, "products", rev, "The systems list");
                session.Set("products", change.Content, c.Args.Note);
                foreach (string path in owners) session.Remove(path);
                extras.Set("systemId", id);
            });
        }

        private static Task<JsObject> OwnerAsync(ToolContext c)
        {
            string systemId = c.Args.Id("systemId", "prd");
            string userId = c.Args.Id("userId", "usr");
            string path = SettingsOps.OwnerPath(systemId, userId);
            return SettingsWriter.EditAsync(c, (session, extras) =>
            {
                extras.Set("systemId", systemId);
                extras.Set("userId", userId);
                if (DocumentPaths.GetAt(session.Base, path) is not JsObject) { extras.Set("message", "The user has no owner entry for this system; nothing to delete."); return; }
                session.Remove(path);
            });
        }
    }
}
