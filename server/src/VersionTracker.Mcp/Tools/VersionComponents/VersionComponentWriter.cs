// The write path shared by the version component tools (docs/MCP_STAGE6B_PLAN.md §3): read the version, the library and the world once, resolve the component as its tab shows it, build the change in an EditSession through VersionWriter, and put the written path with its new rev into the result. The rev the agent gave is compared with the fresh read by the tool itself (FieldAccess.CheckRev), never overwritten.
using System;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>What a component edit works with: the version as read, the library, the component and the people.</summary>
    public sealed record ComponentEdit(string File, JsObject Doc, ComponentIndex Lib, VersionComponent Comp, VersionWorld World);

    /// <summary>Component edit pipeline.</summary>
    public static class VersionComponentWriter
    {
        /// <summary>
        /// Reads the version, the library and the people, resolves the component (kind = "plan" or "form"; not-found, invalid when the tab would not be editable) and runs build(session, extras, edit).
        /// The result carries componentId and, after a save, the new rev of the written path.
        /// </summary>
        public static async Task<JsObject> EditAsync(ToolContext ctx, string file, string cmpId, string kind, Action<EditSession, JsObject, ComponentEdit> build)
        {
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            ComponentIndex lib = await VersionComponentAccess.LibraryAsync(ctx).ConfigureAwait(false);
            VersionComponent comp = VersionComponentAccess.Find(doc, lib, cmpId, kind);
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            var edit = new ComponentEdit(file, doc, lib, comp, world);
            JsObject result = await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                extras.Set("componentId", cmpId);
                build(session, extras, edit);
            }).ConfigureAwait(false);
            if (result.Get("path") is JsString p && FieldAccess.AppliedRev(result, p.Value) is JsValue rev) result.Set("rev", rev);
            return result;
        }
    }
}
