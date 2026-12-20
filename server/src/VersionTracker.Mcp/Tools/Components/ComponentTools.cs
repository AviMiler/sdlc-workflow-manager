// create_component, clone_component, update_component, set_component_hidden (docs/MCP_STAGE6A_PLAN.md §2): the library screen's "+ רכיב חדש", "שכפול", the editor's name and description, and "הסתרה / שחזור", written as the screen writes them (js/ui/componentLibraryView.js over js/model/componentLibrary.js). The kind is fixed at creation. Nothing is deleted (hiding is undone by hidden:false). Who may write (components.manage) is the server's authorizer.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The component-level library write tools.</summary>
    public static class ComponentTools
    {
        private static readonly (string, JsObject) IdArg = ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) from list_components"));
        private static readonly (string, JsObject) DefRevArg = ("rev", Schema.Int("The component definition's rev (defRev) from get_component_definition; a different current value returns 'conflict'", 1));

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("create_component", "Create component",
                "Create a library component (\"+ רכיב חדש\"). kind: plan (תוכנית עלייה: starts with no sections and the statuses \"לא בוצע\" and \"בוצע\" = done) or form (מידע כללי: starts with no extra fields); the kind can never change. A new component is empty: add sections or extra fields with the other component tools. Templates then choose it. Returns componentId.",
                Schema.Object(Schema.Props(new[] { ("kind", Schema.Enum("plan or form (fixed for good)", "plan", "form")), ("name", Schema.Str("Component name, up to 200 characters")), ("description", Schema.Str("Optional: what the component is for (up to 2000 characters)")) }, Schema.WriteCommon()), "kind", "name"), false, false, CreateAsync),
            new ToolSpec("clone_component", "Clone component",
                "Duplicate a component (\"שכפול\"): the same kind, sections, extra fields and statuses with new ids where the screen makes them, name + \" (עותק)\" unless name is given. Versions' data is not copied. Returns componentId.",
                Schema.Object(Schema.Props(new[] { IdArg, ("name", Schema.Str("Name of the copy")) }, new[] { ("dry_run", Schema.Bool("true = check without creating")) }), "componentId"), false, false, CloneAsync),
            new ToolSpec("update_component", "Update component",
                "Change a component's name and/or description (the editor's \"פרטים\" card). The kind cannot change. Changes show in every version that uses the component.",
                Schema.Object(Schema.Props(new[] { IdArg, DefRevArg, ("name", Schema.Str("New name (up to 200 characters)")), ("description", Schema.Str("New description, \"\" clears it (up to 2000 characters)")) }, Schema.WriteCommon()), "componentId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_component_hidden", "Hide or restore component",
                "Hide a component (\"הסתרה\") or restore it. A hidden component disappears from every version and is not offered to templates; its data in versions is kept and comes back on restore. Nothing is deleted. The result says how many templates list it (the screen asks for confirmation for this reason): check with dry_run and tell the user first.",
                Schema.Object(Schema.Props(new[] { IdArg, DefRevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "componentId", "rev", "hidden"), false, false, HiddenAsync)
        };

        private static async Task<JsObject> CreateAsync(ToolContext c)
        {
            string kind = c.Args.String("kind");
            if (!ComponentCatalog.IsKnownKind(new JsString(kind))) throw ToolFailure.Invalid("'kind' must be plan or form");
            string name = LibraryAccess.Text(c.Args.String("name").Trim(), "name", 200);
            string description = LibraryAccess.Text(c.Args.OptionalString("description") ?? "", "description", 2000);
            JsObject doc = ComponentLibrary.NewComponent(kind, name, description, c.Actor, c.Now(), c.Rng);
            string id = Js.AsString(doc.Get("id"))!;
            return await LibraryWriter.CreateAsync(c, ComponentLibrary.PathOf(id), doc, Js.Obj(("componentId", id), ("kind", kind), ("name", name))).ConfigureAwait(false);
        }

        private static async Task<JsObject> CloneAsync(ToolContext c)
        {
            ComponentFile src = await LibraryAccess.ReadAsync(c, c.Args.Id("componentId", "cmp")).ConfigureAwait(false);
            string? name = c.Args.OptionalString("name")?.Trim();
            if (name is not null && name.Length == 0) throw ToolFailure.Invalid("'name' must not be empty");
            JsObject copy = ComponentLibrary.CloneComponent(src.Doc, c.Actor, c.Now(), c.Rng);
            if (name is not null) ((JsObject)copy.Get("def")!).Set("name", LibraryAccess.Text(name, "name", 200));
            string id = Js.AsString(copy.Get("id"))!;
            return await LibraryWriter.CreateAsync(c, ComponentLibrary.PathOf(id), copy, Js.Obj(("componentId", id), ("copiedFrom", src.Id), ("name", Js.Get(copy.Get("def"), "name")))).ConfigureAwait(false);
        }

        private static async Task<JsObject> UpdateAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            int rev = c.Args.Int("rev", 1);
            string? name = c.Args.OptionalString("name")?.Trim();
            string? description = c.Args.OptionalString("description");
            if (name is null && description is null) throw ToolFailure.Invalid("give name and/or description");
            if (name is not null) { if (name.Length == 0) throw ToolFailure.Invalid("'name' must not be empty"); LibraryAccess.Text(name, "name", 200); }
            if (description is not null) LibraryAccess.Text(description, "description", 2000);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                LibraryWriter.CheckRev(session, "def", rev, "The component definition");
                JsObject content = LibraryAccess.StoredContent(session, "def");
                JsObject before = LibraryAccess.StoredContent(session, "def");
                if (name is not null) content.Set("name", name);
                if (description is not null) content.Set("description", description);
                if (JsonWriter.Stringify(content) == JsonWriter.Stringify(before)) extras.Set("message", "The component already has this name and description.");
                else session.Set("def", content, c.Args.Note);
                extras.Set("path", "def");
                extras.Set("componentId", id);
                extras.Set("component", Js.Obj(("id", id), ("kind", content.Get("kind")), ("name", content.Get("name")), ("description", content.Get("description")), ("hidden", content.Get("hidden"))));
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HiddenAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            JsArray usedBy = await LibraryAccess.UsedByAsync(c, id).ConfigureAwait(false);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                LibraryWriter.CheckRev(session, "def", rev, "The component definition");
                JsObject content = LibraryAccess.StoredContent(session, "def");
                if (Js.StrictEquals(content.Get("hidden"), JsBoolean.Of(hidden))) extras.Set("message", "The component is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set("def", content, c.Args.Note);
                }
                extras.Set("path", "def");
                extras.Set("componentId", id);
                extras.Set("hidden", hidden);
                extras.Set("usedByTemplates", usedBy);
                extras.Set("warnings", new JsArray(hidden ? new JsValue[] { "The component disappears from every version (" + usedBy.Count + " visible template(s) list it); the data in versions is kept and returns when you restore it." } : new JsValue[0]));
            }).ConfigureAwait(false);
        }
    }
}
