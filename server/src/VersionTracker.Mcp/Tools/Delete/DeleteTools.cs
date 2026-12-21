// The permanent delete tools in listing order: wherever a tool can hide or remove an item, one of these deletes it for good, under the same permission (the server's authorizer decides, and refuses what is still in use).
using System.Collections.Generic;
using System.Linq;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>All delete tools added beside the hide tools.</summary>
    public static class DeleteTools
    {
        /// <summary>The tools.</summary>
        public static IEnumerable<ToolSpec> All() => TemplateDeleteTools.All().Concat(TeamDeleteTools.All()).Concat(VersionDeleteTools.All()).Concat(NotebookDeleteTools.All()).Concat(SystemDeleteTools.All()).Concat(ComponentDeleteTools.All()).Concat(VersionComponentDeleteTools.All());
    }
}
