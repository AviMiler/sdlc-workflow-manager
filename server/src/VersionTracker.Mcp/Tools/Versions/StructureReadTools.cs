// get_version_structure (docs/MCP_STAGE4B_PLAN.md §2): the structure tab of a version as the builder shows it with the hidden ones on, with the rev of every element the structure tools take. Display only; the server's authorizer decides every write.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Users;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The structure read tool.</summary>
    public static class StructureReadTools
    {
        /// <summary>The file argument every structure tool takes.</summary>
        internal static readonly (string, JsObject) FileArg = ("file", Schema.Str("The version file name from list_versions (e.g. prd_a1b2c3d4__4.2.0__ab12.json)"));

        /// <summary>The tool.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("get_version_structure", "Version structure", "The structure of one live version as the structure tab shows it (hidden stages and fields included and marked): rules, every stage and field in order with its rev (stage rev, field defRev and accessRev: pass them to the structure tools), type, config, requirement, allowNA, dependencies, performers (\"all\", position ids, or damaged = none valid), whether the field holds a value, who is waiting for staffing, target dates; the positions nobody is assigned to, the fields without valid performers and the structure's current problems. candidatesFor = a stage or field id: also lists what it may depend on (visible, no cycle).",
                Schema.Object(new[] { FileArg, ("candidatesFor", Schema.Str("A stage id (stg_...) or field id (itm_...): list its dependency candidates")) }, "file"), true, false, StructureAsync)
        };

        private static async Task<JsObject> StructureAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string? candidatesFor = ctx.Args.OptionalString("candidatesFor");
            if (candidatesFor is not null && !(IdFactory.IsId(candidatesFor, "stg") || IdFactory.IsId(candidatesFor, "itm"))) throw ToolFailure.Invalid("'candidatesFor' must be a stage id (stg_xxxxxxxx) or a field id (itm_xxxxxxxx)");
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            IReadOnlyDictionary<string, bool> positions = TemplateValidator.PositionsOf(await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false));
            if (candidatesFor is not null && !Js.Truthy(DocumentPaths.FindStage(doc, new JsString(candidatesFor))) && DocumentPaths.FindItem(doc, candidatesFor) is null)
                throw ToolFailure.NotFound("No stage or field " + candidatesFor + " in this version");
            return StructureView.Of(doc, file, positions, candidatesFor, UserRules.ActiveCheck(ctx.Gate.UsersDoc));
        }
    }
}
