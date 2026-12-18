// What a whole-file operation needs (port of requiredForDocument / createTemplate in js/model/permissionsRequired.js) for the files phase B1 judges: templates and config files. Version files (create, archive/restore moves) and library files are listed as NotImplemented (phase B2).
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>requiredForDocument.</summary>
    public static class RequiredForDocument
    {
        /// <summary>
        /// create: a template needs template.create (a risk rule it carries must be valid; a component list is phase B2); a config file needs permissions.manage; a version or
        /// library file is phase B2. write/remove: a version or archived version is phase B2 (archive facts); anything else is unknown-path. Any other op: unknown-path.
        /// </summary>
        public static RequiredResult Of(string op, string file, JsValue? doc)
        {
            var res = new RequiredResult();
            string kind = FileKinds.Of(file);
            void Bad() => res.Refuse(file, "unknown-path");
            bool versionFile = kind == "version" || kind == "archivedVersion";
            if (op == "create")
            {
                if (kind == "version") res.NotImplemented.Add(new PathReason(file, PhaseB2Boundary.Archive));
                else if (kind == "template") CreateTemplate(res, file, doc);
                else if (kind == "component" || kind == "environments") res.NotImplemented.Add(new PathReason(file, PhaseB2Boundary.Components));
                else if (kind == "settings" || kind == "users" || kind == "permissions") res.Need(file, new ObjectAlternative("permissions.manage", null));
                else Bad();
            }
            else if (op == "write")
            {
                // the JS reads doc.meta.status first (a TypeError for a missing document), then decides by kind
                JsValue? meta = Js.Get(doc, "meta");
                if (Js.Truthy(meta)) Js.Get(meta, "status");
                if (versionFile) res.NotImplemented.Add(new PathReason(file, PhaseB2Boundary.Archive));
                else Bad();
            }
            else if (op == "remove")
            {
                if (versionFile) res.NotImplemented.Add(new PathReason(file, PhaseB2Boundary.Archive));
                else Bad();
            }
            else Bad();
            return res;
        }

        /// <summary>createTemplate: a risk rule the new template carries must be valid; a `components` key is phase B2; else template.create.</summary>
        private static void CreateTemplate(RequiredResult res, string file, JsValue? doc)
        {
            JsValue? rule = Js.IsPlain(doc) && JsProps.Has(doc, "riskRule") ? Js.Get(doc, "riskRule") : null;
            if (rule is not null && !(Js.IsPlain(rule) && RiskRules.IsRiskRule(ElementModel.ContentOf(rule)))) { res.Refuse(file, "forbidden-content"); return; }
            if (JsProps.Has(doc, "components")) { res.NotImplemented.Add(new PathReason(file, PhaseB2Boundary.Components)); return; }
            res.Need(file, new ObjectAlternative("template.create", null));
        }
    }
}
