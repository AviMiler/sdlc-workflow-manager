// Settings list and parameter rules (port of js/model/settings.js): add / rename / hide systems, tags (also delete) and positions (team roles; also the guarded delete with its reference counts), the owner element content, and the archive / refresh parameters with their validation.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Users;

namespace VersionTracker.Domain.Settings
{
    /// <summary>The answer of a list edit: Ok with the new element content (and the new id for an add), or the page's error code ('name', 'duplicate', 'unknown', 'id', 'in_use').</summary>
    public sealed record SettingsChange(bool Ok, string? Error, string? Id, JsObject? Content)
    {
        /// <summary>{ok, id?, content?, error?} like the JS result object.</summary>
        public JsObject ToJs()
        {
            JsObject o = Js.Obj(("ok", Ok));
            if (Id is not null) o.Set("id", Id);
            if (Content is not null) o.Set("content", Content);
            if (Error is not null) o.Set("error", Error);
            return o;
        }
    }

    /// <summary>What still references a position: users holding it, templates and active versions whose visible fields name it (or, in a version, whose team has someone in it).</summary>
    public sealed record RoleUsage(int Users, int Templates, int Versions)
    {
        /// <summary>True when anything references the position.</summary>
        public bool InUse => Users > 0 || Templates > 0 || Versions > 0;

        /// <summary>{users, templates, versions}.</summary>
        public JsObject ToJs() => Js.Obj(("users", Users), ("templates", Templates), ("versions", Versions));
    }

    /// <summary>Same behaviour as the list and parameter functions of js/model/settings.js.</summary>
    public static class SettingsOps
    {
        /// <summary>The smallest refresh interval (seconds).</summary>
        public const int MinRefreshSeconds = 5;

        private static readonly Regex RoleId = new Regex(@"^[a-z][a-z0-9_]*\z", RegexOptions.CultureInvariant);

        /// <summary>The page's duplicate-name test: trimmed, lower-cased names are equal (a name that is not a string is a TypeError, as in JS).</summary>
        public static bool SameName(JsValue? a, string b) => Js.Trim(NameText(a)).ToLowerInvariant() == Js.Trim(b).ToLowerInvariant();

        private static string NameText(JsValue? name) => name is JsString s ? s.Value : throw new JsTypeError("name.trim is not a function");

        private static JsObject Copy(JsValue entry) => entry is JsObject o ? (JsObject)Js.DeepClone(o)! : throw new JsTypeError("a list entry is not an object");

        private static JsArray ListOf(JsValue? element, string what) => Js.Get(element, "list") as JsArray ?? throw new JsTypeError(what + ".list is not an array");

        private static JsObject Content(IEnumerable<JsValue> items) => Js.Obj(("list", new JsArray(items)));

        private static SettingsChange Fail(string error) => new SettingsChange(false, error, null, null);

        /// <summary>positionsOf: the `positions` element, else the legacy `roles` element (null when neither is truthy).</summary>
        public static JsValue? PositionsOf(JsValue? settings) => Js.Or(Js.Get(settings, "positions"), () => Js.Get(settings, "roles"));

        /// <summary>positionsPath: 'positions' in a schema-2 file, 'roles' before (the frozen `roles` mirror of a v2 file is never written).</summary>
        public static string PositionsPath(JsValue? settings) => Js.Truthy(Js.Get(settings, "positions")) ? "positions" : "roles";

        /// <summary>The position list of the settings (throws like the page when neither element has a list).</summary>
        public static JsArray PositionList(JsValue? settings) => ListOf(PositionsOf(settings), "settings.positions");

        /// <summary>The systems list (throws when it is missing).</summary>
        public static JsArray ProductList(JsValue? settings) => ListOf(Js.Get(settings, "products"), "settings.products");

        /// <summary>tagsOf: the tag list, empty for a file saved before tags existed.</summary>
        public static JsArray TagsOf(JsValue? settings)
        {
            JsValue? el = Js.Get(settings, "tags");
            return Js.Truthy(el) && Js.Get(el, "list") is JsArray a ? a : new JsArray();
        }

        // ---- systems

        /// <summary>addProduct: the products content with a new system appended (error 'name' | 'duplicate').</summary>
        public static SettingsChange AddProduct(JsValue? settings, string? name, Func<double>? rng = null)
        {
            string clean = Js.Trim(name ?? "");
            if (clean.Length == 0) return Fail("name");
            JsArray list = ProductList(settings);
            if (list.Items.Any(p => SameName(Js.Get(p, "name"), clean))) return Fail("duplicate");
            string id = IdFactory.NewId("prd", rng);
            return new SettingsChange(true, null, id, Content(list.Items.Select(p => (JsValue)Copy(p)).Concat(new JsValue[] { Js.Obj(("id", id), ("name", clean), ("hidden", false)) })));
        }

        private static SettingsChange EditEntry(JsArray list, string id, Action<JsObject> patch)
        {
            if (!list.Items.Any(p => Js.IsString(Js.Get(p, "id"), id))) return Fail("unknown");
            return new SettingsChange(true, null, null, Content(list.Items.Select(p =>
            {
                JsObject copy = Copy(p);
                if (Js.IsString(Js.Get(p, "id"), id)) patch(copy);
                return (JsValue)copy;
            })));
        }

        /// <summary>renameProduct (error 'name' | 'duplicate' | 'unknown', as on the page).</summary>
        public static SettingsChange RenameProduct(JsValue? settings, string id, string? name)
        {
            string clean = Js.Trim(name ?? "");
            if (clean.Length == 0) return Fail("name");
            JsArray list = ProductList(settings);
            bool taken = list.Items.Any(p => Js.IsString(Js.Get(p, "id"), id)) && list.Items.Any(p => !Js.IsString(Js.Get(p, "id"), id) && SameName(Js.Get(p, "name"), clean));
            return taken ? Fail("duplicate") : EditEntry(list, id, e => e.Set("name", clean));
        }

        /// <summary>setProductHidden (hiding keeps the system; DeleteProduct removes it).</summary>
        public static SettingsChange SetProductHidden(JsValue? settings, string id, bool hidden) => EditEntry(ProductList(settings), id, e => e.Set("hidden", hidden));

        /// <summary>deleteProduct: the products content without the system, and the owner and team-lead elements that go with it ("owner:prd:usr", "lead:prd:usr", all in ownerPaths).</summary>
        public static SettingsChange DeleteProduct(JsValue? settings, string id, out List<string> ownerPaths)
        {
            JsArray list = ProductList(settings);
            IEnumerable<string> PathsOf(string map, string kind) => (Js.Get(settings, map) as JsObject)?.Keys.Where(k => k.StartsWith(id + ":", StringComparison.Ordinal)).Select(k => kind + ":" + k) ?? Enumerable.Empty<string>();
            ownerPaths = PathsOf("owners", "owner").Concat(PathsOf("leads", "lead")).ToList();
            if (!list.Items.Any(p => Js.IsString(Js.Get(p, "id"), id))) return Fail("unknown");
            return new SettingsChange(true, null, null, Content(list.Items.Where(p => !Js.IsString(Js.Get(p, "id"), id))));
        }

        // ---- tags

        /// <summary>addTag (error 'name' | 'duplicate').</summary>
        public static SettingsChange AddTag(JsValue? settings, string? name, Func<double>? rng = null)
        {
            string clean = Js.Trim(name ?? "");
            if (clean.Length == 0) return Fail("name");
            JsArray tags = TagsOf(settings);
            if (tags.Items.Any(t => SameName(Js.Get(t, "name"), clean))) return Fail("duplicate");
            string id = IdFactory.NewId("tag", rng);
            return new SettingsChange(true, null, id, Content(tags.Items.Select(t => (JsValue)Copy(t)).Concat(new JsValue[] { Js.Obj(("id", id), ("name", clean)) })));
        }

        /// <summary>renameTag (error 'unknown' | 'name' | 'duplicate', checked in that order).</summary>
        public static SettingsChange RenameTag(JsValue? settings, string id, string? name)
        {
            string clean = Js.Trim(name ?? "");
            JsArray tags = TagsOf(settings);
            if (!tags.Items.Any(t => Js.IsString(Js.Get(t, "id"), id))) return Fail("unknown");
            if (clean.Length == 0) return Fail("name");
            if (tags.Items.Any(t => !Js.IsString(Js.Get(t, "id"), id) && SameName(Js.Get(t, "name"), clean))) return Fail("duplicate");
            return EditEntry(tags, id, e => e.Set("name", clean));
        }

        /// <summary>deleteTag: a deleted tag simply stops showing on the versions that still hold its id.</summary>
        public static SettingsChange DeleteTag(JsValue? settings, string id)
        {
            JsArray tags = TagsOf(settings);
            if (!tags.Items.Any(t => Js.IsString(Js.Get(t, "id"), id))) return Fail("unknown");
            return new SettingsChange(true, null, null, Content(tags.Items.Where(t => !Js.IsString(Js.Get(t, "id"), id)).Select(t => (JsValue)Copy(t))));
        }

        // ---- system owners

        /// <summary>ownerPath: the dirty path of a system owner element.</summary>
        public static string OwnerPath(string productId, string userId) => "owner:" + productId + ":" + userId;

        /// <summary>ownerContent: {hidden} (removing an owner hides the entry; a deletion entry removes it).</summary>
        public static JsObject OwnerContent(bool hidden) => Js.Obj(("hidden", hidden));

        /// <summary>leadPath: the dirty path of a team-lead element (its content is OwnerContent).</summary>
        public static string LeadPath(string productId, string userId) => "lead:" + productId + ":" + userId;

        // ---- positions (team roles)

        /// <summary>newPositionId: a random "pos_&lt;8 base36&gt;" that no position (hidden ones included) has and that is not in alsoTaken (ids users still hold).</summary>
        public static string NewPositionId(JsValue? settings, IEnumerable<JsValue>? alsoTaken = null, Func<double>? rng = null)
        {
            var taken = PositionList(settings).Items.Select(r => Js.Get(r, "id")).Concat(alsoTaken ?? Enumerable.Empty<JsValue>())
                .OfType<JsString>().Select(s => s.Value).ToHashSet(StringComparer.Ordinal);
            string id;
            do { id = "pos_" + IdFactory.Rand4(rng) + IdFactory.Rand4(rng); } while (taken.Contains(id));
            return id;
        }

        /// <summary>addRole: a new position appended (error 'id' | 'name' | 'duplicate'; duplicate = the id, or the name of any position, hidden ones included).</summary>
        public static SettingsChange AddRole(JsValue? settings, string? id, string? name)
        {
            if (!RoleId.IsMatch(id ?? "")) return Fail("id");
            string clean = Js.Trim(name ?? "");
            if (clean.Length == 0) return Fail("name");
            JsArray list = PositionList(settings);
            if (list.Items.Any(r => Js.IsString(Js.Get(r, "id"), id!) || SameName(Js.Get(r, "name"), clean))) return Fail("duplicate");
            return new SettingsChange(true, null, null, Content(list.Items.Select(r => (JsValue)Copy(r)).Concat(new JsValue[] { Js.Obj(("id", id!), ("name", clean)) })));
        }

        /// <summary>renameRole (error 'name' | 'unknown' | 'duplicate'; the name check comes first, another position's name, hidden ones included, is a duplicate).</summary>
        public static SettingsChange RenameRole(JsValue? settings, string id, string? name)
        {
            string clean = Js.Trim(name ?? "");
            if (clean.Length == 0) return Fail("name");
            JsArray list = PositionList(settings);
            if (list.Items.Any(r => Js.IsString(Js.Get(r, "id"), id)) && list.Items.Any(r => !Js.IsString(Js.Get(r, "id"), id) && SameName(Js.Get(r, "name"), clean))) return Fail("duplicate");
            return EditEntry(list, id, e => e.Set("name", clean));
        }

        /// <summary>setRoleHidden: the safe way to retire a position (its id lives in users and field performers).</summary>
        public static SettingsChange SetRoleHidden(JsValue? settings, string id, bool hidden) => EditEntry(PositionList(settings), id, e => e.Set("hidden", hidden));

        /// <summary>deleteRole: the position removed; refused while usage shows references (error 'unknown' | 'in_use').</summary>
        public static SettingsChange DeleteRole(JsValue? settings, string id, RoleUsage? usage = null)
        {
            JsArray list = PositionList(settings);
            if (!list.Items.Any(r => Js.IsString(Js.Get(r, "id"), id))) return Fail("unknown");
            if (usage is not null && usage.InUse) return Fail("in_use");
            return new SettingsChange(true, null, null, Content(list.Items.Where(r => !Js.IsString(Js.Get(r, "id"), id)).Select(r => (JsValue)Copy(r))));
        }

        private static bool IsVisible(JsValue? x) => Js.Truthy(x) && !Js.Truthy(Js.Get(x, "hidden"));

        private static JsValue DefOf(JsValue? x) => Js.Or(Js.Get(x, "def"), () => new JsObject())!;

        /// <summary>docUsesRole: a visible field of a visible stage names the position as a performer, or (version) a non-hidden team entry is of that position.</summary>
        public static bool DocUsesRole(JsValue? doc, string id)
        {
            bool inFields = Js.ArrayOrEmpty(Js.Get(doc, "stages"), "doc.stages").Items.Any(st => IsVisible(DefOf(st))
                && Js.ArrayOrEmpty(Js.Get(st, "items"), "stage.items").Items.Any(it => IsVisible(DefOf(it)) && TeamRules.PerformersSpecOf(it).Positions.Contains(id)));
            if (inFields) return true;
            if (Js.Get(doc, "team") is not JsObject team) return false;
            return team.Keys.Any(k => Js.Truthy(team.Get(k)) && !Js.Truthy(Js.Get(team.Get(k), "hidden")) && TeamRules.ParseTeamKey(new JsString(k))?.PositionId == id);
        }

        /// <summary>roleUsage: counts what still references a position. Hidden users, stages and fields are ignored; archived versions are not scanned.</summary>
        public static RoleUsage UsageOf(string id, JsObject? usersDoc, IEnumerable<JsObject> templates, IEnumerable<JsObject> versions)
        {
            int users = usersDoc is not null && Js.Get(usersDoc, "users") is JsObject map
                ? map.Keys.Count(k => IsVisible(map.Get(k)) && UserRules.PositionsOf(map.Get(k)).Any(p => Js.IsString(p, id)))
                : 0;
            return new RoleUsage(users, templates.Count(d => DocUsesRole(d, id)), versions.Count(d => DocUsesRole(d, id)));
        }

        // ---- parameters

        /// <summary>getArchiveAfterDays: days after which released / cancelled versions are archived (default 30).</summary>
        public static double GetArchiveAfterDays(JsValue? settings) =>
            Js.Get(settings, "archiveAfterDays") is JsNumber n && double.IsFinite(n.Value) && n.Value > 0 ? n.Value : ConfigDefaults.DefaultArchiveAfterDays;

        /// <summary>getRefreshSeconds: the auto-refresh interval (default 30, at least 5).</summary>
        public static double GetRefreshSeconds(JsValue? settings) =>
            Js.Get(settings, "refreshSeconds") is JsNumber n && double.IsFinite(n.Value) && n.Value > 0 ? Math.Max(MinRefreshSeconds, n.Value) : ConfigDefaults.DefaultRefreshSeconds;

        /// <summary>validateParams: the names of the invalid values (whole days >= 1; seconds >= 5).</summary>
        public static List<string> ValidateParams(JsValue? archiveAfterDays, JsValue? refreshSeconds)
        {
            var errors = new List<string>();
            if (archiveAfterDays is not JsNumber d || !double.IsFinite(d.Value) || Math.Floor(d.Value) != d.Value || d.Value < 1) errors.Add("archiveAfterDays");
            if (refreshSeconds is not JsNumber r || !double.IsFinite(r.Value) || r.Value < MinRefreshSeconds) errors.Add("refreshSeconds");
            return errors;
        }
    }
}
