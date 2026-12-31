// add_system, rename_system, set_system_hidden, add_system_owner, remove_system_owner, add_system_team_lead, remove_system_team_lead (docs/MCP_STAGE7_PLAN.md §2): the "מערכות" card of the settings page (the settings.products list, one element for all systems; a system owner is its own element owner:<prd>:<usr> that removal hides, a team lead (display only) the same as lead:<prd>:<usr>; the delete_system* tools are in Tools/Delete). Add and the owner and team lead tools take no rev (they add to / set one state of the latest file); rename and hide take the list's rev from get_settings revs.systems (a different rev = conflict, never an overwrite). Who may do it (products.manage) is the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Settings;
using VersionTracker.Domain.Users;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Settings
{
    /// <summary>The system tools.</summary>
    public static class SystemTools
    {
        private static readonly (string, JsObject) SystemIdArg = ("systemId", Schema.Str("System id (prd_xxxxxxxx, get_settings systems[].id)"));
        private static readonly (string, JsObject) UserIdArg = ("userId", Schema.Str("User id (usr_xxxxxxxx, list_users)"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Rev("The systems list's rev from get_settings revs.systems (null only when the list was never written)"));

        private static ToolSpec Tool(string name, string title, string description, (string, JsObject)[] props, string[] required, System.Func<ToolContext, Task<JsObject>> run) =>
            new ToolSpec(name, title, description, Schema.Object(Schema.Props(props, Schema.WriteCommon()), required), false, false, run);

        /// <summary>The seven tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            Tool("add_system", "Add system", "Add a system (מערכת) to the settings, as the \"+ הוספה\" of the systems card: a name (trimmed; another system with the same name, ignoring case, is refused). The new system is visible with no owners. Returns systemId and the systems list's new rev. Needs the products.manage permission (the server decides).",
                new[] { ("name", Schema.Str("System name")) }, new[] { "name" }, AddAsync),
            Tool("rename_system", "Rename system", "Rename a system (hidden ones too). rev = get_settings revs.systems. A name another system already has (ignoring case) is refused, as on the page. A name equal to the current one is unchanged. Needs products.manage.",
                new[] { SystemIdArg, RevArg, ("name", Schema.Str("New name")) }, new[] { "systemId", "rev", "name" }, RenameAsync),
            Tool("set_system_hidden", "Hide or restore system", "Hide a system (it can no longer be chosen for new versions; versions keep it) or restore it. Deletes nothing (delete_system does). rev = get_settings revs.systems. Needs products.manage.",
                new[] { SystemIdArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "systemId", "rev", "hidden" }, HideAsync),
            Tool("add_system_owner", "Add system owner", "Make a user an owner of a visible system (adds; never replaces the other owners). An owner manages every version of the system and is the only one (besides users with all-scope) who opens versions in it. The user must be active and not hidden. An owner who was removed is restored. Already an owner = unchanged. No rev needed. Needs products.manage.",
                new[] { SystemIdArg, UserIdArg }, new[] { "systemId", "userId" }, AddOwnerAsync),
            Tool("remove_system_owner", "Remove system owner", "Remove a user from the owners of a visible system (the owner entry is hidden; delete_system_owner deletes it). Not an owner = unchanged. Warns when the system is left without an owner. No rev needed. Needs products.manage.",
                new[] { SystemIdArg, UserIdArg }, new[] { "systemId", "userId" }, RemoveOwnerAsync),
            Tool("add_system_team_lead", "Add system team lead", "Make a user a team lead (ראש צוות) of a visible system (adds; never replaces the other leads). Display only: a lead gets no permission; the system's versions count as theirs ('mine'). The user must be active, not hidden and hold the products.manage permission through positions or direct roles (anyone when permissions were never set up). A removed lead is restored. Already a lead = unchanged. No rev needed. Needs products.manage.",
                new[] { SystemIdArg, UserIdArg }, new[] { "systemId", "userId" }, AddLeadAsync),
            Tool("remove_system_team_lead", "Remove system team lead", "Remove a user from the team leads of a visible system (the entry is hidden; delete_system_team_lead deletes it). Not a lead = unchanged. No rev needed. Needs products.manage.",
                new[] { SystemIdArg, UserIdArg }, new[] { "systemId", "userId" }, RemoveLeadAsync)
        };

        private static JsValue? VisibleSystem(JsObject settings, string id, bool mustBeVisible)
        {
            JsValue p = SettingsWriter.Find(SettingsOps.ProductList(settings), id) ?? throw ToolFailure.NotFound("No system " + id + " (get_settings lists the systems)");
            if (mustBeVisible && Js.Truthy(Js.Get(p, "hidden"))) throw ToolFailure.Invalid("The system " + id + " is hidden: restore it first (set_system_hidden), as the page shows owners of visible systems only");
            return p;
        }

        private static Task<JsObject> AddAsync(ToolContext ctx)
        {
            string name = ctx.Args.String("name");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                SettingsChange c = SettingsOps.AddProduct(session.Base, name, ctx.Rng);
                if (!c.Ok) throw SettingsWriter.Problem(c, "system", Js.Trim(name));
                session.Set("products", c.Content, ctx.Args.Note);
                extras.Set("path", "products");
                extras.Set("systemId", c.Id!);
                extras.Set("name", Js.Trim(name));
            });
        }

        private static Task<JsObject> RenameAsync(ToolContext ctx)
        {
            string id = ctx.Args.Id("systemId", "prd");
            int? rev = ctx.Args.Rev();
            string name = ctx.Args.String("name");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue p = VisibleSystem(session.Base, id, false)!;
                extras.Set("systemId", id);
                string clean = Js.Trim(name);
                if (Js.IsString(Js.Get(p, "name"), clean)) { extras.Set("name", clean); extras.Set("message", "The system already has this name."); return; }
                FieldAccess.CheckRev(session.Base, "products", rev, "The systems list");
                SettingsChange c = SettingsOps.RenameProduct(session.Base, id, name);
                if (!c.Ok) throw SettingsWriter.Problem(c, "system", c.Error == "duplicate" ? clean : id);
                session.Set("products", c.Content, ctx.Args.Note);
                extras.Set("path", "products");
                extras.Set("previousName", Js.Get(p, "name"));
                extras.Set("name", clean);
            });
        }

        private static Task<JsObject> HideAsync(ToolContext ctx)
        {
            string id = ctx.Args.Id("systemId", "prd");
            int? rev = ctx.Args.Rev();
            bool hidden = ctx.Args.Bool("hidden");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue p = VisibleSystem(session.Base, id, false)!;
                extras.Set("systemId", id);
                extras.Set("hidden", hidden);
                if (Js.Truthy(Js.Get(p, "hidden")) == hidden) { extras.Set("message", hidden ? "The system is already hidden." : "The system is not hidden."); return; }
                FieldAccess.CheckRev(session.Base, "products", rev, "The systems list");
                SettingsChange c = SettingsOps.SetProductHidden(session.Base, id, hidden);
                if (!c.Ok) throw SettingsWriter.Problem(c, "system", id);
                session.Set("products", c.Content, ctx.Args.Note);
                extras.Set("path", "products");
            });
        }

        /// <summary>The element at settings.owners / settings.leads ["prd:usr"]: null when absent; a damaged (non-object) entry is a failure, not something to overwrite.</summary>
        private static JsObject? PersonElement(JsObject settings, string map, string systemId, string userId)
        {
            JsValue? el = (settings.Get(map) as JsObject)?.Get(systemId + ":" + userId);
            if (el is null) return null;
            return el as JsObject ?? throw new ToolFailure("failed", "The " + map + " entry " + systemId + ":" + userId + " in the settings file is damaged; it is not changed. Ask the user to repair config/settings.json.");
        }

        private static Task<JsObject> AddOwnerAsync(ToolContext ctx)
        {
            string systemId = ctx.Args.Id("systemId", "prd");
            string userId = ctx.Args.Id("userId", "usr");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                VisibleSystem(session.Base, systemId, true);
                JsObject user = PermissionRules.UserRecord(ctx.Gate.UsersDoc, new JsString(userId)) ?? throw ToolFailure.NotFound("No user " + userId + " (list_users)");
                if (Js.Truthy(user.Get("hidden")) || UserRules.StatusOf(user) != "active") throw ToolFailure.Invalid("User " + userId + " is not an active, visible user: the page offers only those as owners (list_users)");
                extras.Set("systemId", systemId);
                extras.Set("userId", userId);
                JsObject? el = PersonElement(session.Base, "owners", systemId, userId);
                if (el is not null && !Js.Truthy(el.Get("hidden"))) { extras.Set("message", "The user is already an owner of this system."); return; }
                string path = SettingsOps.OwnerPath(systemId, userId);
                session.Set(path, SettingsOps.OwnerContent(false), ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("owners", Js.StringArray(VersionAccess.OwnersOf(session.Working, new JsString(systemId))));
            });
        }

        private static Task<JsObject> RemoveOwnerAsync(ToolContext ctx)
        {
            string systemId = ctx.Args.Id("systemId", "prd");
            string userId = ctx.Args.Id("userId", "usr");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                VisibleSystem(session.Base, systemId, true);
                extras.Set("systemId", systemId);
                extras.Set("userId", userId);
                JsObject? el = PersonElement(session.Base, "owners", systemId, userId);
                if (el is null || Js.Truthy(el.Get("hidden"))) { extras.Set("message", "The user is not an owner of this system."); return; }
                string path = SettingsOps.OwnerPath(systemId, userId);
                session.Set(path, SettingsOps.OwnerContent(true), ctx.Args.Note);
                List<string> left = VersionAccess.OwnersOf(session.Working, new JsString(systemId));
                extras.Set("path", path);
                extras.Set("owners", Js.StringArray(left));
                extras.Set("warnings", new JsArray(left.Count == 0 ? new JsValue[] { "The system has no owner now: only users with all-scope can open versions in it." } : new JsValue[0]));
            });
        }

        private static async Task<JsObject> AddLeadAsync(ToolContext ctx)
        {
            string systemId = ctx.Args.Id("systemId", "prd");
            string userId = ctx.Args.Id("userId", "usr");
            ReadDoc perms = await DataReader.ReadAsync(ctx.Api, DataReader.PermissionsPath).ConfigureAwait(false);
            return await SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                VisibleSystem(session.Base, systemId, true);
                JsObject user = PermissionRules.UserRecord(ctx.Gate.UsersDoc, new JsString(userId)) ?? throw ToolFailure.NotFound("No user " + userId + " (list_users)");
                extras.Set("systemId", systemId);
                extras.Set("userId", userId);
                JsObject? el = PersonElement(session.Base, "leads", systemId, userId);
                if (el is not null && !Js.Truthy(el.Get("hidden"))) { extras.Set("message", "The user is already a team lead of this system."); return; }
                if (!VersionAccess.MayBeLead(user, perms.Doc, perms.State)) throw ToolFailure.Invalid("User " + userId + " cannot be a team lead: only an active, visible user who holds products.manage (the page offers only those)");
                string path = SettingsOps.LeadPath(systemId, userId);
                session.Set(path, SettingsOps.OwnerContent(false), ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("teamLeads", Js.StringArray(VersionAccess.LeadsOf(session.Working, new JsString(systemId))));
            }).ConfigureAwait(false);
        }

        private static Task<JsObject> RemoveLeadAsync(ToolContext ctx)
        {
            string systemId = ctx.Args.Id("systemId", "prd");
            string userId = ctx.Args.Id("userId", "usr");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                VisibleSystem(session.Base, systemId, true);
                extras.Set("systemId", systemId);
                extras.Set("userId", userId);
                JsObject? el = PersonElement(session.Base, "leads", systemId, userId);
                if (el is null || Js.Truthy(el.Get("hidden"))) { extras.Set("message", "The user is not a team lead of this system."); return; }
                string path = SettingsOps.LeadPath(systemId, userId);
                session.Set(path, SettingsOps.OwnerContent(true), ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("teamLeads", Js.StringArray(VersionAccess.LeadsOf(session.Working, new JsString(systemId))));
            });
        }
    }
}
