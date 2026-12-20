// Stage-1 read tools (docs/MCP_PLAN.md §6): whoami, get_field_types, get_settings, list_users, list_templates, get_template, list_components, get_component, list_environments. All readOnly; what they show is display only, the authorizer decides writes.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Users;
using VersionTracker.Mcp.Presentation;

namespace VersionTracker.Mcp.Tools.Read
{
    /// <summary>The read tools.</summary>
    public static class ReadTools
    {
        private static readonly JsObject NoArgs = Schema.Object(Array.Empty<(string, JsObject)>());

        /// <summary>All read tools in listing order.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("whoami", "Who am I", "The user this server acts for: id, name, status, positions; the permission enforcement mode (on/off/locked, or no permissions file = off) and the user's effective permission objects; the systems the user owns; the API address. Display only: the server's authorizer decides every write.", NoArgs, true, false, WhoAmIAsync),
            new ToolSpec("get_field_types", "Field types", "The 25 field types a template field can have: id, Hebrew label, group, description, display-only flag, default config, the config keys the builder offers, and which types need position performers (never \"all\"). Use before add_field / create_template.", NoArgs, true, false, _ => Task.FromResult(FieldTypes())),
            new ToolSpec("get_settings", "Settings", "Systems (id, name, hidden, owners), positions (id, name, hidden: field performers must name visible ones), tags, archiveAfterDays, refreshSeconds.", NoArgs, true, false, SettingsAsync),
            new ToolSpec("list_users", "Users", "Users: id, name, positions, status, hidden, national id masked to its last 3 digits.", Schema.Object(new[] { ("includeHidden", Schema.Bool("Include removed (hidden) users")) }), true, false, UsersAsync),
            new ToolSpec("list_templates", "Templates", "Templates sorted by name: id, name, description, hidden, templateRev, number of stages and fields, number of active versions created from it.", Schema.Object(new[] { ("includeHidden", Schema.Bool("Include hidden templates")) }), true, false, TemplatesAsync),
            new ToolSpec("get_template", "Template", "One template as the builder shows it: details, rules, risk rule (value, valid, effective), components, stages and fields in order with performers, and the rev of every element (pass it to the write tools). Also lists current validation problems (warnings).", Schema.Object(new[] { ("templateId", Schema.Str("Template id (tpl_xxxxxxxx)")) }, "templateId"), true, false, TemplateAsync),
            new ToolSpec("list_components", "Components", "The component library: id, name, kind (plan / form), description, hidden, rev, number of templates listing it, sections / fields count. Unreadable files are listed with their state.", Schema.Object(new[] { ("includeHidden", Schema.Bool("Include hidden components")) }), true, false, ComponentsAsync),
            new ToolSpec("get_component", "Component", "One component file of the library as stored (definition, sections or fields, statuses).", Schema.Object(new[] { ("componentId", Schema.Str("Component id (cmp_xxxxxxxx)")) }, "componentId"), true, false, ComponentAsync),
            new ToolSpec("list_environments", "Environments", "The environments of the component library (hidden ones included and marked), by order, each with its rev, and the file's rev (fileRev: pass it to move_environment). Empty when none were added yet.", NoArgs, true, false, EnvironmentsAsync)
        };

        private static JsObject Ok(params (string, JsValue?)[] props)
        {
            JsObject o = Js.Obj(("status", "ok"));
            foreach ((string k, JsValue? v) in props) o.Set(k, v);
            return o;
        }

        private static async Task<JsObject> WhoAmIAsync(ToolContext ctx)
        {
            JsObject user = ctx.Gate.User!;
            ReadDoc perms = await DataReader.ReadAsync(ctx.Api, DataReader.PermissionsPath).ConfigureAwait(false);
            string enforcement = PermissionRules.EnforcementOf(perms.Doc, perms.State);
            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            var owned = new JsArray();
            if (settings?.Get("owners") is JsObject owners)
            {
                foreach (string key in owners.Keys)
                {
                    int colon = key.IndexOf(':');
                    if (colon < 0 || key.Substring(colon + 1) != Js.AsString(user.Get("id")) || Js.Truthy(Js.Get(owners.Get(key), "hidden"))) continue;
                    string pid = key.Substring(0, colon);
                    owned.Add(Js.Obj(("id", pid), ("name", ProductName(settings, pid))));
                }
            }
            return Ok(
                ("user", Js.Obj(("id", user.Get("id")), ("name", user.Get("name")), ("status", UserRules.StatusOf(user)), ("positions", new JsArray(UserRules.PositionsOf(user))))),
                ("enforcement", enforcement),
                ("permissionsFile", perms.State),
                ("effectiveObjects", Js.StringArray(PermissionRules.EffectiveObjects(user, perms.Doc))),
                ("note", enforcement == "off" ? "Enforcement is off: the server allows every write, as in the page." : enforcement == "locked" ? "The permissions file cannot be used: every write is refused until it is fixed." : "Enforcement is on: a write needs the matching permission object; the server decides."),
                ("ownedSystems", owned),
                ("apiUrl", ctx.Api.BaseUrl));
        }

        private static JsValue ProductName(JsObject settings, string id)
        {
            JsValue? list = Js.Get(settings.Get("products"), "list");
            JsValue? p = (list as JsArray)?.Items.FirstOrDefault(x => Js.IsString(Js.Get(x, "id"), id));
            return Js.Get(p, "name") ?? JsNull.Instance;
        }

        /// <summary>The field type catalog for the agent.</summary>
        public static JsObject FieldTypes()
        {
            var types = new JsArray();
            foreach (FieldType t in FieldTypeCatalog.Types)
            {
                bool perPosition = t.Id == "gonogo";
                types.Add(Js.Obj(
                    ("id", t.Id), ("label", t.Label), ("group", t.Group), ("description", t.Description), ("displayOnly", t.DisplayOnly), ("hasEntries", t.HasEntries),
                    ("defaultConfig", t.DefaultConfig()), ("configKeys", new JsArray(t.Controls.Select(c => (JsValue)c.ToJs()))),
                    ("performers", t.DisplayOnly ? "none (display only)" : perPosition ? "positions only (counted per position)" : t.Id == "approval" ? "\"all\" or positions; positions only when approvalMode is \"all\"" : "\"all\" or positions")));
            }
            return Ok(
                ("types", types),
                ("requirements", Js.StringArray(FieldTypeCatalog.Requirements)),
                ("approvalModes", Js.StringArray(new[] { "any", "all" })),
                ("tableColumnKinds", Js.StringArray(FieldTypeCatalog.TableKinds)),
                ("notes", Js.StringArray(new[]
                {
                    "Options, checklist entries and table columns without an id get one (opt_/ent_/col_); keep the ids get_template shows when editing.",
                    "select/multiselect doneOptions may name option ids or labels.",
                    "A text pattern must use the JS-compatible subset (\\d \\w \\s \\b, classes, groups (?: (?= (?!, quantifiers); other syntax is refused."
                })));
        }

        private static async Task<JsObject> SettingsAsync(ToolContext ctx)
        {
            JsObject s = await DataReader.ReadRequiredAsync(ctx.Api, ConfigDefaults.SettingsPath, "Settings").ConfigureAwait(false);
            JsObject? owners = s.Get("owners") as JsObject;
            var products = new JsArray();
            foreach (JsValue p in (Js.Get(s.Get("products"), "list") as JsArray ?? new JsArray()).Items)
            {
                string pid = Js.ToJsString(Js.Get(p, "id"));
                var ownerIds = owners is null ? new List<string>() : owners.Keys.Where(k => k.StartsWith(pid + ":", StringComparison.Ordinal) && !Js.Truthy(Js.Get(owners.Get(k), "hidden"))).Select(k => k.Substring(pid.Length + 1)).ToList();
                products.Add(Js.Obj(("id", Js.Get(p, "id")), ("name", Js.Get(p, "name")), ("hidden", Js.Truthy(Js.Get(p, "hidden"))), ("owners", Js.StringArray(ownerIds))));
            }
            JsValue? positionsEl = Js.Or(s.Get("positions"), () => s.Get("roles"));
            var positions = new JsArray((Js.Get(positionsEl, "list") as JsArray ?? new JsArray()).Items.Select(p => (JsValue)Js.Obj(("id", Js.Get(p, "id")), ("name", Js.Get(p, "name")), ("hidden", Js.Truthy(Js.Get(p, "hidden"))))));
            var tags = new JsArray((Js.Get(s.Get("tags"), "list") as JsArray ?? new JsArray()).Items.Select(t => (JsValue)Js.Obj(("id", Js.Get(t, "id")), ("name", Js.Get(t, "name")))));
            return Ok(("systems", products), ("positions", positions), ("tags", tags), ("archiveAfterDays", s.Get("archiveAfterDays")), ("refreshSeconds", s.Get("refreshSeconds")));
        }

        private static Task<JsObject> UsersAsync(ToolContext ctx)
        {
            bool includeHidden = ctx.Args.OptionalBool("includeHidden") ?? false;
            var users = new JsArray();
            if (ctx.Gate.UsersDoc!.Get("users") is JsObject map)
            {
                foreach (string id in map.Keys)
                {
                    JsObject? rec = PermissionRules.UserRecord(ctx.Gate.UsersDoc, new JsString(id));
                    if (rec is null || (!includeHidden && Js.Truthy(rec.Get("hidden")))) continue;
                    users.Add(Present.User(rec));
                }
            }
            return Task.FromResult(Ok(("users", users)));
        }

        internal static int CompareHebrew(string a, string b)
        {
            try
            {
                return CultureInfo.GetCultureInfo("he").CompareInfo.Compare(a, b);
            }
            catch (CultureNotFoundException)
            {
                return string.CompareOrdinal(a, b);
            }
        }

        private static async Task<JsObject> TemplatesAsync(ToolContext ctx)
        {
            bool includeHidden = ctx.Args.OptionalBool("includeHidden") ?? false;
            List<DirEntry> templates = await DataReader.LoadDirAsync(ctx.Api, "templates").ConfigureAwait(false);
            List<DirEntry> versions = await DataReader.LoadDirAsync(ctx.Api, "versions").ConfigureAwait(false);
            var active = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (DirEntry v in versions)
            {
                if (v.Doc is null) continue;
                string? tid = Js.AsString(Js.Get(v.Doc.Get("origin"), "templateId"));
                string? status = Js.AsString(Js.Get(Js.Get(v.Doc.Get("meta"), "status"), "value"));
                if (tid is not null && status != "released" && status != "cancelled") active[tid] = active.TryGetValue(tid, out int n) ? n + 1 : 1;
            }
            var rows = new List<(string Name, JsObject Row)>();
            var unreadable = new JsArray();
            foreach (DirEntry e in templates)
            {
                if (e.State != "ok" || e.Doc is null) { unreadable.Add(Js.Obj(("file", e.File), ("state", e.State))); continue; }
                JsValue? def = e.Doc.Get("def");
                bool hidden = Js.Truthy(Js.Get(def, "hidden"));
                if (hidden && !includeHidden) continue;
                List<JsValue> stages = StructureOps.StagesOf(e.Doc);
                string id = Js.ToJsString(e.Doc.Get("id"));
                string name = Js.ToJsString(Js.Get(def, "name"));
                rows.Add((name, Js.Obj(("id", id), ("name", name), ("description", Js.Get(def, "description") ?? new JsString("")), ("hidden", hidden), ("templateRev", e.Doc.Get("rev")),
                    ("stages", stages.Count), ("fields", stages.Sum(s => StructureOps.ItemsOf(s).Count)), ("activeVersions", active.TryGetValue(id, out int c) ? c : 0))));
            }
            rows.Sort((a, b) => CompareHebrew(a.Name, b.Name));
            return Ok(("templates", new JsArray(rows.Select(r => (JsValue)r.Row))), ("unreadable", unreadable));
        }

        private static async Task<JsObject> TemplateAsync(ToolContext ctx)
        {
            string id = ctx.Args.Id("templateId", "tpl");
            JsObject doc = await DataReader.ReadRequiredAsync(ctx.Api, DataReader.TemplatePath(id), "Template " + id).ConfigureAwait(false);
            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            Dictionary<string, ComponentInfo> library = await DataReader.LibraryAsync(ctx.Api).ConfigureAwait(false);
            List<TemplateProblem> problems = TemplateValidator.Validate(doc, TemplateValidator.PositionsOf(settings), library);
            JsObject view = Present.Template(doc);
            JsObject o = Ok(("template", view), ("warnings", new JsArray(problems.Select(p => (JsValue)p.ToJs()))));
            return o;
        }

        private static async Task<JsObject> ComponentsAsync(ToolContext ctx)
        {
            bool includeHidden = ctx.Args.OptionalBool("includeHidden") ?? false;
            List<DirEntry> comps = await DataReader.LoadDirAsync(ctx.Api, "components").ConfigureAwait(false);
            List<DirEntry> templates = await DataReader.LoadDirAsync(ctx.Api, "templates").ConfigureAwait(false);
            var used = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (DirEntry t in templates)
            {
                if (t.Doc is null) continue;
                foreach (string cid in Domain.Components.VersionComponents.VisibleContent(t.Doc).Keys) used[cid] = used.TryGetValue(cid, out int n) ? n + 1 : 1;
            }
            var list = new JsArray();
            foreach (DirEntry e in comps)
            {
                if (!e.File.StartsWith("cmp_", StringComparison.Ordinal)) continue;
                string id = e.File.EndsWith(".json", StringComparison.Ordinal) ? e.File.Substring(0, e.File.Length - 5) : e.File;
                if (e.State != "ok" || e.Doc is null || !Js.IsString(e.Doc.Get("id"), id)) { list.Add(Js.Obj(("id", id), ("state", e.State == "ok" ? "id-mismatch" : e.State))); continue; }
                JsValue? def = e.Doc.Get("def");
                bool hidden = Js.Truthy(Js.Get(def, "hidden"));
                if (hidden && !includeHidden) continue;
                list.Add(Js.Obj(("id", id), ("state", "ok"), ("name", Js.Get(def, "name")), ("kind", Js.Get(def, "kind")), ("description", Js.Get(def, "description") ?? new JsString("")),
                    ("hidden", hidden), ("rev", e.Doc.Get("rev")), ("templates", used.TryGetValue(id, out int c) ? c : 0),
                    ("sections", (e.Doc.Get("sections") as JsObject)?.Count ?? 0), ("fields", (e.Doc.Get("fields") as JsObject)?.Count ?? 0)));
            }
            return Ok(("components", list));
        }

        private static async Task<JsObject> ComponentAsync(ToolContext ctx)
        {
            string id = ctx.Args.Id("componentId", "cmp");
            JsObject doc = await DataReader.ReadRequiredAsync(ctx.Api, "components/" + id + ".json", "Component " + id).ConfigureAwait(false);
            return Ok(("component", doc));
        }

        private static async Task<JsObject> EnvironmentsAsync(ToolContext ctx)
        {
            ReadDoc d = await DataReader.ReadAsync(ctx.Api, DataReader.EnvironmentsPath).ConfigureAwait(false);
            if (d.State == "missing") return Ok(("environments", new JsArray()), ("fileRev", null));
            if (d.State != "ok") throw new ToolFailure("failed", "The environments file is " + d.State + ".");
            var envs = new List<(double Order, JsObject Row)>();
            if (d.Doc!.Get("environments") is JsObject map)
            {
                foreach (string id in map.Keys)
                {
                    if (!IdFactory.IsId(id, "env")) continue;
                    JsValue? el = map.Get(id);
                    envs.Add((Js.ToNumber(Js.Get(el, "order")), Js.Obj(("id", id), ("label", Js.Get(el, "label")), ("order", Js.Get(el, "order")), ("hidden", Js.Truthy(Js.Get(el, "hidden"))), ("rev", Js.Get(el, "rev")))));
                }
            }
            return Ok(("environments", new JsArray(envs.OrderBy(e => e.Order).Select(e => (JsValue)e.Row))), ("fileRev", d.Doc.Get("rev")));
        }
    }
}
