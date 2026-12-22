// delete_component, delete_component_block and delete_component_part: the permanent counterparts of the library's hide tools. The server refuses what templates or versions still use.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools.Components;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Component library delete tools.</summary>
    internal static class ComponentDeleteTools
    {
        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_component", "Delete component", "Permanently delete a component from the library. Refused while a template or an active version lists it (verdict.denied lists them; archived versions are not checked). Needs components.manage.",
                new[] { ComponentBlockTools.IdArg, ("fileRev", Schema.Int("The component file's rev (fileRev) from get_component_definition", 1)) }, new[] { "componentId", "fileRev" }, ComponentAsync),
            DeleteSupport.Tool("delete_component_block", "Delete block", "Permanently delete a block of a component. Refused while active versions hold data in it. Needs components.manage.",
                new[] { ComponentBlockTools.IdArg, ComponentBlockTools.BlockArg, ComponentBlockTools.BlockRevArg }, new[] { "componentId", "blockId", "rev" }, BlockAsync),
            DeleteSupport.Tool("delete_component_part", "Delete component field or column", "Permanently delete one field, column or option of a component block. Refused while active versions hold data in it. Needs components.manage.",
                new[] { ComponentBlockTools.IdArg, ComponentBlockTools.BlockArg, ("partId", Schema.Str("Id of the field, column or option (get_component_definition)")), ComponentBlockTools.BlockRevArg }, new[] { "componentId", "blockId", "partId", "rev" }, PartAsync)
        };

        private static Task<JsObject> ComponentAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            return FileDeleter.DeleteAsync(c, ComponentLibrary.PathOf(id), "Component " + id, c.Args.Int("fileRev", 1));
        }

        private static async Task<JsObject> BlockAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string blockId = c.Args.Id("blockId", "blk");
            int rev = c.Args.Int("rev", 1);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.Block(f, blockId);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = ComponentLibrary.BlockPath(blockId);
                LibraryWriter.CheckRev(session, path, rev, "The block");
                session.Remove(path);
                extras.Set("componentId", id);
                extras.Set("blockId", blockId);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> PartAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string blockId = c.Args.Id("blockId", "blk");
            string partId = c.Args.String("partId");
            int rev = c.Args.Int("rev", 1);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.Block(f, blockId);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = ComponentLibrary.BlockPath(blockId);
                LibraryWriter.CheckRev(session, path, rev, "The block");
                JsObject content = LibraryAccess.StoredContent(session, path);
                var config = (JsObject)Js.DeepClone(Js.Or(content.Get("config"), new JsObject()))!;
                if (!DeleteSupport.RemovePart(config, partId)) throw ToolFailure.NotFound("Block " + blockId + " has no field, column or option " + partId);
                content.Set("config", config);
                LibraryAccess.RequireValid(ComponentBlocks.BlockProblems(content), "block");
                session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("blockId", blockId);
            }).ConfigureAwait(false);
        }
    }
}
