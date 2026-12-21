// add_linked_screen, update_linked_screen, set_linked_screen_hidden (docs/MCP_STAGE5_PLAN.md §2): the linked screens of the team notebook ("מסכים" tab), written as its panel writes them (js/ui/screensPanel.js over js/model/linkedScreens.js): a new screen goes last, the address must be an http(s) address (the one shared guard, no embedded credentials), "removing" a screen hides it. Linked screens are shared by everyone. Each edit of an existing screen needs its rev; a different rev in the file is a conflict, never an overwrite. Who may write (version.screens.edit) is the server's authorizer.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The linked screen tools.</summary>
    public static class LinkedScreenTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ScreenArg = ("screenId", Schema.Str("Linked screen id (scr_xxxxxxxx) from get_linked_screens"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Int("The screen's rev from get_linked_screens; a different current value returns 'conflict'", 1));

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_linked_screen", "Add linked screen",
                "Add a linked screen (a name and an http:// or https:// address of an outside system, \"+ הוספת מסך\") at the end of the version's notebook. Any other kind of address (a drive path, javascript:, an address with a user name or password) is refused. Returns screenId.",
                Schema.Object(Schema.Props(new[] { FileArg, ("name", Schema.Str("Screen name")), ("url", Schema.Str("http:// or https:// address")) }, Schema.WriteCommon()), "file", "name", "url"), false, false, AddAsync),
            new ToolSpec("update_linked_screen", "Update linked screen",
                "Change a linked screen's name and/or address (\"עריכה\"). Works on a hidden screen too.",
                Schema.Object(Schema.Props(new[] { FileArg, ScreenArg, RevArg, ("name", Schema.Str("New name")), ("url", Schema.Str("New http:// or https:// address")) }, Schema.WriteCommon()), "file", "screenId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_linked_screen_hidden", "Hide or restore linked screen",
                "Hide a linked screen (\"הסתרה\") or restore it. Nothing is deleted.",
                Schema.Object(Schema.Props(new[] { FileArg, ScreenArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "file", "screenId", "rev", "hidden"), false, false, HiddenAsync)
        };

        private static JsObject Summary(string id, JsValue content) => Js.Obj(("id", id), ("name", Js.Get(content, "name")), ("url", Js.Get(content, "url")), ("hidden", Js.Truthy(Js.Get(content, "hidden"))), ("order", Js.Get(content, "order")));

        private static string Path(string id) => "screen:" + id;

        private static Task<JsObject> AddAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string name = c.Args.String("name");
            string url = c.Args.String("url");
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                NotebookAccess.RequireValid(LinkedScreens.Validate(name, url), "linked screen");
                NewScreen created = LinkedScreens.New(session.Working, name, url, c.Rng);
                session.Set(Path(created.Id), created.Content, c.Args.Note);
                extras.Set("path", Path(created.Id));
                extras.Set("screenId", created.Id);
                extras.Set("screen", Summary(created.Id, created.Content));
                extras.Set("warnings", new JsArray());
            });
        }

        private static Task<JsObject> UpdateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string screenId = c.Args.Id("screenId", "scr");
            int rev = c.Args.Int("rev", 1);
            string? name = c.Args.OptionalString("name");
            string? url = c.Args.OptionalString("url");
            if (name is null && url is null) throw ToolFailure.Invalid("give name and/or url");
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                ScreenRow screen = NotebookAccess.FindScreen(session.Base, screenId);
                FieldAccess.CheckRev(session.Base, Path(screenId), rev, "The linked screen");
                JsObject content = LinkedScreens.ContentOf(screen.Element);
                string newName = name is null ? screen.Name : name.Trim();
                string newUrl = url is null ? screen.Url : url.Trim();
                NotebookAccess.RequireValid(LinkedScreens.Validate(newName, newUrl), "linked screen");
                if (newName == screen.Name && newUrl == screen.Url) extras.Set("message", "The screen already has this name and address.");
                else
                {
                    content.Set("name", newName);
                    content.Set("url", newUrl);
                    session.Set(Path(screenId), content, c.Args.Note);
                }
                extras.Set("path", Path(screenId));
                extras.Set("screenId", screenId);
                extras.Set("screen", Summary(screenId, content));
                extras.Set("warnings", new JsArray());
            });
        }

        private static Task<JsObject> HiddenAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string screenId = c.Args.Id("screenId", "scr");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                ScreenRow screen = NotebookAccess.FindScreen(session.Base, screenId);
                FieldAccess.CheckRev(session.Base, Path(screenId), rev, "The linked screen");
                JsObject content = LinkedScreens.ContentOf(screen.Element);
                if (screen.Hidden == hidden) extras.Set("message", "The screen is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set(Path(screenId), content, c.Args.Note);
                }
                extras.Set("path", Path(screenId));
                extras.Set("screenId", screenId);
                extras.Set("screen", Summary(screenId, content));
                extras.Set("warnings", new JsArray());
            });
        }
    }
}
