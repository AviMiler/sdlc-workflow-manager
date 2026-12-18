// Component library requirement rules (port of the requirement half of js/model/permissionsRequiredComponents.js): a version's component paths (member-or-manager tier, like side lists), a template's list (template.edit), library file saves and creations (components.manage), and the released/cancelled lock that holds in every enforcement mode.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Same behaviour as the requirement functions of js/model/permissionsRequiredComponents.js.</summary>
    public static class ComponentRules
    {
        private static readonly Regex ComponentPath = new Regex(@"^components/(cmp_[a-z0-9]{8})\.json\z", RegexOptions.CultureInvariant);

        /// <summary>The cmp_ id a component file path names, or null for any other path.</summary>
        public static string? ComponentIdOf(string file)
        {
            Match m = ComponentPath.Match(file);
            return m.Success ? m.Groups[1].Value : null;
        }

        /// <summary>
        /// versionRequirement: `component:&lt;cmp&gt;`, `cmp:&lt;cmp&gt;.rec:&lt;rec&gt;`, `cmp:&lt;cmp&gt;.field:&lt;fld&gt;` or `cmp:&lt;cmp&gt;.field:&lt;fld&gt;.entries.&lt;row&gt;` of a version: the member-or-manager tier on the
        /// STORED team, after the content check. A record or value needs its component on the version's list (stored, or added in this very save).
        /// </summary>
        public static void VersionRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsObject fresh, JsObject dirty, PermissionScope? scope, TeamIndex? team)
        {
            JsValue? c = Js.Get(entry, "newContent");
            if (p.Kind == "component")
            {
                if (!ComponentShapes.EntryOk(c)) { res.Refuse(path, "forbidden-content"); return; }
            }
            else
            {
                string listPath = "component:" + p.ComponentId;
                bool listed = VersionComponents.IsListed(fresh, p.ComponentId!) || (dirty.Has(listPath) && ComponentShapes.EntryOk(Js.Get(dirty.Get(listPath), "newContent")));
                if (!listed) { res.Refuse(path, "unknown-path"); return; }
                bool ok = p.Kind == "cmpRecord" ? ComponentShapes.RecordOk(c, DocumentPaths.GetAt(fresh, path)) : p.Kind == "cmpField" ? ComponentShapes.FieldValueOk(c) : ComponentShapes.FieldRowOk(c);
                if (!ok) { res.Refuse(path, "forbidden-content"); return; }
            }
            res.Need(path, SideListRules.MemberOrManager(scope, team));
        }

        /// <summary>templateRequirement: a template's list entry (`component:&lt;cmp&gt;`): exactly {order, hidden}; template.edit.</summary>
        public static void TemplateRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry)
        {
            if (p.Kind != "component" || !ComponentShapes.EntryOk(Js.Get(entry, "newContent"))) { res.Refuse(path, p.Kind == "component" ? "forbidden-content" : "unknown-path"); return; }
            res.Need(path, new ObjectAlternative("template.edit", null));
        }

        /// <summary>libraryRequirement: a save of a component file (def, section:&lt;sec&gt;, field:&lt;fld&gt; of a form, statuses) or of the environments file (env:&lt;env&gt;): components.manage, after the content check.</summary>
        public static void LibraryRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsObject fresh, string kind)
        {
            JsValue? c = Js.Get(entry, "newContent");
            JsValue? stored = DocumentPaths.GetAt(fresh, path);
            bool? ok;
            if (kind == "environments") ok = p.Kind == "env" ? ComponentShapes.EnvOk(c) : (bool?)null;
            else if (p.Kind == "templateDef") ok = ComponentShapes.DefOk(c, stored);
            else if (p.Kind == "section") ok = ComponentShapes.SectionOk(c, stored);
            else if (p.Kind == "field") ok = fresh.Get("def") is JsObject def && Js.IsString(def.Get("kind"), "form") && ComponentShapes.FieldOk(c, stored);
            else if (p.Kind == "list" && p.Name == "statuses") ok = ComponentShapes.StatusesOk(c, stored);
            else ok = null;
            if (ok is null) { res.Refuse(path, "unknown-path"); return; }
            if (ok == false) { res.Refuse(path, "forbidden-content"); return; }
            res.Need(path, new ObjectAlternative("components.manage", null));
        }

        /// <summary>lockedPaths: in a released or cancelled version (as stored) every dirty path starting with "component:" or "cmp:" (applied before anything else, also with enforcement off).</summary>
        public static List<string> LockedPaths(JsObject? dirty, JsValue? fresh)
        {
            if (!VersionComponents.IsLocked(fresh)) return new List<string>();
            return (dirty?.Keys ?? (IReadOnlyList<string>)Array.Empty<string>()).Where(k => k.StartsWith("component:", StringComparison.Ordinal) || k.StartsWith("cmp:", StringComparison.Ordinal)).ToList();
        }

        /// <summary>createRequirement: a new library file needs components.manage when sound (forbidden-content otherwise).</summary>
        public static void CreateRequirement(RequiredResult res, string file, JsValue? doc)
        {
            string kind = FileKinds.Of(file);
            bool ok = kind == "environments" ? ComponentShapes.EnvironmentsDocOk(doc) : kind == "component" && ComponentShapes.ComponentDocOk(doc, file);
            if (!ok) { res.Refuse(file, "forbidden-content"); return; }
            res.Need(file, new ObjectAlternative("components.manage", null));
        }
    }
}
