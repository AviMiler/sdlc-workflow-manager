// Every version component tool in listing order (stage 6b, rewritten for the free-form builder in round 2): the two reads, then the list, field value and table row writes.
using System.Collections.Generic;
using System.Linq;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The version component tools as one list (registered in Program.AllTools).</summary>
    public static class VersionComponentSet
    {
        /// <summary>The 8 tools.</summary>
        public static IEnumerable<ToolSpec> All() =>
            VersionComponentReadTools.All().Concat(VersionComponentListTools.All()).Concat(ComponentValueTools.All()).Concat(ComponentRowTools.All());
    }
}
