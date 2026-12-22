// What a whole-file operation needs (port of requiredForDocument / createTemplate in the former js/model/permissionsRequired.js): creating a version (createVersion), a template (template.create, a sound risk rule and component list), a library file (components.manage), a config file (permissions.manage) or config/mcp-admin.json (mcp.manage); the archive and restore moves of version files, judged only from the facts the authorizer read from the other copy on disk; and the permanent deletion of a template (template.edit), a library file (components.manage) or a version (its managers, system owners, scope.all).
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>requiredForDocument.</summary>
    public static class RequiredForDocument
    {
        private static readonly string[] FinishedStatuses = { "released", "cancelled" };

        /// <summary>
        /// create: a version (refused when an archive copy has its file name, else createVersion), a template (createTemplate), a library file (createRequirement), a config file
        /// (permissions.manage); write: an archive copy of a finished version identical to the live file is exempt (archive-move); a live file that restores an archived original
        /// needs version.archive in the original's scope (and what a status change needs when the status differs); any other version-file write is forbidden-document;
        /// remove: a live file with an identical archive copy (archive-move) or an archive copy whose live file matches it (restore-move) is exempt, other version files forbidden-document.
        /// delete (permanent): template = template.edit, library file = components.manage, live or archived version = the manager tier of that version.
        /// Anything else is unknown-path.
        /// </summary>
        public static RequiredResult Of(string op, string file, JsValue? doc, Actor? actor, DocumentFacts? facts)
        {
            var res = new RequiredResult();
            string kind = FileKinds.Of(file);
            DocumentFacts f = facts ?? new DocumentFacts();
            void Bad() => res.Refuse(file, "unknown-path");
            if (op == "create")
            {
                if (kind == "version")
                {
                    if (f.ArchiveNameTaken == true) res.Refuse(file, "forbidden-document");
                    else CreateVersionRule.CreateVersion(res, file, doc, actor, f);
                }
                else if (kind == "template") CreateTemplate(res, file, doc);
                else if (kind == "component") ComponentRules.CreateRequirement(res, file, doc);
                else if (kind == "settings" || kind == "users" || kind == "permissions") res.Need(file, new ObjectAlternative("permissions.manage", null));
                else if (kind == "mcpAdmin") res.Need(file, new ObjectAlternative("mcp.manage", null));
                else Bad();
            }
            else if (op == "write") Write(res, file, kind, doc, actor, f);
            else if (op == "remove")
            {
                if (kind == "version" && f.ArchiveCopyEqual == true) res.Exempt.Add(new PathReason(file, "archive-move"));
                else if (kind == "archivedVersion" && f.LiveCopyMatchesArchive == true) res.Exempt.Add(new PathReason(file, "restore-move"));
                else if (kind == "archivedVersion" || kind == "version") res.Refuse(file, "forbidden-document");
                else Bad();
            }
            else if (op == "delete")
            {
                if (kind == "template") res.Need(file, new ObjectAlternative("template.edit", null));
                else if (kind == "component") res.Need(file, new ObjectAlternative("components.manage", null));
                else if (kind == "version" || kind == "archivedVersion") res.Need(file, TierAlternative.Manager(PermissionRules.ScopeOfVersion(doc)));
                else Bad();
            }
            else Bad();
            return res;
        }

        private static void Write(RequiredResult res, string file, string kind, JsValue? doc, Actor? actor, DocumentFacts f)
        {
            // the JS reads doc.meta first (a TypeError for a missing document), then decides by kind
            JsValue? meta = Js.Get(doc, "meta");
            JsValue? status = Js.Truthy(meta) ? Js.Get(meta, "status") : null;
            bool finished = Js.Truthy(meta) && Js.Truthy(status) && JsProps.Includes(FinishedStatuses, Js.Get(status, "value"));
            bool snapOk = !ShapeChecks.Has(doc, "componentSnapshot") || ComponentShapes.SnapshotOk(Js.Get(doc, "componentSnapshot")); // the archive copy may carry the library snapshot, never a malformed one
            if (kind == "archivedVersion" && finished && f.LiveCopyEqual == true && snapOk) res.Exempt.Add(new PathReason(file, "archive-move"));
            else if (kind == "version" && f.ArchiveCopySameId == true && f.ArchiveContentMatches == true && f.LiveExists == false)
            {
                PermissionScope scope = f.ArchiveScope ?? PermissionRules.ScopeOfVersion(doc);
                res.Need(file, new ObjectAlternative("version.archive", scope));
                JsValue? value = Js.Truthy(meta) && Js.Truthy(status) ? Js.Get(status, "value") : null;
                // a restore that changes the status is a status change: it needs what one needs (version.status.set, or version.release and the gate for released)
                if (!Js.StrictEquals(value, f.ArchiveStatus))
                {
                    var newContent = new JsObject();
                    if (value is not null) newContent.Set("value", value);
                    if (doc is JsObject d) RequiredObjects.StatusRequirements(res, file, newContent, scope, d, new JsObject(), actor);
                    else res.Refuse(file, "forbidden-document"); // the server only writes object documents; anything else fails closed
                }
            }
            else if (kind == "archivedVersion" || kind == "version") res.Refuse(file, "forbidden-document");
            else res.Refuse(file, "unknown-path");
        }

        /// <summary>createTemplate: a risk rule the new template carries must be valid, its component list sound (forbidden-content otherwise); then template.create.</summary>
        private static void CreateTemplate(RequiredResult res, string file, JsValue? doc)
        {
            JsValue? rule = Js.IsPlain(doc) && JsProps.Has(doc, "riskRule") ? Js.Get(doc, "riskRule") : null;
            if (rule is not null && !(Js.IsPlain(rule) && RiskRules.IsRiskRule(ElementModel.ContentOf(rule)))) { res.Refuse(file, "forbidden-content"); return; }
            if (!ComponentShapes.TemplateDocOk(doc)) { res.Refuse(file, "forbidden-content"); return; }
            res.Need(file, new ObjectAlternative("template.create", null));
        }
    }
}
