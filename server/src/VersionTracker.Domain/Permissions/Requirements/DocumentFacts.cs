// What the other copy of a version on disk says (the `facts` of requiredForDocument in the former js/model/permissionsRequired.js), computed by the authorizer and never taken from the caller: archive and restore moves, and the template a new version names.
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>
    /// The facts of a whole-file operation. A flag is true / false only when the JS fact is exactly that boolean; null = absent or any other value (the JS compares with === true / === false).
    /// </summary>
    public sealed class DocumentFacts
    {
        /// <summary>remove live: an identical archive copy exists (the snapshot aside).</summary>
        public bool? ArchiveCopyEqual { get; set; }
        /// <summary>remove archive copy: the live file equals the document except meta.status (the snapshot aside).</summary>
        public bool? LiveCopyMatchesArchive { get; set; }
        /// <summary>create live: the template the version names exists, matches its id and is not hidden.</summary>
        public bool? TemplateExists { get; set; }
        /// <summary>create live: the template's stages, fields (performers), defs and visible component list (createVersion reads its JS shape: {stages, items, stageDefs, itemDefs, components}).</summary>
        public JsValue? TemplatePerformers { get; set; }
        /// <summary>create live: an archive copy already has this file name.</summary>
        public bool? ArchiveNameTaken { get; set; }
        /// <summary>write archive copy: the live file equals the document (the snapshot aside).</summary>
        public bool? LiveCopyEqual { get; set; }
        /// <summary>write live (restore): an archived original with this id exists.</summary>
        public bool? ArchiveCopySameId { get; set; }
        /// <summary>write live (restore): the document equals that original except meta.status.</summary>
        public bool? ArchiveContentMatches { get; set; }
        /// <summary>write live (restore): a live file already exists at the path (never overwritten).</summary>
        public bool? LiveExists { get; set; }
        /// <summary>write live (restore): the trusted scope of the archived original (null = falsy: the document's own scope is used).</summary>
        public PermissionScope? ArchiveScope { get; set; }
        /// <summary>write live (restore): the archived original's meta.status.value (null = undefined).</summary>
        public JsValue? ArchiveStatus { get; set; }

        /// <summary>A JS fact value as a flag: true / false for those booleans, null otherwise.</summary>
        public static bool? Flag(JsValue? v) => v is JsBoolean b ? b.Value : (bool?)null;
    }
}
