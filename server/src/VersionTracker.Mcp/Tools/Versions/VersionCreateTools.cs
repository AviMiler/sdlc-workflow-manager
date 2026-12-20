// get_version_create_options and create_version (docs/MCP_STAGE2_PLAN.md §2): the "new version" screen as two tools. The options tool lists what the screen offers (systems the user is responsible for, visible templates with the fields that block them, the positions of a chosen template with their active holders); create_version copies the template (VersionFactory = createVersionFromTemplate) into versions/<system>__<number>__<rand4>.json through createDocument, or checkCreate with dry_run. The server's authorizer decides permission (system owner or scope.all, creator the only manager, everything identical to the template, team only in the version's positions with holders).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The version creation tools.</summary>
    public static class VersionCreateTools
    {
        private const int MaxNewFileTries = 3;

        /// <summary>The two tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("get_version_create_options", "Version create options", "What the \"new version\" screen offers: the systems you are responsible for (display only; the server decides), the visible templates (brokenFields = fields without valid performers: a version cannot be opened from such a template), and, for a chosen templateId, each position its fields use with the active holders you may put on the team, how many fields it has and how many stay locked if nobody is assigned. Use before create_version.",
                Schema.Object(new[] { ("templateId", Schema.Str("Template id: also return its positions and their holders")) }), true, false, OptionsAsync),
            new ToolSpec("create_version", "Create version", "Create a version from a template (the \"new version\" screen). The creator becomes the only manager; team = {positionId: [userIds]} puts people on the team (only positions the template's fields use, only active, visible holders of that position); a position left empty stays unstaffed and locks its fields until someone is assigned. A version with the same system and number already exists = status 'duplicate' with its file, nothing created. Templates with fields lacking valid performers are refused. Returns the new file, versionId and the positions still unstaffed. dry_run validates, asks the authorizer (checkCreate) and returns the document that would be created.",
                Schema.Object(Schema.Props(new (string, JsObject)[]
                {
                    ("productId", Schema.Str("System id (prd_xxxxxxxx, get_version_create_options)")),
                    ("templateId", Schema.Str("Template id (tpl_xxxxxxxx)")),
                    ("name", Schema.Str("Version name")),
                    ("versionNumber", Schema.Str("Version number, unique per system (e.g. 4.2.0)")),
                    ("tags", Schema.Array("Tag ids (tag_xxxxxxxx, get_settings)", Schema.Str("tag_xxxxxxxx"))),
                    ("plannedRelease", Schema.Str("Planned release date, YYYY-MM-DD")),
                    ("jiraLink", Schema.Str("Jira / Epic link")),
                    ("notes", Schema.Str("Notes")),
                    ("team", Js.Obj(("type", "object"), ("additionalProperties", Js.Obj(("type", "array"), ("items", Js.Obj(("type", "string"))))), ("description", "{positionId: [userId, ...]} the team to start with")))
                }, new[] { ("dry_run", Schema.Bool("true = validate and ask the server's authorizer without creating; returns the document that would be created")) }), "productId", "templateId", "name", "versionNumber"), false, false, CreateAsync)
        };

        private static JsObject Ok(params (string, JsValue?)[] props)
        {
            JsObject o = Js.Obj(("status", "ok"));
            foreach ((string k, JsValue? v) in props) o.Set(k, v);
            return o;
        }

        private static JsArray BrokenFields(JsObject tpl) => new JsArray(TeamRules.ItemsWithoutPerformers(tpl).Select(b => (JsValue)b));

        private static IEnumerable<JsObject> Products(JsObject? settings) =>
            (Js.Get(settings?.Get("products"), "list") as JsArray ?? new JsArray()).Items.OfType<JsObject>().Where(p => !Js.Truthy(p.Get("hidden")));

        private static async Task<JsObject> OptionsAsync(ToolContext ctx)
        {
            string? templateId = ctx.Args.Has("templateId") ? ctx.Args.Id("templateId", "tpl") : null;
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            var access = new AccessContext(world.Permissions, world.Enforcement, world.Settings, world.UsersDoc);
            List<JsObject> visibleProducts = Products(world.Settings).ToList();
            var systems = new JsArray(visibleProducts.Where(p => VersionAccess.IsOwner(world.User, p.Get("id"), access)).Select(p => (JsValue)Js.Obj(("id", p.Get("id")), ("name", p.Get("name")))));
            var templates = new List<(string Name, JsObject Row)>();
            JsObject? chosen = null;
            foreach (DirEntry e in await DataReader.LoadDirAsync(ctx.Api, "templates").ConfigureAwait(false))
            {
                if (e.State != "ok" || e.Doc is null || Js.Truthy(Js.Get(e.Doc.Get("def"), "hidden"))) continue;
                string id = Js.ToJsString(e.Doc.Get("id"));
                string name = Js.ToJsString(Js.Get(e.Doc.Get("def"), "name"));
                JsArray broken = BrokenFields(e.Doc);
                if (id == templateId) chosen = e.Doc;
                templates.Add((name, Js.Obj(("id", id), ("name", name), ("description", Js.Get(e.Doc.Get("def"), "description") ?? new JsString("")), ("canCreate", broken.Count == 0), ("brokenFields", broken))));
            }
            templates.Sort((a, b) => ReadTools.CompareHebrew(a.Name, b.Name));
            var problems = new JsArray();
            if (visibleProducts.Count == 0) problems.Add("There are no systems: add a system in the settings first.");
            else if (systems.Count == 0) problems.Add("You are not responsible for any system, so you cannot create a version (the server decides at creation).");
            if (templates.Count == 0) problems.Add("There are no visible templates: create a template first.");
            JsObject result = Ok(("enforcement", world.Enforcement), ("systems", systems), ("templates", new JsArray(templates.Select(x => (JsValue)x.Row))), ("problems", problems));
            if (templateId is not null)
            {
                if (chosen is null) throw ToolFailure.NotFound("Template " + templateId + " is not a visible, readable template (see templates).");
                result.Set("template", Js.Obj(("id", chosen.Get("id")), ("name", Js.Get(chosen.Get("def"), "name")), ("brokenFields", BrokenFields(chosen)),
                    ("positions", new JsArray(TeamRules.PositionsOfDoc(chosen).Select(p => (JsValue)Js.Obj(
                        ("id", p), ("name", world.PositionName(p)), ("fieldCount", TeamRules.FieldCount(chosen, p)),
                        ("lockedFieldsIfUnstaffed", TeamRules.LockedCount(chosen, p, TeamIndex.Empty())),
                        ("holders", new JsArray(TeamHolders.Holders(world.UsersDoc, p).Select(u => (JsValue)Js.Obj(("id", u.Id), ("name", u.Name)))))))))));
            }
            return result;
        }

        private static string FieldText(string field) => field switch
        {
            "name" => "name is required",
            "versionNumber" => "versionNumber is required",
            "productId" => "productId is required",
            "templateId" => "templateId is required",
            _ => "plannedRelease must be a real date as YYYY-MM-DD"
        };

        private static JsObject Picks(ToolArgs args, JsObject tpl, VersionWorld world)
        {
            var picks = new JsObject();
            JsObject? team = args.OptionalObject("team");
            if (team is null) return picks;
            List<string> used = TeamRules.PositionsOfDoc(tpl);
            var problems = new JsArray();
            foreach (string position in team.Keys)
            {
                if (!used.Contains(position)) { problems.Add(Js.Obj(("positionId", position), ("reason", "the template's fields do not use this position (it uses: " + (used.Count == 0 ? "none" : string.Join(", ", used)) + ")"))); continue; }
                if (team.Get(position) is not JsArray list) throw ToolFailure.Invalid("team." + position + " must be an array of user ids");
                var users = new List<string>();
                foreach (JsValue v in list.Items)
                {
                    string id = v is JsString s ? s.Value.Trim() : throw ToolFailure.Invalid("team." + position + " must hold user ids");
                    if (!users.Contains(id)) users.Add(id);
                }
                foreach (string u in users)
                {
                    string? why = TeamView.WhyNotOffered(world.UsersDoc, u, position, world);
                    if (why is not null) problems.Add(Js.Obj(("positionId", position), ("userId", u), ("reason", why)));
                }
                picks.Set(position, Js.StringArray(users));
            }
            if (problems.Count > 0) throw ToolFailure.Invalid("The team is not acceptable: only positions the template uses, and active, visible users who hold them. Nothing was created.", Js.Obj(("problems", problems)));
            return picks;
        }

        private static async Task<JsObject> CreateAsync(ToolContext ctx)
        {
            string name = Js.Trim(ctx.Args.OptionalString("name") ?? "");
            string number = Js.Trim(ctx.Args.OptionalString("versionNumber") ?? "");
            string productId = ctx.Args.OptionalString("productId") ?? "";
            string templateId = ctx.Args.OptionalString("templateId") ?? "";
            string planned = ctx.Args.OptionalString("plannedRelease") ?? "";
            List<string> bad = VersionFactory.ValidateNewVersion(Js.Obj(("name", name), ("versionNumber", number), ("productId", productId), ("templateId", templateId), ("plannedRelease", planned)));
            if (bad.Count > 0) throw ToolFailure.Invalid(string.Join("; ", bad.Select(FieldText)) + ".", Js.Obj(("fields", Js.StringArray(bad))));
            if (!IdFactory.IsId(productId, "prd")) throw ToolFailure.Invalid("'productId' must be a system id like prd_xxxxxxxx (get_version_create_options)");
            if (!IdFactory.IsId(templateId, "tpl")) throw ToolFailure.Invalid("'templateId' must be a template id like tpl_xxxxxxxx");

            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            if (world.Settings is null) throw new ToolFailure("failed", "The settings cannot be read, so the system and tags cannot be checked.");
            if (!Products(world.Settings).Any(p => Js.IsString(p.Get("id"), productId))) throw ToolFailure.Invalid("Unknown system " + productId + " (see get_version_create_options). Nothing was created.");
            JsArray tagList = Js.Get(world.Settings.Get("tags"), "list") as JsArray ?? new JsArray();
            var tags = new List<string>();
            foreach (JsValue v in ctx.Args.OptionalArray("tags")?.Items ?? new List<JsValue>())
            {
                string tag = v is JsString s ? s.Value : "";
                if (!tagList.Items.Any(x => Js.IsString(Js.Get(x, "id"), tag))) throw ToolFailure.Invalid("Unknown tag '" + tag + "' (see get_settings). Nothing was created.");
                if (!tags.Contains(tag)) tags.Add(tag);
            }

            JsObject tpl = await DataReader.ReadRequiredAsync(ctx.Api, DataReader.TemplatePath(templateId), "Template " + templateId).ConfigureAwait(false);
            if (Js.Truthy(Js.Get(tpl.Get("def"), "hidden"))) throw ToolFailure.Invalid("The template is hidden; a version cannot be opened from it (see get_version_create_options). Nothing was created.");
            JsArray broken = BrokenFields(tpl);
            if (broken.Count > 0) throw ToolFailure.Invalid("A version cannot be opened from this template: " + broken.Count + " field(s) have no valid performers (" + string.Join(", ", broken.Items.Take(3).Select(b => "\"" + Js.ToJsString(Js.Get(b, "label")) + "\"")) + "). Fix the template first. Nothing was created.", Js.Obj(("brokenFields", broken)));
            JsObject picks = Picks(ctx.Args, tpl, world);

            string? duplicate = VersionFactory.FindDuplicate((await DataReader.LoadDirAsync(ctx.Api, "versions").ConfigureAwait(false)).Select(e => new VersionFileEntry(e.File, e.State, e.Doc)), productId, number);
            if (duplicate is not null) throw new ToolFailure("duplicate", "A version with this system and number already exists; nothing was created.", Js.Obj(("file", duplicate)));

            var meta = Js.Obj(("name", name), ("versionNumber", number), ("productId", productId), ("tags", Js.StringArray(tags)), ("plannedRelease", planned), ("jiraLink", ctx.Args.OptionalString("jiraLink") ?? ""), ("notes", ctx.Args.OptionalString("notes") ?? ""));
            JsObject doc;
            try
            {
                doc = VersionFactory.CreateFromTemplate(tpl, meta, ctx.Actor, ctx.Now(), picks, ctx.Rng);
            }
            catch (System.Exception e) when (e is JsTypeError || e is System.InvalidCastException)
            {
                throw new ToolFailure("failed", "The template cannot be copied (" + e.Message + "); it is not changed.");
            }
            return await WriteAsync(ctx, doc, productId, number, world).ConfigureAwait(false);
        }

        private static async Task<JsObject> WriteAsync(ToolContext ctx, JsObject doc, string productId, string number, VersionWorld world)
        {
            for (int attempt = 0; attempt < MaxNewFileTries; attempt++)
            {
                string file = VersionFactory.FileName(productId, number, ctx.Rng);
                JsValue r = await ctx.Api.CallAsync(ctx.Args.DryRun ? "checkCreate" : "createDocument", Js.Obj(("path", "versions/" + file), ("doc", doc))).ConfigureAwait(false);
                string status = Js.AsString(Js.Get(r, "status")) ?? "failed";
                if (status == "exists") continue;
                JsObject summary = Js.Obj(("file", file), ("versionId", doc.Get("id")), ("name", Js.Get(doc.Get("meta"), "name") is JsObject n ? n.Get("value") : null),
                    ("versionNumber", number), ("system", Js.Obj(("id", productId), ("name", world.ProductName(new JsString(productId))))),
                    ("team", TeamView.Team(doc, world)), ("unstaffedPositions", TeamView.Unstaffed(doc, world)), ("managers", TeamView.Managers(doc, world)));
                switch (status)
                {
                    case "created":
                        return Js.Obj(("status", "created"), ("file", file), ("versionId", doc.Get("id")), ("name", summary.Get("name")), ("versionNumber", number), ("system", summary.Get("system")), ("team", summary.Get("team")), ("unstaffedPositions", summary.Get("unstaffedPositions")), ("managers", summary.Get("managers")));
                    case "ok":
                    {
                        JsObject dry = Js.Obj(("status", "dry-run"), ("message", "Nothing was created. The server would accept this version (the real call picks a new random file name and id)."));
                        foreach (string k in summary.Keys) dry.Set(k, summary.Get(k));
                        dry.Set("document", doc);
                        return dry;
                    }
                    case "forbidden":
                        return Js.Obj(("status", "forbidden"), ("message", Js.Get(r, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(r, "reason")), ("denied", Js.Get(r, "denied")))));
                    default:
                        return Js.Obj(("status", "failed"), ("message", Js.Get(r, "error") ?? new JsString("Create failed (" + status + ")")));
                }
            }
            return Js.Obj(("status", "failed"), ("message", "The random file name was taken " + MaxNewFileTries + " times; call again."));
        }
    }
}
