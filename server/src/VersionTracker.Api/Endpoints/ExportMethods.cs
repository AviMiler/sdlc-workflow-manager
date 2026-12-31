// The export API methods (SPEC §5.9): exportVersion (writes the CSV and PDF of a released version; open to every known user, like printing), checkFolder and pickFolder (the settings card; only for who may change the export folders). All need X-VT-User.
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Exports;
using VersionTracker.Application.Identity;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Api.Endpoints
{
    /// <summary>The methods behind the completion export.</summary>
    public sealed class ExportMethods
    {
        private readonly StorageService storage;
        private readonly ActorResolver actors;
        private readonly CompletionExporter exporter;
        private readonly IExportFolders folders;
        private readonly IFolderPicker picker;

        /// <summary>Creates the methods.</summary>
        public ExportMethods(StorageService storage, ActorResolver actors, CompletionExporter exporter, IExportFolders folders, IFolderPicker picker)
        {
            this.storage = storage;
            this.actors = actors;
            this.exporter = exporter;
            this.folders = folders;
            this.picker = picker;
        }

        private async Task<Actor> ActorOf(string method, Caller c) => (await actors.ResolveAsync(new IdentityRequest(c.UserId, true, method, null, null, null)))!;

        /// <summary>{path, csv, html} -> the result of <see cref="CompletionExporter.ExportAsync"/>.</summary>
        public async Task<JsValue> ExportVersion(RequestBody b, Caller c)
        {
            await ActorOf("exportVersion", c);
            return await exporter.ExportAsync(b.RequiredString("path"), b.RequiredString("csv"), b.RequiredString("html"));
        }

        /// <summary>{folder} -> {status:'ok'|'invalid'|'data-folder'|'missing'|'denied'}.</summary>
        public async Task<JsValue> CheckFolder(RequestBody b, Caller c)
        {
            await RequireFolderRight("checkFolder", c);
            string folder = b.RequiredString("folder");
            return Js.Obj(("status", await Task.Run(() => folders.Check(folder))));
        }

        /// <summary>{start?} -> {status:'picked'|'cancelled'|'busy'|'unavailable', folder?}; answers when the user closes the dialog.</summary>
        public async Task<JsValue> PickFolder(RequestBody b, Caller c)
        {
            await RequireFolderRight("pickFolder", c);
            PickResult r = await picker.PickAsync(b.OptionalString("start"));
            return Js.Obj(("status", r.Status), ("folder", r.Folder is null ? null : new JsString(r.Folder)));
        }

        /// <summary>The caller must be allowed to save the export folder setting (the authorizer decides, on a dry-run save).</summary>
        private async Task RequireFolderRight(string method, Caller c)
        {
            Actor actor = await ActorOf(method, c);
            JsObject dirty = Js.Obj(("exportFolder", Js.Obj(("baseRev", JsNull.Instance), ("newContent", ""), ("note", ""))));
            SaveResult r = await storage.CheckSaveAsync("config/settings.json", new SaveRequest(null, dirty, actor, null, null, c.ViaMcp));
            if (r.Status == "forbidden") throw new ForbiddenException(r.Error ?? "Permission denied", new Verdict(false, r.Reason ?? "forbidden", new DeniedItem[0], r.Error ?? ""));
        }
    }
}
