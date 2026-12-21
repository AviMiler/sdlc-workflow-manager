// Permanent deletion of a whole library file (a template or a component): fresh read, the file rev the agent read, then the API's delete (dry_run: checkDelete) with the stamp of the file as read.
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Merge;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Whole-file deletion.</summary>
    internal static class FileDeleter
    {
        internal static async Task<JsObject> DeleteAsync(ToolContext c, string path, string what, int fileRev)
        {
            JsObject doc = await DataReader.ReadRequiredAsync(c.Api, path, what).ConfigureAwait(false);
            if (!(doc.Get("rev") is JsNumber r && r.Value == fileRev))
                throw new ToolFailure("stale", what + " changed since you read it (rev " + fileRev + ", now " + Js.ToJsString(doc.Get("rev")) + "). Read it again and ask the user; nothing was deleted.", Js.Obj(("currentRev", doc.Get("rev"))));
            JsValue answer = await c.Api.CallAsync(c.Args.DryRun ? "checkDelete" : "delete", Js.Obj(("path", path), ("stamp", Deletion.DocStamp(doc)))).ConfigureAwait(false);
            switch (Js.AsString(Js.Get(answer, "status")))
            {
                case "deleted": return Js.Obj(("status", "saved"), ("file", path), ("deleted", true));
                case "ok": return Js.Obj(("status", "dry-run"), ("message", "Nothing was deleted. The server would delete this file."), ("file", path));
                case "conflict": return Js.Obj(("status", "conflict"), ("message", "The file changed meanwhile; nothing was deleted. Read it again and ask the user."), ("file", path));
                case "forbidden": return Js.Obj(("status", "forbidden"), ("message", Js.Get(answer, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(answer, "reason")), ("denied", Js.Get(answer, "denied")))));
                case "missing": return Js.Obj(("status", "not-found"), ("message", what + " no longer exists"));
                default: return Js.Obj(("status", "failed"), ("message", Js.Get(answer, "error") ?? new JsString("Delete failed")));
            }
        }
    }
}
