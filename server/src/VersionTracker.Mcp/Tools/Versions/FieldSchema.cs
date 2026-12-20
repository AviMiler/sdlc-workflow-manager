// The input-schema pieces every field-filling tool shares (file, fieldId, rev) and the reading of the two ids.
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>Shared properties of the stage-3 tools.</summary>
    public static class FieldSchema
    {
        /// <summary>The version file name.</summary>
        public static readonly JsObject File = Schema.Str("The version file name from list_versions (e.g. prd_a1b2c3d4__4.2.0__ab12.json)");

        /// <summary>The field id.</summary>
        public static readonly JsObject FieldId = Schema.Str("The field id itm_xxxxxxxx (get_version / get_field)");

        /// <summary>The rev of a value element.</summary>
        public static readonly JsObject ValueRev = Schema.Rev("The field's value rev exactly as get_field / get_version returned it (valueRev); null only when the field has no value element yet. A different rev in the file means someone wrote meanwhile: you get 'conflict' with their value and nothing is written.");

        /// <summary>The rev of one entry (a checklist item, a slot, a row).</summary>
        public static JsObject EntryRev(string what) => Schema.Rev("The rev of " + what + " exactly as get_field returned it; null when it was never written. A different rev in the file means someone wrote meanwhile: you get 'conflict' with their value and nothing is written.");

        /// <summary>file and fieldId.</summary>
        public static (string, JsObject)[] Head => new (string, JsObject)[] { ("file", File), ("fieldId", FieldId) };

        /// <summary>The reading of file and fieldId.</summary>
        public static (string File, string FieldId) Read(ToolContext ctx) => (VersionTools.VersionFile(ctx), ctx.Args.Id("fieldId", "itm"));
    }
}
