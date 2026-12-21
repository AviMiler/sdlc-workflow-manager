// add_environment, update_environment, set_environment_hidden, move_environment (docs/MCP_STAGE6A_PLAN.md §2): the system-wide environments card of the library screen (js/ui/componentLibraryView.js, components/environments.json): add (the file is created with the first one), rename, hide and restore, reorder. A hidden environment leaves the status columns of the component tables; its data is kept. Who may write (components.manage) is the server's authorizer.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The environment write tools.</summary>
    public static class EnvironmentTools
    {
        private static readonly (string, JsObject) EnvArg = ("environmentId", Schema.Str("Environment id (env_xxxxxxxx) from list_environments"));
        private static readonly (string, JsObject) EnvRevArg = ("rev", Schema.Int("The environment's rev from list_environments; a different current value returns 'conflict'", 1));

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_environment", "Add environment",
                "Add an environment (\"סביבה\", e.g. בדיקות) at the end of the system-wide list. Every visible environment gets a status column in every component table that has statuses. The environments file is created with the first one. Returns environmentId.",
                Schema.Object(Schema.Props(new[] { ("label", Schema.Str("Environment name (up to 200 characters)")) }, Schema.WriteCommon()), "label"), false, false, AddAsync),
            new ToolSpec("update_environment", "Rename environment",
                "Rename an environment.",
                Schema.Object(Schema.Props(new[] { EnvArg, EnvRevArg, ("label", Schema.Str("New name (up to 200 characters)")) }, Schema.WriteCommon()), "environmentId", "rev", "label"), false, false, RenameAsync),
            new ToolSpec("set_environment_hidden", "Hide or restore environment",
                "Hide an environment (\"הסתרה\": its status column leaves every component table; the statuses already set are kept) or restore it. Nothing is deleted.",
                Schema.Object(Schema.Props(new[] { EnvArg, EnvRevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "environmentId", "rev", "hidden"), false, false, HiddenAsync),
            new ToolSpec("move_environment", "Move environment",
                "Move a visible environment to a position among the visible environments (0 = first). The visible environments are renumbered 10, 20, ... and only the ones whose order changes are written. Takes the environments file's rev (fileRev from list_environments): any change since returns 'stale' without writing.",
                Schema.Object(Schema.Props(new[] { ("fileRev", Schema.Int("The environments file's rev (fileRev) from list_environments", 1)), EnvArg, ("toIndex", Schema.Int("New position among the visible environments, 0 = first", 0)) }, Schema.WriteCommon()), "fileRev", "environmentId", "toIndex"), false, false, MoveAsync)
        };

        private static string EnvPath(string id) => "env:" + id;

        private static JsObject Summary(string id, JsValue content) => Js.Obj(("id", id), ("label", Js.Get(content, "label")), ("order", Js.Get(content, "order")), ("hidden", Js.Get(content, "hidden")));

        private static async Task<JsObject> ReadAsync(ToolContext c) =>
            await LibraryAccess.ReadEnvironmentsAsync(c).ConfigureAwait(false) ?? throw ToolFailure.NotFound("There are no environments yet (add_environment creates the first)");

        private static void RequireEnv(JsObject doc, string environmentId)
        {
            if (!ComponentLibrary.EnvironmentsOf(doc).Items.Any(e => Js.IsString(Js.Get(e, "id"), environmentId))) throw ToolFailure.NotFound("No environment " + environmentId + " (list_environments lists them)");
        }

        private static async Task<JsObject> AddAsync(ToolContext c)
        {
            string label = LibraryAccess.Text(c.Args.String("label").Trim(), "label", 200);
            JsObject? doc = await LibraryAccess.ReadEnvironmentsAsync(c).ConfigureAwait(false);
            NewPart part = ComponentLibrary.NewEnvironment(doc, label, c.Rng);
            string path = EnvPath(part.Id);
            if (doc is null)
            {
                JsObject fresh = ComponentLibrary.NewEnvironmentsDoc();
                ((JsObject)fresh.Get("environments")!).Set(part.Id, VersionTracker.Domain.Elements.ElementModel.NewElement(part.Content, c.Actor, c.Now()));
                return await LibraryWriter.CreateAsync(c, DataReader.EnvironmentsPath, fresh, Js.Obj(("environmentId", part.Id), ("environment", Summary(part.Id, part.Content)), ("rev", 1))).ConfigureAwait(false);
            }
            return await LibraryWriter.EditAsync(c, DataReader.EnvironmentsPath, doc, null, (session, extras) =>
            {
                session.Set(path, part.Content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("environmentId", part.Id);
                extras.Set("environment", Summary(part.Id, part.Content));
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> RenameAsync(ToolContext c)
        {
            string environmentId = c.Args.Id("environmentId", "env");
            int rev = c.Args.Int("rev", 1);
            string label = LibraryAccess.Text(c.Args.String("label").Trim(), "label", 200);
            JsObject doc = await ReadAsync(c).ConfigureAwait(false);
            RequireEnv(doc, environmentId);
            return await LibraryWriter.EditAsync(c, DataReader.EnvironmentsPath, doc, null, (session, extras) =>
            {
                string path = EnvPath(environmentId);
                LibraryWriter.CheckRev(session, path, rev, "The environment");
                JsObject content = LibraryAccess.StoredContent(session, path);
                if (Js.IsString(content.Get("label"), label)) extras.Set("message", "The environment already has this name.");
                else
                {
                    content.Set("label", label);
                    session.Set(path, content, c.Args.Note);
                }
                extras.Set("path", path);
                extras.Set("environmentId", environmentId);
                extras.Set("environment", Summary(environmentId, content));
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HiddenAsync(ToolContext c)
        {
            string environmentId = c.Args.Id("environmentId", "env");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            JsObject doc = await ReadAsync(c).ConfigureAwait(false);
            RequireEnv(doc, environmentId);
            return await LibraryWriter.EditAsync(c, DataReader.EnvironmentsPath, doc, null, (session, extras) =>
            {
                string path = EnvPath(environmentId);
                LibraryWriter.CheckRev(session, path, rev, "The environment");
                JsObject content = LibraryAccess.StoredContent(session, path);
                if (Js.StrictEquals(content.Get("hidden"), JsBoolean.Of(hidden))) extras.Set("message", "The environment is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set(path, content, c.Args.Note);
                }
                extras.Set("path", path);
                extras.Set("environmentId", environmentId);
                extras.Set("environment", Summary(environmentId, content));
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> MoveAsync(ToolContext c)
        {
            string environmentId = c.Args.Id("environmentId", "env");
            int fileRev = c.Args.Int("fileRev", 1);
            int toIndex = c.Args.Int("toIndex", 0);
            JsObject doc = await ReadAsync(c).ConfigureAwait(false);
            RequireEnv(doc, environmentId);
            JsArray all = ComponentLibrary.EnvironmentsOf(doc);
            if (Js.Truthy(Js.Get(all.Items.First(e => Js.IsString(Js.Get(e, "id"), environmentId)), "hidden"))) throw ToolFailure.Invalid("The environment " + environmentId + " is hidden; restore it first (set_environment_hidden). Only visible environments are ordered.");
            return await LibraryWriter.EditAsync(c, DataReader.EnvironmentsPath, doc, fileRev, (session, extras) =>
            {
                List<(string Id, double Order)> visible = LibraryAccess.Visible(all);
                if (toIndex >= visible.Count) throw ToolFailure.Invalid("'toIndex' must be 0.." + (visible.Count - 1) + " (there are " + visible.Count + " visible environments)");
                List<OrderChange> changes = ComponentParts.Move(visible, environmentId, toIndex);
                foreach (OrderChange ch in changes) session.Patch(EnvPath(ch.Id), Js.Obj(("order", ch.Order)), c.Args.Note);
                if (changes.Count == 0) extras.Set("message", "The environment is already at this position.");
                extras.Set("moved", new JsArray(changes.Select(ch => (JsValue)Js.Obj(("environmentId", ch.Id), ("order", ch.Order)))));
            }).ConfigureAwait(false);
        }
    }
}
