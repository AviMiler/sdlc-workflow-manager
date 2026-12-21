// The explicit "set up permissions" action (port of initialize in the former js/model/authorize.js): creates config/permissions.json (seeded, enforcement off) through the authorized create, then upgrades settings.json and users.json to their newest schemaVersion. Safe to run again.
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Application.Time;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;

namespace VersionTracker.Application.Authorization
{
    /// <summary>
    /// {permissions:'created'|'exists'|'failed'|'forbidden', settings, users}; settings/users: migrated | current | missing | corrupt | failed | skipped (skipped when the permissions file
    /// could not be created).
    /// </summary>
    public sealed record InitializeResult(string Permissions, string Settings, string Users)
    {
        /// <summary>{permissions, settings, users}.</summary>
        public JsObject ToJs() => Js.Obj(("permissions", Permissions), ("settings", Settings), ("users", Users));
    }

    /// <summary>initializePermissions.</summary>
    public sealed class PermissionsSetup
    {
        private const string PermsPath = "config/permissions.json";
        private readonly StorageService storage;
        private readonly IClock clock;

        /// <summary>Creates the action over the storage service (whose authorizer judges the create).</summary>
        public PermissionsSetup(StorageService storage, IClock clock)
        {
            this.storage = storage;
            this.clock = clock;
        }

        /// <summary>Runs the action as `actor`, stamped now.</summary>
        public Task<InitializeResult> InitializeAsync(Actor actor) => InitializeAsync(actor, clock.NowIso());

        /// <summary>Runs the action as `actor`, stamped `now` (ISO). Nothing is upgraded when the permissions file could not be created (failed or forbidden).</summary>
        public async Task<InitializeResult> InitializeAsync(Actor actor, string now)
        {
            CreateResult created = await storage.CreateDocumentAsync(PermsPath, PermissionCatalog.SeedPermissions(actor, now), actor).ConfigureAwait(false);
            if (created.Status == "failed" || created.Status == "forbidden") return new InitializeResult(created.Status, "skipped", "skipped");
            MigrateResult settings = await storage.MigrateAsync("config/settings.json").ConfigureAwait(false);
            MigrateResult users = await storage.MigrateAsync("config/users.json").ConfigureAwait(false);
            return new InitializeResult(created.Status, settings.Status, users.Status);
        }
    }
}
