// Stage-1B read tools (docs/MCP_PLAN.md §6, §11): list_versions, get_version, get_my_tasks, list_archive, get_archived_version. Computed values (health, current stage, progress, my tasks) come from the Domain ports of compute.js / dashboard.js with parity tests; reads go through the API as the page reads (open to everyone), and what the screen hides (other users' personal side lists) is never returned.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Presentation;

namespace VersionTracker.Mcp.Tools.Read
{
    /// <summary>The version read tools.</summary>
    public static class VersionTools
    {
        private static readonly Regex FileName = new Regex(@"^[^/\\:*?""<>|\x00-\x1f]+\.json\z", RegexOptions.CultureInvariant);
        private static readonly Regex ArchivePath = new Regex(@"^archive/[0-9A-Za-z_-]+/[^/\\:*?""<>|\x00-\x1f]+\.json\z", RegexOptions.CultureInvariant);
        private static readonly string[] Lifecycles = { "active", "on_hold", "released", "cancelled" };

        /// <summary>All version read tools in listing order.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("list_versions", "Versions", "The live versions (the dashboard): file, id, name, number, system, tags, stored status and lifecycle, planned release, current stage, progress, health (under the template's risk rule), alerts, unstaffed positions, and whether it is 'mine' (as on the screen: a team member or manager; with enforcement off every version counts as mine). Filters: productId, status (lifecycle), mine, text (every word must appear in name, number, system, notes or list rows). Files that cannot be read are listed as warnings.",
                Schema.Object(new[]
                {
                    ("productId", Schema.Str("Only versions of this system (prd_xxxxxxxx)")),
                    ("status", Schema.Enum("Only this lifecycle", Lifecycles)),
                    ("mine", Schema.Bool("Only my versions (ignored while text is set, as on the screen)")),
                    ("text", Schema.Str("Free-text search"))
                }), true, false, ListAsync),
            new ToolSpec("get_version", "Version", "One live version as the version screen shows it: details (every meta element with its rev), rules, computed state (lifecycle, health, risk rule, progress, current stage, alerts), visible stages and fields in order with values and per-field state (complete, blocked, filled, locked by a dependency, waiting for staffing, performers, am I a performer, my slots), team, managers, system owners, linked screens, side lists (shared ones and my own personal ones only) and components with their data. Hidden stages and fields are left out, as on the screen.",
                Schema.Object(new[] { ("file", Schema.Str("The version file name from list_versions (e.g. prd_a1b2c3d4__4.2.0__ab12.json)")) }, "file"), true, false, VersionAsync),
            new ToolSpec("get_my_tasks", "My tasks", "My open tasks as the \"המשימות שלי\" screen shows them, grouped by version (file order) with each version's health: open fields of active versions I am assigned to on the version team (a go/no-go or 'all' approval while my own slot is open), my open list_tasks rows (fields, shared side lists and my own personal side lists), and for a version manager or system owner one 'staff' entry per unstaffed position. scope 'current' (default, as on the screen) keeps the current stage plus every late entry; 'all' keeps every open entry.",
                Schema.Object(new[] { ("scope", Schema.Enum("current (default) or all", "current", "all")), ("productId", Schema.Str("Only versions of this system")) }), true, false, MyTasksAsync),
            new ToolSpec("list_archive", "Archive", "The archived versions by year (newest year first): path, year, file, id, name, number, system, tags, stored status, when the status changed. Files that cannot be read are listed as warnings.",
                Schema.Object(new[] { ("year", Schema.Str("Only this year folder (e.g. 2026)")) }), true, false, ArchiveAsync),
            new ToolSpec("get_archived_version", "Archived version", "One archived version, read-only, in the get_version shape; component definitions come from the snapshot the archive copy keeps (the live library for anything it lacks).",
                Schema.Object(new[] { ("path", Schema.Str("The archive path from list_archive (archive/<year>/<file>.json)")) }, "path"), true, false, ArchivedVersionAsync)
        };

        private static JsObject Ok(params (string, JsValue?)[] props)
        {
            JsObject o = Js.Obj(("status", "ok"));
            foreach ((string k, JsValue? v) in props) o.Set(k, v);
            return o;
        }

        private static List<VersionEntry?> Entries(IEnumerable<DirEntry> list) => list.Select(e => (VersionEntry?)new VersionEntry(e.File, new JsString(e.State), e.Doc, e.Error)).ToList();

        private static JsArray Warnings(IEnumerable<EntryWarning> warnings) => new JsArray(warnings.Select(w => (JsValue)w.ToJs()));

        private static async Task<JsObject> ListAsync(ToolContext ctx)
        {
            string? status = ctx.Args.OptionalString("status");
            if (status is not null && !Lifecycles.Contains(status)) throw ToolFailure.Invalid("'status' must be one of " + string.Join(", ", Lifecycles));
            bool mine = ctx.Args.OptionalBool("mine") ?? false;
            VersionWorld world = await VersionWorld.LoadAsync(ctx).ConfigureAwait(false);
            string now = ctx.Now();
            DashboardResult built = DashboardRows.Build(Entries(await DataReader.LoadDirAsync(ctx.Api, "versions").ConfigureAwait(false)), world.RowContext(), now);
            List<JsObject> rows = DashboardRows.FilterRows(built.Rows, ctx.Args.OptionalString("productId"), mine, status, ctx.Args.OptionalString("text"));
            return Ok(("count", rows.Count), ("enforcement", world.Enforcement), ("versions", new JsArray(rows.Select(r => (JsValue)Row(r, now)))), ("warnings", Warnings(built.Warnings)));
        }

        private static JsObject Row(JsObject r, string now) => Js.Obj(
            ("file", r.Get("file")), ("id", r.Get("id")), ("name", r.Get("name")), ("versionNumber", r.Get("versionNumber")),
            ("system", Js.Obj(("id", r.Get("productId")), ("name", r.Get("productName")))), ("tags", r.Get("tags")), ("tagIds", r.Get("tagIds")),
            ("status", r.Get("status")), ("lifecycle", VersionState.LifecycleOf(r.Get("status"))), ("plannedRelease", r.Get("plannedRelease")),
            ("currentStage", r.Get("currentStage")), ("progressPercent", r.Get("progressPercent")), ("health", r.Get("health")),
            ("needsAttention", DashboardRows.NeedsAttention(r, now)), ("alerts", r.Get("alertList")), ("unstaffedPositions", r.Get("unstaffedPositions")),
            ("teamDamaged", r.Get("teamDamaged")), ("mine", r.Get("isMine")));

        /// <summary>The 'file' argument of a live version tool: a version file name (a leading 'versions/' is accepted).</summary>
        internal static string VersionFile(ToolContext ctx)
        {
            string file = ctx.Args.String("file").Trim();
            if (file.StartsWith("versions/", StringComparison.Ordinal)) file = file.Substring("versions/".Length);
            if (!FileName.IsMatch(file)) throw ToolFailure.Invalid("'file' must be a version file name from list_versions (<name>.json), got '" + file + "'");
            return file;
        }

        /// <summary>The document when it has the shape of a version, else a 'failed' result (the file is not changed).</summary>
        internal static JsObject RequireVersion(JsObject doc, string path)
        {
            if (!DashboardRows.IsVersionDoc(doc)) throw new ToolFailure("failed", "The file is not a version document of the expected shape; it is not changed.", Js.Obj(("path", path)));
            return doc;
        }

        /// <summary>The live library: id -> name, kind (only files read ok and named after their id).</summary>
        private static async Task<Dictionary<string, ComponentDef>> LiveLibraryAsync(ToolContext ctx)
        {
            var output = new Dictionary<string, ComponentDef>(StringComparer.Ordinal);
            foreach (DirEntry e in await DataReader.LoadDirAsync(ctx.Api, "components").ConfigureAwait(false))
            {
                string id = e.File.EndsWith(".json", StringComparison.Ordinal) ? e.File.Substring(0, e.File.Length - 5) : e.File;
                if (!IdFactory.IsId(id, "cmp") || e.State != "ok" || e.Doc is null || !Js.IsString(e.Doc.Get("id"), id)) continue;
                JsValue? def = e.Doc.Get("def");
                output[id] = new ComponentDef("library", Js.Get(def, "name"), Js.Get(def, "kind"), null);
            }
            return output;
        }

        private static async Task<JsObject> VersionAsync(ToolContext ctx)
        {
            string file = VersionFile(ctx);
            string path = "versions/" + file;
            JsObject doc = RequireVersion(await DataReader.ReadRequiredAsync(ctx.Api, path, "Version " + file).ConfigureAwait(false), path);
            VersionWorld world = await VersionWorld.LoadAsync(ctx).ConfigureAwait(false);
            Dictionary<string, ComponentDef> library = await LiveLibraryAsync(ctx).ConfigureAwait(false);
            return Ok(("version", VersionView.Build(doc, world, ctx.Now(), Js.Obj(("file", file), ("path", path)), library, false)));
        }

        private static async Task<JsObject> MyTasksAsync(ToolContext ctx)
        {
            string scope = ctx.Args.OptionalString("scope") ?? "current";
            if (scope != "current" && scope != "all") throw ToolFailure.Invalid("'scope' must be current or all");
            string? product = ctx.Args.OptionalString("productId");
            VersionWorld world = await VersionWorld.LoadAsync(ctx).ConfigureAwait(false);
            string now = ctx.Now();
            var (docs, warnings) = DashboardRows.SplitEntries(Entries(await DataReader.LoadDirAsync(ctx.Api, "versions").ConfigureAwait(false)));
            List<JsObject> tasks = MyTasks.Of(docs.Select(d => (JsValue)d.Doc), world.UserId, now, world.Settings, scope, product);
            foreach (JsObject t in tasks.Where(t => Js.IsString(t.Get("kind"), "staff"))) t.Set("positionName", world.PositionName(Js.AsString(t.Get("positionId"))!));
            List<JsObject> groups = MyTasks.Group(docs, tasks, now, id => world.RuleFor(id));
            return Ok(("scope", scope), ("count", tasks.Count), ("groups", new JsArray(groups)), ("unreadableFiles", warnings.Count));
        }

        private static async Task<JsObject> ArchiveAsync(ToolContext ctx)
        {
            string? year = ctx.Args.OptionalString("year");
            VersionWorld world = await VersionWorld.LoadAsync(ctx).ConfigureAwait(false);
            List<string> years = (await DataReader.ListAsync(ctx.Api, "archive").ConfigureAwait(false)).Where(d => d.Kind == "directory").Select(d => d.Name)
                .Where(y => year is null || y == year).OrderByDescending(y => y, StringComparer.Ordinal).ToList();
            var versions = new JsArray();
            var warnings = new JsArray();
            foreach (string y in years)
            {
                foreach (DirEntry e in await DataReader.LoadDirAsync(ctx.Api, "archive/" + y).ConfigureAwait(false))
                {
                    string path = "archive/" + y + "/" + e.File;
                    if (e.State != "ok" || !DashboardRows.IsVersionDoc(e.Doc))
                    {
                        warnings.Add(Js.Obj(("path", path), ("kind", e.State == "ok" ? "invalid" : e.State), ("error", e.Error ?? (e.State == "ok" ? "Unexpected file structure" : ""))));
                        continue;
                    }
                    JsValue? meta = e.Doc!.Get("meta");
                    JsValue? M(string k) => Js.Get(Js.Get(meta, k), "value");
                    JsValue? tags = Js.Get(meta, "tags") is JsObject t ? t.Get("value") : null;
                    versions.Add(Js.Obj(("path", path), ("year", y), ("file", e.File), ("id", e.Doc.Get("id")), ("name", M("name")), ("versionNumber", M("versionNumber")),
                        ("system", Js.Obj(("id", M("productId")), ("name", world.ProductName(M("productId"))))),
                        ("tags", new JsArray((tags as JsArray ?? new JsArray()).Items.Select(x => world.TagName(x)).Where(Js.Truthy))),
                        ("status", M("status")), ("statusAt", Js.Get(Js.Get(meta, "status"), "at") ?? JsNull.Instance), ("plannedRelease", M("plannedRelease"))));
                }
            }
            return Ok(("count", versions.Count), ("years", Js.StringArray(years)), ("versions", versions), ("warnings", warnings));
        }

        private static async Task<JsObject> ArchivedVersionAsync(ToolContext ctx)
        {
            string path = ctx.Args.String("path").Trim();
            if (!ArchivePath.IsMatch(path)) throw ToolFailure.Invalid("'path' must be an archive path from list_archive (archive/<year>/<file>.json), got '" + path + "'");
            JsObject doc = RequireVersion(await DataReader.ReadRequiredAsync(ctx.Api, path, "Archived version " + path).ConfigureAwait(false), path);
            VersionWorld world = await VersionWorld.LoadAsync(ctx).ConfigureAwait(false);
            Dictionary<string, ComponentDef> library = await LiveLibraryAsync(ctx).ConfigureAwait(false);
            JsValue? snap = doc.Get("componentSnapshot");
            if (Js.Get(snap is JsObject ? snap : new JsObject(), "components") is JsObject own)
            {
                foreach (string id in own.Keys)
                {
                    JsValue? d = own.Get(id);
                    if (!IdFactory.IsId(id, "cmp") || d is not JsObject def || def.Get("sections") is not JsArray || def.Get("statuses") is not JsArray || (def.Has("fields") && def.Get("fields") is not JsArray)) continue;
                    library[id] = new ComponentDef("snapshot", def.Get("name"), def.Get("kind"), VersionView.Slim(def));
                }
            }
            JsObject view = VersionView.Build(doc, world, ctx.Now(), Js.Obj(("path", path)), library, true);
            if (snap is JsObject s) view.Set("snapshot", Js.Obj(("at", s.Get("at") ?? JsNull.Instance), ("environments", VersionView.Slim(s.Get("environments")) ?? new JsArray())));
            return Ok(("version", view));
        }
    }
}
