// The tools of stage 6a in listing order (docs/MCP_STAGE6A_PLAN.md, rewritten for the free-form builder in round 2): the component library settings: reads (definition, block types), components, blocks, the lists inside a block (fields, columns, statuses), environments.
using System.Collections.Generic;
using System.Linq;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>All stage 6a tools.</summary>
    public static class ComponentLibraryTools
    {
        /// <summary>The 17 tools: 2 reads and 15 writes.</summary>
        public static IEnumerable<ToolSpec> All() => ComponentReadTools.All().Concat(ComponentTools.All()).Concat(ComponentBlockTools.All()).Concat(ComponentBlockListTools.All()).Concat(EnvironmentTools.All());
    }
}
