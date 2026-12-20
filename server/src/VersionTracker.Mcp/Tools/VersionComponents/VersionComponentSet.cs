// Every version component tool in listing order (stage 6b): the four reads, then the list, plan record, plan copy and general-info writes.
using System.Collections.Generic;
using System.Linq;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The version component tools as one list (registered in Program.AllTools).</summary>
    public static class VersionComponentSet
    {
        /// <summary>The 15 tools.</summary>
        public static IEnumerable<ToolSpec> All() =>
            VersionComponentReadTools.All().Concat(VersionComponentListTools.All()).Concat(PlanRecordTools.All()).Concat(PlanCopyTools.All()).Concat(FormFieldTools.All());
    }
}
