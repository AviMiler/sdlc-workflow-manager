// The tools of stage 6a in listing order (docs/MCP_STAGE6A_PLAN.md): the component library settings: reads (definition, kinds), components, plan statuses and sections, general-info extra fields, environments.
using System.Collections.Generic;
using System.Linq;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>All stage 6a tools.</summary>
    public static class ComponentLibraryTools
    {
        /// <summary>The 19 tools: 2 reads and 17 writes.</summary>
        public static IEnumerable<ToolSpec> All() => ComponentReadTools.All().Concat(ComponentTools.All()).Concat(ComponentPlanTools.All()).Concat(ComponentFieldTools.All()).Concat(EnvironmentTools.All());
    }
}
