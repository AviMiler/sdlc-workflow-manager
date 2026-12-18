// The fail-closed boundary of server phase B1 (docs/SERVER_PLAN.md §11): the requests the JS authorizer would judge with side-list, component-library or archive logic, refused until phase B2 ports those rules. AnyMode = the component paths of a version save (the released/cancelled lock, which JS applies even with enforcement off); Of = everything B2 judges while permissions are enforced or locked.
using System;
using System.Collections.Generic;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Which parts of a request belong to phase B2. Areas: 'side-lists', 'components', 'archive'.</summary>
    public static class PhaseB2Boundary
    {
        /// <summary>Area of side lists (sidelist:&lt;lst&gt; and its rows).</summary>
        public const string SideLists = "side-lists";
        /// <summary>Area of the component library (component:/cmp: paths of versions and templates, components/ files, a template created with a component list).</summary>
        public const string Components = "components";
        /// <summary>Area of whole version files (create, archive and restore moves: they need the archive facts).</summary>
        public const string Archive = "archive";

        /// <summary>
        /// The parts JS judges in every enforcement mode: the component paths of a version save (the lock of released/cancelled versions; refused whatever the version's status,
        /// since the lock itself is phase B2).
        /// </summary>
        public static List<PathReason> AnyMode(string op, string path, JsObject? dirty)
        {
            var out_ = new List<PathReason>();
            if (op != "save" || FileKinds.Of(path) != "version" || dirty is null) return out_;
            foreach (string key in dirty.Keys)
            {
                if (key.StartsWith("component:", StringComparison.Ordinal) || key.StartsWith("cmp:", StringComparison.Ordinal)) out_.Add(new PathReason(key, Components));
            }
            return out_;
        }

        /// <summary>
        /// The B2 parts of a request while permissions are enforced or locked, as (path, area). Op 'save' looks at every dirty path; create/write/remove at the file.
        /// <list type="bullet">
        /// <item>save of a version: dirty paths starting with "component:" or "cmp:" (components, incl. the lock) and parsed side-list paths (side-lists)</item>
        /// <item>save of a template: dirty paths parsed as component (components)</item>
        /// <item>save of components/cmp_*.json or components/environments.json: every dirty path (components)</item>
        /// <item>create of a version (archive: template and archive facts); create of a template whose document has a `components` key, create of a library file (components)</item>
        /// <item>write or remove of a version or an archived version (archive)</item>
        /// </list>
        /// </summary>
        public static List<PathReason> Of(string op, string path, JsObject? dirty, JsValue? doc)
        {
            var out_ = new List<PathReason>();
            string kind = FileKinds.Of(path);
            bool library = kind == "component" || kind == "environments";
            if (op == "save")
            {
                foreach (string key in dirty?.Keys ?? (IReadOnlyList<string>)Array.Empty<string>())
                {
                    string? area = library ? Components : kind == "version" ? VersionPathArea(key) : kind == "template" ? TemplatePathArea(key) : null;
                    if (area is not null) out_.Add(new PathReason(key, area));
                }
                return out_;
            }
            if (op == "create")
            {
                if (kind == "version") out_.Add(new PathReason(path, Archive));
                else if (library || (kind == "template" && JsProps.Has(doc, "components"))) out_.Add(new PathReason(path, Components));
                return out_;
            }
            if ((op == "write" || op == "remove") && (kind == "version" || kind == "archivedVersion")) out_.Add(new PathReason(path, Archive));
            return out_;
        }

        /// <summary>The B2 area of a dirty path in a version file, or null.</summary>
        public static string? VersionPathArea(string key)
        {
            if (key.StartsWith("component:", StringComparison.Ordinal) || key.StartsWith("cmp:", StringComparison.Ordinal)) return Components;
            string? parsed = ParsedKind(key);
            return parsed == "sideList" || parsed == "sideEntry" ? SideLists : null;
        }

        /// <summary>The B2 area of a dirty path in a template file, or null.</summary>
        public static string? TemplatePathArea(string key) => ParsedKind(key) == "component" ? Components : null;

        private static string? ParsedKind(string key)
        {
            try
            {
                return PathGrammar.Parse(key).Kind;
            }
            catch (PathException)
            {
                return null;
            }
        }
    }
}
