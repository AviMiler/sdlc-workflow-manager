// Where an item that is about to be permanently deleted is still used (templates, active versions, users, system owners and team leads, position-role mappings): a non-empty answer blocks the deletion. Which hidden things count is per kind (SPEC §5.17): hidden entries of a list, version or settings file do not, a hidden template or system does; archived versions are not scanned.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Schema;
using VersionTracker.Domain.Settings;
using VersionTracker.Domain.Users;

namespace VersionTracker.Application.Authorization
{
    /// <summary>The "in use" rule of permanent deletion: each place is a Hebrew line naming it.</summary>
    public static class UsageScanner
    {
        /// <summary>One path of a request that deletes something other places may use, with where it is used.</summary>
        public sealed record Blocked(string Path, IReadOnlyList<string> Places);

        private sealed record Doc(string File, JsObject? Json);

        /// <summary>The blocked paths of a save (dirty against fresh) or of a whole-file delete (doc); empty when nothing is in use. A file that cannot be read counts as a use (fail closed).</summary>
        public static async Task<List<Blocked>> ScanAsync(AuthorizationRequest req, IAuthorizerIo io)
        {
            var found = new List<Blocked>();
            string kind = FileKinds.Of(req.Path);
            if (req.Op == "delete" && req.Doc is JsObject whole)
            {
                string id = Js.AsString(whole.Get("id")) ?? "";
                if (kind == "template")
                {
                    Add(found, req.Path, (await ReadFolder(io, "versions")).Where(v => v.Json is null || Js.IsString(Get(v.Json.Get("origin"), "templateId"), id)).Select(VersionName));
                }
                else if (kind == "component")
                {
                    var places = (await ReadFolder(io, "templates")).Where(t => t.Json is null || Listed(t.Json, id)).Select(TemplateName).ToList();
                    places.AddRange((await ReadFolder(io, "versions")).Where(v => v.Json is null || Listed(v.Json, id)).Select(VersionName));
                    Add(found, req.Path, places);
                }
                return found;
            }
            if (req.Op != "save" || req.Dirty is null || req.Fresh is null) return found;
            if (kind == "users") await Users(found, req, io);
            else if (kind == "settings") await Settings(found, req, io);
            else if (kind == "component") await ComponentParts(found, req, io);
            else if (kind == "permissions") await PermissionRoles(found, req, io);
            return found;
        }

        private static void Add(List<Blocked> found, string path, IEnumerable<string> places)
        {
            List<string> list = places.Distinct(StringComparer.Ordinal).ToList();
            if (list.Count > 0) found.Add(new Blocked(path, list));
        }

        private static async Task<List<Doc>> ReadFolder(IAuthorizerIo io, string dir)
        {
            IReadOnlyList<DirectoryEntry> list;
            try
            {
                list = await io.ListAsync(dir).ConfigureAwait(false);
            }
            catch (DocumentNotFoundException)
            {
                return new List<Doc>();
            }
            var docs = new List<Doc>();
            foreach (DirectoryEntry f in list.Where(f => f.Kind == "file" && f.Name.EndsWith(".json", StringComparison.OrdinalIgnoreCase)).OrderBy(f => f.Name, StringComparer.Ordinal))
            {
                ReadOutcome r = await io.ReadJsonAsync(dir + "/" + f.Name).ConfigureAwait(false);
                if (r.State != "missing") docs.Add(new Doc(f.Name, r.IsOk ? r.Doc : null));
            }
            return docs;
        }

        /// <summary>A member of a stored file, or null when there is nothing there (a file of any shape is scanned, never trusted).</summary>
        private static JsValue? Get(JsValue? target, string key) => target is JsObject o ? o.Get(key) : null;

        private static string Text(JsValue? v) => Js.AsString(v) ?? "";

        private static string VersionName(Doc d)
        {
            if (d.Json is null) return "קובץ שלא ניתן לקרוא: versions/" + d.File;
            JsValue? meta = d.Json.Get("meta");
            return ("גרסה: " + Text(Get(Get(meta, "name"), "value")) + " " + Text(Get(Get(meta, "versionNumber"), "value"))).Trim();
        }

        private static string TemplateName(Doc d) =>
            d.Json is null ? "קובץ שלא ניתן לקרוא: templates/" + d.File : "תבנית: " + Text(Get(d.Json.Get("def"), "name"));

        private static bool Visible(JsValue? x) => x is JsObject && !Js.Truthy(Get(x, "hidden"));

        private static bool Listed(JsObject doc, string componentId) => Visible(Get(doc.Get("components"), componentId));

        private static IEnumerable<string> Keys(JsValue? v) => v is JsObject o ? o.Keys : Enumerable.Empty<string>();

        private static IEnumerable<JsValue> Items(JsValue? v) => v is JsArray a ? a.Items : Enumerable.Empty<JsValue>();

        /// <summary>True when the text appears as a string anywhere inside content (element metadata such as by and history is not content).</summary>
        private static bool Mentions(JsValue? value, string text)
        {
            if (value is JsString s) return s.Value == text;
            if (value is JsArray a) return a.Items.Any(x => Mentions(x, text));
            return value is JsObject o && o.Keys.Any(k => !ElementModel.MetaKeys.Contains(k) && Mentions(o.Get(k), text));
        }

        /// <summary>A user named in the visible content of a version: team, managers, field values and list rows, side lists, component data.</summary>
        private static bool VersionNames(JsObject v, string userId)
        {
            if (Keys(v.Get("team")).Any(k => k.EndsWith(":" + userId, StringComparison.Ordinal) && Visible(Get(v.Get("team"), k)))) return true;
            if (Visible(Get(v.Get("managers"), userId))) return true;
            bool inFields = Items(v.Get("stages")).Where(st => Visible(Get(st, "def"))).SelectMany(st => Items(Get(st, "items"))).Where(i => Visible(Get(i, "def"))).Any(i =>
            {
                JsValue? value = Get(i, "value");
                JsValue? entries = Get(value, "entries");
                return Mentions(Get(value, "data"), userId) || Keys(entries).Any(k => Visible(Get(entries, k)) && Mentions(Get(Get(entries, k), "data"), userId));
            });
            if (inFields) return true;
            JsValue? lists = v.Get("sideLists");
            if (Keys(lists).Any(l => Visible(Get(lists, l)) && Keys(Get(Get(lists, l), "entries")).Any(r =>
            {
                JsValue? row = Get(Get(Get(lists, l), "entries"), r);
                return Visible(row) && Mentions(Get(row, "data"), userId);
            }))) return true;
            return Keys(v.Get("componentData")).Where(c => Listed(v, c)).Any(c =>
            {
                JsValue? data = Get(v.Get("componentData"), c);
                JsValue? records = Get(data, "records");
                return Mentions(Get(data, "fields"), userId) || Keys(records).Any(r => Visible(Get(records, r)) && Mentions(Get(Get(records, r), "cells"), userId));
            });
        }

        private static async Task Users(List<Blocked> found, AuthorizationRequest req, IAuthorizerIo io)
        {
            List<(string Path, string Id)> gone = req.Dirty!.Keys.Where(k => k.StartsWith("user:", StringComparison.Ordinal) && Js.Truthy(Get(req.Dirty.Get(k), "deleted")))
                .Select(k => (k, k.Substring("user:".Length))).ToList();
            if (gone.Count == 0) return;
            List<Doc> versions = await ReadFolder(io, "versions");
            ReadOutcome settings = await io.ReadJsonAsync("config/settings.json").ConfigureAwait(false);
            foreach ((string path, string id) in gone)
            {
                var places = versions.Where(v => v.Json is null || VersionNames(v.Json, id)).Select(VersionName).ToList();
                if (settings.State != "ok" && settings.State != "missing") places.Add("קובץ שלא ניתן לקרוא: config/settings.json");
                JsValue? products = settings.IsOk ? Get(settings.Doc!.Get("products"), "list") : null;
                foreach ((string map, string label) in new[] { ("owners", "בעלים של המערכת: "), ("leads", "ראש צוות במערכת: ") })
                {
                    JsValue? people = settings.IsOk ? settings.Doc!.Get(map) : null;
                    foreach (string key in Keys(people).Where(k => k.EndsWith(":" + id, StringComparison.Ordinal) && Visible(Get(people, k))))
                    {
                        string productId = key.Substring(0, key.Length - id.Length - 1);
                        JsValue? product = Items(products).FirstOrDefault(p => Js.IsString(Get(p, "id"), productId));
                        if (product is not null) places.Add(label + Text(Get(product, "name")));
                    }
                }
                Add(found, path, places);
            }
        }

        /// <summary>The ids of a list element of settings that an edit drops.</summary>
        private static IEnumerable<string> Dropped(AuthorizationRequest req, string path)
        {
            JsValue? entry = req.Dirty!.Get(path);
            if (entry is null) return Enumerable.Empty<string>();
            List<string> kept = Items(Get(Get(entry, "newContent"), "list")).Select(x => Text(Get(x, "id"))).ToList();
            return Items(Get(req.Fresh!.Get(path), "list")).Select(x => Text(Get(x, "id"))).Where(id => !kept.Contains(id)).ToList();
        }

        private static async Task Settings(List<Blocked> found, AuthorizationRequest req, IAuthorizerIo io)
        {
            List<string> systems = Dropped(req, "products").ToList();
            if (systems.Count > 0)
            {
                List<Doc> versions = await ReadFolder(io, "versions");
                foreach (string id in systems)
                    Add(found, "products", versions.Where(v => v.Json is null || Js.IsString(Get(Get(v.Json.Get("meta"), "productId"), "value"), id)).Select(VersionName));
            }
            foreach (string path in new[] { "positions", "roles" })
            {
                List<string> positions = Dropped(req, path).ToList();
                if (positions.Count == 0) continue;
                List<Doc> templates = await ReadFolder(io, "templates");
                List<Doc> versions = await ReadFolder(io, "versions");
                ReadOutcome users = await io.ReadJsonAsync("config/users.json").ConfigureAwait(false);
                JsValue? map = users.IsOk ? users.Doc!.Get("users") : null;
                foreach (string id in positions)
                {
                    var places = templates.Where(t => t.Json is null || SettingsOps.DocUsesRole(t.Json, id)).Select(TemplateName).ToList();
                    places.AddRange(versions.Where(v => v.Json is null || SettingsOps.DocUsesRole(v.Json, id)).Select(VersionName));
                    places.AddRange(Keys(map).Where(k => Visible(Get(map, k)) && UserRules.PositionsOf(Get(map, k)).Any(p => Js.IsString(p, id))).Select(k => "משתמש: " + Text(Get(Get(map, k), "name"))));
                    if (users.State != "ok" && users.State != "missing") places.Add("קובץ שלא ניתן לקרוא: config/users.json");
                    Add(found, path, places);
                }
            }
        }

        /// <summary>A permission role the save drops is in use while a position still maps to it (as the save leaves the mappings, so dropping both together passes) or a visible user holds it directly.</summary>
        private static async Task PermissionRoles(List<Blocked> found, AuthorizationRequest req, IAuthorizerIo io)
        {
            List<string> roles = Dropped(req, "roles").ToList();
            if (roles.Count == 0) return;
            JsValue? stored = req.Fresh!.Get("positionRoles");
            List<string> positions = Keys(stored).Concat(req.Dirty!.Keys.Where(k => k.StartsWith("positionRole:", StringComparison.Ordinal)).Select(k => k.Substring("positionRole:".Length)))
                .Distinct(StringComparer.Ordinal).ToList();
            JsValue? MappedRoles(string position)
            {
                JsValue? entry = req.Dirty.Get("positionRole:" + position);
                return Get(entry is null ? Get(stored, position) : Get(entry, "newContent"), "roleIds");
            }
            ReadOutcome users = await io.ReadJsonAsync("config/users.json").ConfigureAwait(false);
            ReadOutcome settings = await io.ReadJsonAsync("config/settings.json").ConfigureAwait(false);
            JsValue? map = users.IsOk ? users.Doc!.Get("users") : null;
            JsValue? names = settings.IsOk ? Get(settings.Doc!.Get("positions") ?? settings.Doc!.Get("roles"), "list") : null;
            string PositionName(string id) => Text(Get(Items(names).FirstOrDefault(p => Js.IsString(Get(p, "id"), id)), "name")) is { Length: > 0 } name ? name : id;
            foreach (string id in roles)
            {
                var places = positions.Where(p => Items(MappedRoles(p)).Any(r => Js.IsString(r, id))).Select(p => "תפקיד: " + PositionName(p)).ToList();
                places.AddRange(Keys(map).Where(k => Visible(Get(map, k)) && Items(Get(Get(map, k), "directRoles")).Any(r => Js.IsString(r, id))).Select(k => "משתמש: " + Text(Get(Get(map, k), "name"))));
                if (users.State != "ok" && users.State != "missing") places.Add("קובץ שלא ניתן לקרוא: config/users.json");
                Add(found, "roles", places);
            }
        }

        /// <summary>A part of a component that a save deletes: a whole block, or a field, column or option a block edit drops.</summary>
        private sealed record Part(string Path, string BlockId, string? FieldId, string? ColumnId, string? OptionId);

        private static IEnumerable<string> Ids(JsValue? list) => Items(list).Select(x => Text(Get(x, "id")));

        private static IEnumerable<Part> PartsOf(AuthorizationRequest req)
        {
            foreach (string path in req.Dirty!.Keys.Where(k => k.StartsWith("block:", StringComparison.Ordinal)))
            {
                string blockId = path.Substring("block:".Length);
                JsValue? stored = DocumentPaths.GetAt(req.Fresh!, path);
                if (stored is null) continue;
                JsValue? entry = req.Dirty.Get(path);
                if (Js.Truthy(Get(entry, "deleted"))) { yield return new Part(path, blockId, null, null, null); continue; }
                JsValue? was = Get(stored, "config");
                JsValue? now = Get(Get(entry, "newContent"), "config");
                foreach (string listName in new[] { "fields", "columns" })
                {
                    bool field = listName == "fields";
                    foreach (JsValue part in Items(Get(was, listName)))
                    {
                        string id = Text(Get(part, "id"));
                        JsValue? kept = Items(Get(now, listName)).FirstOrDefault(x => Js.IsString(Get(x, "id"), id));
                        if (kept is null) yield return new Part(path, blockId, field ? id : null, field ? null : id, null);
                        else foreach (string option in Ids(Get(part, "options")).Except(Ids(Get(kept, "options"))))
                            yield return new Part(path, blockId, field ? id : null, field ? null : id, option);
                    }
                }
            }
        }

        private static bool Filled(JsValue? v) => v switch
        {
            null or JsNull => false,
            JsString s => s.Value.Length > 0,
            JsBoolean b => b.Value,
            JsArray a => a.Items.Any(Filled),
            JsObject o => o.Keys.Any(k => Filled(o.Get(k))),
            _ => true
        };

        private static bool HasData(JsObject version, string componentId, Part part)
        {
            if (!Listed(version, componentId)) return false;
            JsValue? data = Get(version.Get("componentData"), componentId);
            JsValue? records = Get(data, "records");
            IEnumerable<JsValue?> rows = Keys(records).Select(r => Get(records, r)).Where(r => Visible(r) && Js.IsString(Get(r, "blockId"), part.BlockId));
            if (part.ColumnId is not null)
                return rows.Select(r => Get(Get(r, "cells"), part.ColumnId)).Any(c => part.OptionId is null ? Filled(c) : Mentions(c, part.OptionId));
            if (part.FieldId is not null)
            {
                JsValue? value = Get(Get(Get(data, "fields"), part.FieldId), "data");
                return part.OptionId is null ? Filled(value) : Mentions(value, part.OptionId);
            }
            return rows.Any();
        }

        private static async Task ComponentParts(List<Blocked> found, AuthorizationRequest req, IAuthorizerIo io)
        {
            List<Part> parts = PartsOf(req).ToList();
            if (parts.Count == 0) return;
            string componentId = Text(req.Fresh!.Get("id"));
            List<Doc> versions = await ReadFolder(io, "versions");
            foreach (IGrouping<string, Part> block in parts.GroupBy(p => p.Path))
            {
                // a whole field group is in use when any of its fields holds a value
                JsValue? stored = DocumentPaths.GetAt(req.Fresh, block.Key);
                List<Part> asked = block.SelectMany(p => p.FieldId is null && p.ColumnId is null
                    ? Ids(Get(Get(stored, "config"), "fields")).Select(f => p with { FieldId = f }).Append(p)
                    : new[] { p }).ToList();
                Add(found, block.Key, versions.Where(v => v.Json is null || asked.Any(p => HasData(v.Json, componentId, p))).Select(VersionName));
            }
        }
    }
}
