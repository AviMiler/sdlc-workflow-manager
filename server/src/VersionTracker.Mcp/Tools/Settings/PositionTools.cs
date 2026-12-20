// add_position, rename_position, set_position_hidden, delete_position, get_position_usage (docs/MCP_STAGE7_PLAN.md §2): the "תפקידים" card of the settings page = the TEAM positions (`settings.positions`, in an old file `settings.roles`) that field performers and the version team use. NOT permission roles (those are never reachable here). Add takes no rev; rename, hide and delete take the list's rev from get_settings revs.positions. delete_position is irreversible and guarded as on the page (refused while users, templates or active versions reference it; confirm=true; destructiveHint). Who may do it (settings.manage) is the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Settings;
using VersionTracker.Domain.Team;
using VersionTracker.Mcp.Tools.Templates;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Settings
{
    /// <summary>The position (team role) tools.</summary>
    public static class PositionTools
    {
        private static readonly (string, JsObject) IdArg = ("positionId", Schema.Str("Position id (get_settings positions[].id), e.g. team_lead"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Rev("The positions list's rev from get_settings revs.positions (null only when the list was never written)"));
        private const string NotPermissionRole = " This is a team position (תפקיד), not a permission role.";

        private static ToolSpec Tool(string name, string title, string description, (string, JsObject)[] props, string[] required, System.Func<ToolContext, Task<JsObject>> run, bool destructive = false) =>
            new ToolSpec(name, title, description, Schema.Object(Schema.Props(props, Schema.WriteCommon()), required), false, destructive, run);

        /// <summary>The five tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("get_position_usage", "Position usage", "What still references a team position, as the page counts before it allows a delete: users holding it, templates and active versions whose visible fields name it as a performer (or, in a version, whose team has someone in it). Hidden users, stages and fields and archived versions are not counted; unreadable files are reported.",
                Schema.Object(new[] { IdArg }, "positionId"), true, false, UsageAsync),
            Tool("add_position", "Add position", "Add a team position (תפקיד) that field performers and the version team can use: positionId = lower-case Latin letters, digits and underscore starting with a letter (not constructor / prototype), name = display name. The id is permanent and cannot be reused after a delete. A name another position has comes back as a warning. Returns the list's new rev. Needs settings.manage (the server decides)." + NotPermissionRole,
                new[] { ("positionId", Schema.Str("New position id, e.g. team_lead")), ("name", Schema.Str("Display name")) }, new[] { "positionId", "name" }, AddAsync),
            Tool("rename_position", "Rename position", "Change the display name of a team position (its id stays). rev = get_settings revs.positions. Needs settings.manage." + NotPermissionRole,
                new[] { IdArg, RevArg, ("name", Schema.Str("New display name")) }, new[] { "positionId", "rev", "name" }, RenameAsync),
            Tool("set_position_hidden", "Hide or restore position", "Hide a team position (the safe way to retire it: users, templates and versions keep working with it; new fields cannot name it) or restore it. Hiding returns the usage counts. rev = get_settings revs.positions. Needs settings.manage." + NotPermissionRole,
                new[] { IdArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, new[] { "positionId", "rev", "hidden" }, HideAsync),
            Tool("delete_position", "Delete position", "Permanently delete a team position. Refused (invalid, code in_use, with the usage counts) while users, templates or active versions reference it; archived versions, hidden stages and fields and hidden users are not checked, so hiding is safer. Needs confirm=true (not with dry_run). rev = get_settings revs.positions. Needs settings.manage." + NotPermissionRole,
                new[] { IdArg, RevArg, ("confirm", Schema.Bool("Must be true to delete (permanent); ask the user first. Not needed with dry_run")) }, new[] { "positionId", "rev" }, DeleteAsync, true)
        };

        private static JsValue Existing(JsObject settings, string id) => SettingsWriter.Find(SettingsOps.PositionList(settings), id) ?? throw ToolFailure.NotFound("No position " + id + " (get_settings lists the positions)");

        /// <summary>The page's reference counts over the users, the templates and the active versions; files that cannot be read (or hold a damaged stage list) are counted apart.</summary>
        private static async Task<(RoleUsage Usage, int Unreadable)> LoadUsageAsync(ToolContext ctx, string id)
        {
            int unreadable = 0;
            async Task<List<JsObject>> DocsAsync(string dir)
            {
                var docs = new List<JsObject>();
                foreach (DirEntry e in await DataReader.LoadDirAsync(ctx.Api, dir).ConfigureAwait(false))
                {
                    if (e.State != "ok" || e.Doc is null) { unreadable++; continue; }
                    try
                    {
                        SettingsOps.DocUsesRole(e.Doc, id);
                        docs.Add(e.Doc);
                    }
                    catch (JsTypeError)
                    {
                        unreadable++;
                    }
                }
                return docs;
            }
            List<JsObject> templates = await DocsAsync("templates").ConfigureAwait(false);
            List<JsObject> versions = await DocsAsync("versions").ConfigureAwait(false);
            return (SettingsOps.UsageOf(id, ctx.Gate.UsersDoc, templates, versions), unreadable);
        }

        private static JsObject UsageText(RoleUsage u, int unreadable) => Js.Obj(("usage", u.ToJs()), ("unreadableFiles", unreadable));

        private static void CopyTo(JsObject target, JsObject source)
        {
            foreach (string k in source.Keys) target.Set(k, source.Get(k));
        }

        private static async Task<JsObject> UsageAsync(ToolContext ctx)
        {
            string id = ctx.Args.String("positionId");
            JsObject settings = await DataReader.ReadRequiredAsync(ctx.Api, VersionTracker.Domain.Config.ConfigDefaults.SettingsPath, "Settings").ConfigureAwait(false);
            JsValue position;
            try
            {
                position = Existing(settings, id);
            }
            catch (JsTypeError)
            {
                throw new ToolFailure("failed", "The settings file has no position list; it is not changed. Ask the user to repair config/settings.json.");
            }
            (RoleUsage usage, int unreadable) = await LoadUsageAsync(ctx, id).ConfigureAwait(false);
            JsObject o = Js.Obj(("status", "ok"), ("positionId", id), ("name", Js.Get(position, "name")), ("hidden", Js.Truthy(Js.Get(position, "hidden"))), ("inUse", usage.InUse));
            CopyTo(o, UsageText(usage, unreadable));
            o.Set("notCounted", Js.StringArray(new[] { "archived versions", "hidden stages and fields", "hidden users" }));
            return o;
        }

        private static Task<JsObject> AddAsync(ToolContext ctx)
        {
            string id = ctx.Args.String("positionId");
            string name = ctx.Args.String("name");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                if (!TeamRules.IsPositionId(new JsString(id))) throw ToolFailure.Invalid("'positionId' must be lower-case Latin letters, digits and underscore, starting with a letter, and not constructor or prototype (like team_lead)", Js.Obj(("code", "id")));
                SettingsChange c = SettingsOps.AddRole(session.Base, id, name);
                if (!c.Ok) throw SettingsWriter.Problem(c, "position", c.Error == "id" ? "positionId" : id);
                string path = SettingsOps.PositionsPath(session.Base);
                var warnings = new JsArray();
                foreach (JsValue other in SettingsOps.PositionList(session.Base).Items)
                    if (SettingsOps.SameName(Js.Get(other, "name"), name)) warnings.Add("Another position (" + Js.ToJsString(Js.Get(other, "id")) + ") has the same name; the page allows it, so the change is saved.");
                session.Set(path, c.Content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("positionId", id);
                extras.Set("name", Js.Trim(name));
                extras.Set("warnings", warnings);
            });
        }

        private static Task<JsObject> RenameAsync(ToolContext ctx)
        {
            string id = ctx.Args.String("positionId");
            int? rev = ctx.Args.Rev();
            string name = ctx.Args.String("name");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue p = Existing(session.Base, id);
                extras.Set("positionId", id);
                string clean = Js.Trim(name);
                if (Js.IsString(Js.Get(p, "name"), clean)) { extras.Set("name", clean); extras.Set("message", "The position already has this name."); return; }
                string path = SettingsOps.PositionsPath(session.Base);
                FieldAccess.CheckRev(session.Base, path, rev, "The positions list");
                SettingsChange c = SettingsOps.RenameRole(session.Base, id, name);
                if (!c.Ok) throw SettingsWriter.Problem(c, "position", id);
                session.Set(path, c.Content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("previousName", Js.Get(p, "name"));
                extras.Set("name", clean);
            });
        }

        private static async Task<JsObject> HideAsync(ToolContext ctx)
        {
            string id = ctx.Args.String("positionId");
            int? rev = ctx.Args.Rev();
            bool hidden = ctx.Args.Bool("hidden");
            JsObject? counted = null;
            if (hidden)
            {
                (RoleUsage u, int bad) = await LoadUsageAsync(ctx, id).ConfigureAwait(false);
                counted = UsageText(u, bad);
            }
            return await SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue p = Existing(session.Base, id);
                extras.Set("positionId", id);
                extras.Set("hidden", hidden);
                if (Js.Truthy(Js.Get(p, "hidden")) == hidden) { extras.Set("message", hidden ? "The position is already hidden." : "The position is not hidden."); return; }
                string path = SettingsOps.PositionsPath(session.Base);
                FieldAccess.CheckRev(session.Base, path, rev, "The positions list");
                SettingsChange c = SettingsOps.SetRoleHidden(session.Base, id, hidden);
                if (!c.Ok) throw SettingsWriter.Problem(c, "position", id);
                session.Set(path, c.Content, ctx.Args.Note);
                extras.Set("path", path);
                if (counted is not null) CopyTo(extras, counted);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> DeleteAsync(ToolContext ctx)
        {
            string id = ctx.Args.String("positionId");
            int? rev = ctx.Args.Rev();
            TemplateWriter.RequireConfirm(ctx);
            (RoleUsage usage, int unreadable) = await LoadUsageAsync(ctx, id).ConfigureAwait(false);
            return await SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue p = Existing(session.Base, id);
                string path = SettingsOps.PositionsPath(session.Base);
                FieldAccess.CheckRev(session.Base, path, rev, "The positions list");
                SettingsChange c = SettingsOps.DeleteRole(session.Base, id, usage);
                if (!c.Ok)
                {
                    JsObject details = UsageText(usage, unreadable);
                    details.Set("code", "in_use");
                    throw ToolFailure.Invalid("The position is still used by " + usage.Users + " users, " + usage.Templates + " templates and " + usage.Versions + " active versions; hide it instead (set_position_hidden)", details);
                }
                session.Set(path, c.Content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("positionId", id);
                extras.Set("name", Js.Get(p, "name"));
                CopyTo(extras, UsageText(usage, unreadable));
                var warnings = new JsArray(new JsValue[] { "Not checked: archived versions, hidden stages and fields, hidden users. Do not add a position with this id again." });
                if (unreadable > 0) warnings.Add(unreadable + " files could not be read and were not checked.");
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }
    }
}
