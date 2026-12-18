// Tool-folder layout and the documents a fresh folder starts with (port of FOLDERS/FILES in js/model/config.js, defaultSettings in js/model/settings.js, SYSTEM_ACTOR in js/model/defaults.js).
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Domain.Config
{
    /// <summary>Folder layout and default config documents.</summary>
    public static class ConfigDefaults
    {
        /// <summary>The tool folders, in creation order.</summary>
        public static readonly string[] Folders = { "config", "templates", "versions", "archive", "components" };

        /// <summary>config/settings.json</summary>
        public const string SettingsPath = "config/settings.json";

        /// <summary>config/users.json</summary>
        public const string UsersPath = "config/users.json";

        /// <summary>The author of documents the tool creates by itself.</summary>
        public static readonly Actor SystemActor = new Actor("system", "מערכת");

        /// <summary>Days before a released version is archived.</summary>
        public const int DefaultArchiveAfterDays = 30;

        /// <summary>Dashboard refresh interval.</summary>
        public const int DefaultRefreshSeconds = 30;

        /// <summary>A fresh settings document: empty products, tags and roles, 30-day archive, 30s refresh.</summary>
        public static JsObject DefaultSettings(Actor actor, string now) => Js.Obj(
            ("schemaVersion", 1),
            ("products", ElementModel.NewElement(Js.Obj(("list", new JsArray())), actor, now)),
            ("tags", ElementModel.NewElement(Js.Obj(("list", new JsArray())), actor, now)),
            ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray())), actor, now)),
            ("archiveAfterDays", DefaultArchiveAfterDays),
            ("refreshSeconds", DefaultRefreshSeconds));

        /// <summary>A fresh users document: {schemaVersion: 1, users: {}}.</summary>
        public static JsObject EmptyUsers() => Js.Obj(("schemaVersion", SchemaRules.CurrentSchemaVersion), ("users", new JsObject()));
    }
}
