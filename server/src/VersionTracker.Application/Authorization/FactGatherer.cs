// The IO side of the archive, restore and new-version rules (port of gatherFacts in the former js/model/authorize.js): reads the other copy of a version on disk (and the template a new version names, and the archive folders) so a whole-file operation is judged by what is stored, never by what the caller hands in.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Archiving;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Application.Authorization
{
    /// <summary>gatherFacts.</summary>
    public static class FactGatherer
    {
        private static readonly Regex TemplateId = new Regex(@"^[A-Za-z0-9_-]+\z", RegexOptions.CultureInvariant);

        /// <summary>
        /// The facts of op on path: remove live (an identical archive copy at archive/&lt;year of meta.status.at&gt;/), remove archive copy (the live file matches it except meta.status),
        /// create live (the template exists, is visible, and its stages/fields/defs/component list; whether any archive folder already holds this file name), write archive copy (the live
        /// file equals the document), write live (an archived original with this id: its scope, status and whether the document equals it except meta.status; whether a live file exists).
        /// A failed read or listing leaves the fact as far as it got (false or unset): the operation is refused. `zone` = the host time zone (the JS archive path uses local time).
        /// </summary>
        public static async Task<DocumentFacts> GatherAsync(string op, string path, JsValue? doc, IAuthorizerIo io, TimeZoneInfo zone)
        {
            string kind = FileKinds.Of(path);
            string file = path.Split('/').Last();
            var facts = new DocumentFacts();
            try
            {
                if (op == "remove" && kind == "version" && HasStatus(doc))
                {
                    string? copyPath = ArchiveCopies.ArchivePathFor(file, doc, zone);
                    ReadOutcome? copy = copyPath is null ? null : await io.ReadJsonAsync(copyPath).ConfigureAwait(false);
                    facts.ArchiveCopyEqual = copy is not null && copy.State == "ok" && ArchiveCopies.SameVersion(copy.Doc, doc);
                }
                else if (op == "remove" && kind == "archivedVersion")
                {
                    ReadOutcome live = await io.ReadJsonAsync("versions/" + file).ConfigureAwait(false);
                    facts.LiveCopyMatchesArchive = live.State == "ok" && Js.Truthy(doc) && ArchiveCopies.EqualExceptStatus(doc, live.Doc);
                }
                else if (op == "create" && kind == "version") await CreateFacts(facts, file, doc, io).ConfigureAwait(false);
                else if (op == "write" && kind == "archivedVersion")
                {
                    ReadOutcome live = await io.ReadJsonAsync("versions/" + file).ConfigureAwait(false);
                    facts.LiveCopyEqual = live.State == "ok" && ArchiveCopies.SameVersion(live.Doc, doc);
                }
                else if (op == "write" && kind == "version") await RestoreFacts(facts, path, file, doc, io).ConfigureAwait(false);
            }
            catch (Exception)
            {
                // a listing/read failure leaves the fact false: the operation is refused
            }
            return facts;
        }

        /// <summary>doc &amp;&amp; doc.meta &amp;&amp; doc.meta.status.</summary>
        private static bool HasStatus(JsValue? doc)
        {
            if (!Js.Truthy(doc)) return false;
            JsValue? meta = Js.Get(doc, "meta");
            return Js.Truthy(meta) && Js.Truthy(Js.Get(meta, "status"));
        }

        private static async Task CreateFacts(DocumentFacts facts, string file, JsValue? doc, IAuthorizerIo io)
        {
            facts.TemplateExists = false; // fail closed: only a readable, matching, visible template clears it
            JsValue? origin = Js.Truthy(doc) ? Js.Get(doc, "origin") : null;
            JsValue? templateId = Js.Truthy(origin) ? Js.Get(origin, "templateId") : null;
            string id = templateId is JsString s ? s.Value : "";
            if (TemplateId.IsMatch(id))
            {
                ReadOutcome tpl = await io.ReadJsonAsync("templates/" + id + ".json").ConfigureAwait(false);
                JsValue? def = tpl.State == "ok" ? tpl.Doc!.Get("def") : null;
                facts.TemplateExists = tpl.State == "ok" && Js.IsString(tpl.Doc!.Get("id"), id) && Js.Truthy(def) && !Js.Truthy(Js.Get(def, "hidden"));
                if (facts.TemplateExists == true) facts.TemplatePerformers = CreateVersionRule.TemplateFactsOf(tpl.Doc!);
            }
            facts.ArchiveNameTaken = true; // fail closed: only a complete scan clears it (a listing error leaves it true)
            IReadOnlyList<DirectoryEntry> dirs;
            try
            {
                dirs = await io.ListAsync("archive").ConfigureAwait(false);
            }
            catch (DocumentNotFoundException)
            {
                dirs = Array.Empty<DirectoryEntry>();
            }
            bool taken = false;
            foreach (DirectoryEntry d in dirs.Where(x => x.Kind == "directory"))
            {
                if ((await io.ReadJsonAsync("archive/" + d.Name + "/" + file).ConfigureAwait(false)).State != "missing") { taken = true; break; }
            }
            facts.ArchiveNameTaken = taken;
        }

        private static async Task RestoreFacts(DocumentFacts facts, string path, string file, JsValue? doc, IAuthorizerIo io)
        {
            facts.ArchiveCopySameId = false;
            facts.ArchiveContentMatches = false;
            facts.LiveExists = (await io.ReadJsonAsync(path).ConfigureAwait(false)).State != "missing";
            IEnumerable<DirectoryEntry> dirs = (await io.ListAsync("archive").ConfigureAwait(false)).Where(d => d.Kind == "directory");
            foreach (DirectoryEntry d in dirs)
            {
                ReadOutcome copy = await io.ReadJsonAsync("archive/" + d.Name + "/" + file).ConfigureAwait(false);
                if (copy.State == "ok" && Js.Truthy(doc) && Js.StrictEquals(copy.Doc!.Get("id"), Js.Get(doc, "id")))
                {
                    facts.ArchiveCopySameId = true;
                    facts.ArchiveScope = PermissionRules.ScopeOfVersion(copy.Doc);
                    facts.ArchiveContentMatches = ArchiveCopies.EqualExceptStatus(copy.Doc, doc);
                    JsValue? meta = copy.Doc.Get("meta");
                    JsValue? status = Js.Truthy(meta) ? Js.Get(meta, "status") : null;
                    facts.ArchiveStatus = Js.Truthy(status) ? Js.Get(status, "value") : null;
                    break;
                }
            }
        }
    }
}
