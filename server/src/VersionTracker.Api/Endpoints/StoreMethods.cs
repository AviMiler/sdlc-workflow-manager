// The API methods (docs/SERVER_PLAN.md §5): readJson, save, createDocument, writeVerified, remove, delete (permanent), loadDir, list, exists, migrate, initializePermissions, the dry runs checkSave/checkCreate/checkWrite/checkDelete (docs/MCP_PLAN.md §8) and mcpToolCatalog (the Hebrew MCP tool catalog, SPEC §5.16). Each turns a request body + caller (id, and whether it is the MCP server) into a StorageService call (initializePermissions: PermissionsSetup) and returns the JS-shaped result.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Identity;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Mcp;

namespace VersionTracker.Api.Endpoints
{
    /// <summary>Who calls: the X-VT-User id (null when absent) and whether the call came from the MCP server (X-VT-Client: mcp).</summary>
    public sealed record Caller(string? UserId, bool ViaMcp = false);

    /// <summary>The method table behind POST /api/&lt;method&gt;.</summary>
    public sealed class StoreMethods
    {
        private static readonly HashSet<string> Writes = new HashSet<string>(StringComparer.Ordinal) { "save", "createDocument", "writeVerified", "remove", "delete", "migrate", "initializePermissions" };

        private readonly StorageService storage;
        private readonly ActorResolver actors;
        private readonly PermissionsSetup setup;
        private readonly Dictionary<string, Func<RequestBody, Caller, Task<JsValue>>> table;

        /// <summary>Creates the method table.</summary>
        public StoreMethods(StorageService storage, ActorResolver actors, PermissionsSetup setup, ExportMethods exports)
        {
            this.storage = storage;
            this.actors = actors;
            this.setup = setup;
            table = new Dictionary<string, Func<RequestBody, Caller, Task<JsValue>>>(StringComparer.Ordinal)
            {
                ["readJson"] = ReadJson,
                ["save"] = Save,
                ["createDocument"] = CreateDocument,
                ["writeVerified"] = WriteVerified,
                ["remove"] = Remove,
                ["delete"] = Delete,
                ["loadDir"] = LoadDir,
                ["list"] = List,
                ["exists"] = Exists,
                ["migrate"] = Migrate,
                ["initializePermissions"] = InitializePermissions,
                ["checkSave"] = CheckSave,
                ["checkCreate"] = CheckCreate,
                ["checkWrite"] = CheckWrite,
                ["checkDelete"] = CheckDelete,
                ["mcpToolCatalog"] = McpToolCatalogAsync,
                ["exportVersion"] = exports.ExportVersion,
                ["checkFolder"] = exports.CheckFolder,
                ["pickFolder"] = exports.PickFolder
            };
        }

        /// <summary>The method names, in the plan's order.</summary>
        public IEnumerable<string> Names => table.Keys;

        /// <summary>True for a known method.</summary>
        public bool Has(string method) => table.ContainsKey(method);

        /// <summary>True for a method that writes (its calls from the MCP get a log line).</summary>
        public static bool IsWrite(string method) => Writes.Contains(method);

        /// <summary>Runs a method. userId = the X-VT-User header (null when absent); viaMcp = sent with X-VT-Client: mcp.</summary>
        public Task<JsValue> InvokeAsync(string method, RequestBody body, string? userId, bool viaMcp = false) => table[method](body, new Caller(userId, viaMcp));

        private Task<Actor?> ActorFor(string method, string? userId, string? path, JsObject? dirty, string? actorName) =>
            actors.ResolveAsync(new IdentityRequest(userId, Writes.Contains(method), method, path, dirty, actorName));

        private async Task<JsValue> ReadJson(RequestBody b, Caller c) => (await storage.ReadJsonAsync(b.RequiredString("path"))).ToJs();

        private async Task<JsValue> Save(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            JsObject dirty = b.RequiredObject("dirty");
            Actor actor = (await ActorFor("save", c.UserId, path, dirty, b.OptionalString("actorName")))!;
            var req = new SaveRequest(b.Optional("base"), dirty, actor, b.OptionalObject("resolutions"), b.Optional("requireNoteOnOverride"), c.ViaMcp);
            return (await storage.SaveAsync(path, req)).ToJs();
        }

        private async Task<JsValue> CreateDocument(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            JsValue doc = b.Required("doc");
            Actor? actor = await ActorFor("createDocument", c.UserId, path, null, null);
            return (await storage.CreateDocumentAsync(path, doc, actor, c.ViaMcp)).ToJs();
        }

        /// <summary>save without the write; identity as for save (the same caller must be able to save).</summary>
        private async Task<JsValue> CheckSave(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            JsObject dirty = b.RequiredObject("dirty");
            Actor actor = (await ActorFor("save", c.UserId, path, dirty, b.OptionalString("actorName")))!;
            var req = new SaveRequest(b.Optional("base"), dirty, actor, b.OptionalObject("resolutions"), b.Optional("requireNoteOnOverride"), c.ViaMcp);
            return (await storage.CheckSaveAsync(path, req)).ToJs();
        }

        /// <summary>createDocument without the write; identity as for createDocument.</summary>
        private async Task<JsValue> CheckCreate(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            JsValue doc = b.Required("doc");
            Actor? actor = await ActorFor("createDocument", c.UserId, path, null, null);
            return (await storage.CheckCreateAsync(path, doc, actor, c.ViaMcp)).ToJs();
        }

        /// <summary>writeVerified without the write (the restore dry run); identity as for writeVerified.</summary>
        private async Task<JsValue> CheckWrite(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            JsValue doc = b.Required("doc");
            Actor? actor = await ActorFor("writeVerified", c.UserId, path, null, null);
            return (await storage.CheckWriteAsync(path, doc, actor, c.ViaMcp)).ToJs();
        }

        private async Task<JsValue> WriteVerified(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            JsValue doc = b.Required("doc");
            Actor? actor = await ActorFor("writeVerified", c.UserId, path, null, null);
            return (await storage.WriteVerifiedAsync(path, doc, actor, c.ViaMcp)).ToJs();
        }

        private async Task<JsValue> Remove(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            Actor? actor = await ActorFor("remove", c.UserId, path, null, null);
            await storage.RemoveAsync(path, actor, c.ViaMcp);
            return new JsObject();
        }

        private Task<JsValue> Delete(RequestBody b, Caller c) => DeleteOrCheck(b, c, false);

        /// <summary>delete without the removal; identity as for delete.</summary>
        private Task<JsValue> CheckDelete(RequestBody b, Caller c) => DeleteOrCheck(b, c, true);

        private async Task<JsValue> DeleteOrCheck(RequestBody b, Caller c, bool dryRun)
        {
            string path = b.RequiredString("path");
            string stamp = b.RequiredString("stamp");
            Actor? actor = await ActorFor("delete", c.UserId, path, null, null);
            return (await storage.DeleteAsync(path, stamp, actor, c.ViaMcp, dryRun)).ToJs();
        }

        private async Task<JsValue> LoadDir(RequestBody b, Caller c)
        {
            string dir = b.RequiredString("dir");
            JsObject? knownJs = b.OptionalObject("known");
            Dictionary<string, KnownFile>? known = null;
            if (knownJs is not null)
            {
                known = new Dictionary<string, KnownFile>(StringComparer.Ordinal);
                foreach (string file in knownJs.Keys)
                {
                    if (knownJs.Get(file) is not JsArray pair || pair.Count != 2 || pair[0] is not JsNumber token || pair[1] is not JsNumber size)
                        throw new BadRequestException("'known." + file + "' must be [token, size]");
                    known[file] = new KnownFile(token.Value, size.Value);
                }
            }
            return (await storage.LoadDirAsync(dir, known)).ToJs();
        }

        private async Task<JsValue> List(RequestBody b, Caller c) =>
            new JsArray((await storage.ListAsync(b.RequiredString("dir"))).Select(e => (JsValue)e.ToJs()));

        private async Task<JsValue> Exists(RequestBody b, Caller c) => JsBoolean.Of(await storage.ExistsAsync(b.RequiredString("path")));

        private async Task<JsValue> Migrate(RequestBody b, Caller c)
        {
            string path = b.RequiredString("path");
            await ActorFor("migrate", c.UserId, path, null, null);
            return (await storage.MigrateAsync(path)).ToJs();
        }

        /// <summary>The Hebrew catalog of the MCP tools (a read: no identity).</summary>
        private Task<JsValue> McpToolCatalogAsync(RequestBody b, Caller c) => Task.FromResult<JsValue>(McpToolCatalog.ToJs());

        private async Task<JsValue> InitializePermissions(RequestBody b, Caller c)
        {
            Actor actor = (await ActorFor("initializePermissions", c.UserId, null, null, null))!;
            return (await setup.InitializeAsync(actor)).ToJs();
        }
    }
}
