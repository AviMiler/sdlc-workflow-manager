// add_tag, rename_tag, delete_tag (docs/MCP_STAGE7_PLAN.md §2): the tags card of the settings page (the settings.tags list, one element for all tags; a file saved before tags existed has none). Add takes no rev; rename and delete take the list's rev from get_settings revs.tags. delete_tag is the one irreversible tag action (a deleted tag stops showing on the versions that still hold its id, and a new tag gets a new id): confirm=true and destructiveHint. Who may do it (products.manage) is the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Settings;
using VersionTracker.Mcp.Tools.Templates;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Settings
{
    /// <summary>The tag tools.</summary>
    public static class TagTools
    {
        private static readonly (string, JsObject) TagIdArg = ("tagId", Schema.Str("Tag id (tag_xxxxxxxx, get_settings tags[].id)"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Rev("The tags list's rev from get_settings revs.tags (null when no tag was ever saved)"));

        private static ToolSpec Tool(string name, string title, string description, (string, JsObject)[] props, string[] required, System.Func<ToolContext, Task<JsObject>> run, bool destructive = false) =>
            new ToolSpec(name, title, description, Schema.Object(Schema.Props(props, Schema.WriteCommon()), required), false, destructive, run);

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            Tool("add_tag", "Add tag", "Add a tag to the catalog versions can be tagged with (as the tags card): a name, trimmed; another tag with the same name, ignoring case, is refused. Returns tagId and the tags list's new rev. Needs products.manage (the server decides).",
                new[] { ("name", Schema.Str("Tag name")) }, new[] { "name" }, AddAsync),
            Tool("rename_tag", "Rename tag", "Rename a tag. rev = get_settings revs.tags. A name another tag has is refused; the same name is unchanged. Needs products.manage.",
                new[] { TagIdArg, RevArg, ("name", Schema.Str("New name")) }, new[] { "tagId", "rev", "name" }, RenameAsync),
            Tool("delete_tag", "Delete tag", "Permanently delete a tag from the catalog (tags have no hide). Versions that hold its id keep the id but stop showing it; adding the tag again gives a new id. Needs confirm=true (not with dry_run); the result says how many active versions hold it. rev = get_settings revs.tags. Needs products.manage.",
                new[] { TagIdArg, RevArg, ("confirm", Schema.Bool("Must be true to delete (permanent); ask the user first. Not needed with dry_run")) }, new[] { "tagId", "rev" }, DeleteAsync, true)
        };

        private static Task<JsObject> AddAsync(ToolContext ctx)
        {
            string name = ctx.Args.String("name");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                SettingsChange c = SettingsOps.AddTag(session.Base, name, ctx.Rng);
                if (!c.Ok) throw SettingsWriter.Problem(c, "tag", Js.Trim(name));
                session.Set("tags", c.Content, ctx.Args.Note);
                extras.Set("path", "tags");
                extras.Set("tagId", c.Id!);
                extras.Set("name", Js.Trim(name));
            });
        }

        private static JsValue Existing(JsObject settings, string id) => SettingsWriter.Find(SettingsOps.TagsOf(settings), id) ?? throw ToolFailure.NotFound("No tag " + id + " (get_settings lists the tags)");

        private static Task<JsObject> RenameAsync(ToolContext ctx)
        {
            string id = ctx.Args.Id("tagId", "tag");
            int? rev = ctx.Args.Rev();
            string name = ctx.Args.String("name");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue tag = Existing(session.Base, id);
                extras.Set("tagId", id);
                string clean = Js.Trim(name);
                if (Js.IsString(Js.Get(tag, "name"), clean)) { extras.Set("name", clean); extras.Set("message", "The tag already has this name."); return; }
                FieldAccess.CheckRev(session.Base, "tags", rev, "The tags list");
                SettingsChange c = SettingsOps.RenameTag(session.Base, id, name);
                if (!c.Ok) throw SettingsWriter.Problem(c, "tag", clean);
                session.Set("tags", c.Content, ctx.Args.Note);
                extras.Set("path", "tags");
                extras.Set("previousName", Js.Get(tag, "name"));
                extras.Set("name", clean);
            });
        }

        private static async Task<JsObject> DeleteAsync(ToolContext ctx)
        {
            string id = ctx.Args.Id("tagId", "tag");
            int? rev = ctx.Args.Rev();
            TemplateWriter.RequireConfirm(ctx);
            int holders = 0;
            foreach (DirEntry v in await DataReader.LoadDirAsync(ctx.Api, "versions").ConfigureAwait(false))
                if ((v.Doc?.Get("meta") as JsObject)?.Get("tags") is JsObject el && el.Get("value") is JsArray tags && tags.Items.Any(t => Js.IsString(t, id))) holders++;
            return await SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                JsValue tag = Existing(session.Base, id);
                FieldAccess.CheckRev(session.Base, "tags", rev, "The tags list");
                SettingsChange c = SettingsOps.DeleteTag(session.Base, id);
                if (!c.Ok) throw SettingsWriter.Problem(c, "tag", id);
                session.Set("tags", c.Content, ctx.Args.Note);
                extras.Set("path", "tags");
                extras.Set("tagId", id);
                extras.Set("name", Js.Get(tag, "name"));
                extras.Set("activeVersionsHoldingIt", holders);
                extras.Set("warnings", new JsArray(new JsValue[] { "Archived versions were not counted; every version that holds this tag id stops showing it." }));
            }).ConfigureAwait(false);
        }
    }
}
