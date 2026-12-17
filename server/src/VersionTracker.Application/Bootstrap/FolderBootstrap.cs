// Folder bootstrap (port of ensureFolders/ensureConfig in js/model/config.js): creates the tool folders and, only when absent, config/settings.json and config/users.json authored by the system actor.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Json;

namespace VersionTracker.Application.Bootstrap
{
    /// <summary>{settings, users, errors}: each status is createDocument's ('created' | 'exists' | 'failed' | 'forbidden').</summary>
    public sealed record EnsureConfigResult(string Settings, string Users, IReadOnlyList<string> Errors)
    {
        /// <summary>{settings, users, errors}.</summary>
        public JsObject ToJs() => Js.Obj(("settings", Settings), ("users", Users), ("errors", Js.StringArray(Errors)));
    }

    /// <summary>Prepares a data folder the way the browser does on first use.</summary>
    public sealed class FolderBootstrap
    {
        private readonly IDocumentStore store;
        private readonly StorageService storage;

        /// <summary>Creates the bootstrapper.</summary>
        public FolderBootstrap(IDocumentStore store, StorageService storage)
        {
            this.store = store;
            this.storage = storage;
        }

        /// <summary>Creates config/, templates/, versions/, archive/, components/ when missing.</summary>
        public async Task EnsureFoldersAsync()
        {
            foreach (string f in ConfigDefaults.Folders) await store.EnsureFolderAsync(f).ConfigureAwait(false);
        }

        /// <summary>Writes settings.json and users.json only when absent (an existing file, even a corrupt one, is never touched).</summary>
        public async Task<EnsureConfigResult> EnsureConfigAsync(string now)
        {
            var errors = new List<string>();
            CreateResult settings = await storage.CreateDocumentAsync(ConfigDefaults.SettingsPath, ConfigDefaults.DefaultSettings(ConfigDefaults.SystemActor, now), null).ConfigureAwait(false);
            if (settings.Status == "failed") errors.Add(ConfigDefaults.SettingsPath + ": " + (string.IsNullOrEmpty(settings.Error) ? "write failed" : settings.Error));
            CreateResult users = await storage.CreateDocumentAsync(ConfigDefaults.UsersPath, ConfigDefaults.EmptyUsers(), null).ConfigureAwait(false);
            if (users.Status == "failed") errors.Add(ConfigDefaults.UsersPath + ": " + (string.IsNullOrEmpty(users.Error) ? "write failed" : users.Error));
            return new EnsureConfigResult(settings.Status, users.Status, errors);
        }
    }
}
