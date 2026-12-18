// What kind of tool file a data path is (port of permissionsRequired.fileKind and permissionsRequiredComponents.libraryFileKind, exact shapes only) and the server's path-case rule: a path whose kind changes when letter case is folded the way Windows folds it is refused before any rule runs.
using System.Text.RegularExpressions;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>File kinds: version | archivedVersion | template | settings | users | permissions | component | environments | unknown.</summary>
    public static class FileKinds
    {
        private const RegexOptions Opt = RegexOptions.CultureInvariant;
        private static readonly Regex ComponentFile = new Regex(@"^components/cmp_[a-z0-9]{8}\.json\z", Opt);
        private static readonly Regex VersionFile = new Regex(@"^versions/[^/]+\.json\z", Opt);
        private static readonly Regex ArchiveFile = new Regex(@"^archive/[0-9]{4}/[^/]+\.json\z", Opt);
        private static readonly Regex TemplateFile = new Regex(@"^templates/[^/]+\.json\z", Opt);

        /// <summary>The environments file of the component library.</summary>
        public const string EnvironmentsPath = "components/environments.json";

        /// <summary>fileKind: the kind of a path by its exact shape (case-sensitive, like the JS).</summary>
        public static string Of(string path)
        {
            if (path == EnvironmentsPath) return "environments";
            if (ComponentFile.IsMatch(path)) return "component";
            if (VersionFile.IsMatch(path)) return "version";
            if (ArchiveFile.IsMatch(path)) return "archivedVersion";
            if (TemplateFile.IsMatch(path)) return "template";
            if (path == "config/settings.json") return "settings";
            if (path == "config/users.json") return "users";
            if (path == "config/permissions.json") return "permissions";
            return "unknown";
        }

        /// <summary>
        /// The path-case rule (docs/SERVER_PLAN.md §9 risk 5, §11). On Windows `config/Settings.json`, `VERSIONS/x.json` or `versions/x.JSON` name the same file as the canonical spelling,
        /// but the JS rules classify paths case-sensitively, so a case variant would escape the rules of its real kind (or the lockout guard). Fail closed: when the kind of the path
        /// differs from the kind of its case-folded form (simple upper-case mapping, as NTFS compares names), the path is refused. Folder and file names must therefore be
        /// written exactly as the tool writes them; differences in letter case inside a free-form file name (versions/A.json vs versions/a.json) do not change the kind and are allowed.
        /// </summary>
        /// <returns>The kind the path would have on a case-insensitive disk when it differs from <see cref="Of"/>; null when the path is fine.</returns>
        public static string? CaseVariantOf(string path)
        {
            string exact = Of(path);
            string folded = OfFolded(path.ToUpperInvariant());
            return folded == exact ? null : folded;
        }

        private static readonly Regex ComponentFileUpper = new Regex(@"^COMPONENTS/CMP_[A-Z0-9]{8}\.JSON\z", Opt);
        private static readonly Regex VersionFileUpper = new Regex(@"^VERSIONS/[^/]+\.JSON\z", Opt);
        private static readonly Regex ArchiveFileUpper = new Regex(@"^ARCHIVE/[0-9]{4}/[^/]+\.JSON\z", Opt);
        private static readonly Regex TemplateFileUpper = new Regex(@"^TEMPLATES/[^/]+\.JSON\z", Opt);

        private static string OfFolded(string upper)
        {
            if (upper == "COMPONENTS/ENVIRONMENTS.JSON") return "environments";
            if (ComponentFileUpper.IsMatch(upper)) return "component";
            if (VersionFileUpper.IsMatch(upper)) return "version";
            if (ArchiveFileUpper.IsMatch(upper)) return "archivedVersion";
            if (TemplateFileUpper.IsMatch(upper)) return "template";
            if (upper == "CONFIG/SETTINGS.JSON") return "settings";
            if (upper == "CONFIG/USERS.JSON") return "users";
            if (upper == "CONFIG/PERMISSIONS.JSON") return "permissions";
            return "unknown";
        }
    }
}
