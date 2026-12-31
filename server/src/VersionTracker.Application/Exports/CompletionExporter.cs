// The completion export (SPEC §5.9): checks on disk that the version is released, then writes its CSV and PDF into the export folder and the backup folder of the settings, each on its own. The page sends the contents; the folders and names come only from the saved files.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Exports;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Application.Exports
{
    /// <summary>The page content is not the plain report markup (HTTP 400).</summary>
    public sealed class ExportContentException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public ExportContentException(string message) : base(message) { }
    }

    /// <summary>Writes the export files of a released version.</summary>
    public sealed class CompletionExporter
    {
        private const string SettingsPath = "config/settings.json";
        private static readonly (string Kind, string Key)[] Targets = { ("export", "exportFolder"), ("backup", "backupFolder") };

        // The report is printed by a browser on this computer: only static markup may reach it (no scripts, frames, images or redirects).
        private static readonly Regex OtherMarkup = new Regex(@"<(?!/?(?:style|header|section|h1|h2|h3|h4|p|div|span|b|bdi|ul|li|dl|dt|dd|table|thead|tbody|tr|th|td|a)[\s>])", RegexOptions.CultureInvariant);
        private const string PageStart = "<!doctype html><html lang=\"he\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\"></head><body>";

        private readonly StorageService storage;
        private readonly IPdfPrinter printer;
        private readonly IExportFolders folders;
        private readonly TimeZoneInfo zone;

        /// <summary>Creates the exporter for the host's time zone (the release month is local).</summary>
        public CompletionExporter(StorageService storage, IPdfPrinter printer, IExportFolders folders) : this(storage, printer, folders, TimeZoneInfo.Local) { }

        /// <summary>Creates the exporter for a given time zone (tests).</summary>
        public CompletionExporter(StorageService storage, IPdfPrinter printer, IExportFolders folders, TimeZoneInfo zone)
        {
            this.storage = storage;
            this.printer = printer;
            this.folders = folders;
            this.zone = zone;
        }

        /// <summary>
        /// {status:'done', folder:"2026/12/system - 1.0", pdf:{ok, reason?}, targets:[{kind:'export'|'backup', status:'ok'|'not-set'|'invalid'|'data-folder'|'missing'|'denied'|'failed', path, files:[{name, ok, reason?}]}]},
        /// or {status:'version-unreadable'|'settings-unreadable'|'not-released'} with nothing written. A failed PDF still leaves the CSV.
        /// </summary>
        public async Task<JsObject> ExportAsync(string path, string csv, string html)
        {
            if (OtherMarkup.IsMatch(html)) throw new ExportContentException("'html' holds markup that is not part of the report");
            string kind = FileKinds.Of(path);
            ReadOutcome version = kind == "version" || kind == "archivedVersion" ? await storage.ReadJsonAsync(path).ConfigureAwait(false) : ReadOutcome.Missing();
            if (version.State != "ok") return Js.Obj(("status", "version-unreadable"));
            ReadOutcome settings = await storage.ReadJsonAsync(SettingsPath).ConfigureAwait(false);
            if (settings.State != "ok") return Js.Obj(("status", "settings-unreadable"));
            ExportTarget? target = ExportNames.TargetOf(version.Doc!, settings.Doc, zone);
            if (target is null) return Js.Obj(("status", "not-released"));

            var usable = new List<(string Kind, string Path, string Status)>();
            foreach ((string name, string key) in Targets)
            {
                string folder = settings.Doc!.Get(key) is JsString s ? s.Value.Trim() : "";
                usable.Add((name, folder, folder.Length == 0 ? "not-set" : await Task.Run(() => folders.Check(folder)).ConfigureAwait(false)));
            }

            var files = new List<ExportFile> { new ExportFile(target.FileBase + ".csv", new UTF8Encoding(false).GetBytes(csv)) }; // the page's text already starts with the BOM
            JsObject pdf = Js.Obj(("ok", true));
            if (usable.Any(u => u.Status == "ok"))
            {
                try { files.Add(new ExportFile(target.FileBase + ".pdf", await printer.PrintAsync(PageStart + html + "</body></html>").ConfigureAwait(false))); }
                catch (PdfException e) { pdf = Js.Obj(("ok", false), ("reason", e.Reason)); }
            }

            var targets = new JsArray();
            foreach ((string name, string folder, string status) in usable)
            {
                IReadOnlyList<ExportFileResult> written = status == "ok"
                    ? await Task.Run(() => folders.Write(folder, new[] { target.Year, target.Month, target.Folder }, files)).ConfigureAwait(false)
                    : Array.Empty<ExportFileResult>();
                targets.Add(Js.Obj(("kind", name), ("path", folder), ("status", status == "ok" && written.Any(f => !f.Ok) ? "failed" : status),
                    ("files", new JsArray(written.Select(f => (JsValue)Js.Obj(("name", f.Name), ("ok", f.Ok), ("reason", f.Reason is null ? null : new JsString(f.Reason))))))));
            }
            return Js.Obj(("status", "done"), ("folder", target.Year + "/" + target.Month + "/" + target.Folder), ("pdf", pdf), ("targets", targets));
        }
    }
}
