// add_component_block, update_component_block, set_component_block_hidden, move_component_block (free-form builder round 2): the blocks of a component as the builder writes them (js/ui/componentEditor.js over js/model/componentLibrary.js / componentBlocks.js): `block:<blk>` = {type, title, order, hidden, config}; a field group's config is {layout, fields}, a table's {columns, numbered, statuses}. A block's type never changes; a saved block is hidden, never deleted. Who may write (components.manage) is the server's authorizer.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Presentation;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The block write tools of the library.</summary>
    public static class ComponentBlockTools
    {
        internal static readonly (string, JsObject) IdArg = ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) from list_components"));
        internal static readonly (string, JsObject) BlockArg = ("blockId", Schema.Str("Block id (blk_xxxxxxxx) from get_component_definition"));
        internal static readonly (string, JsObject) BlockRevArg = ("rev", Schema.Int("The block's rev from get_component_definition (blocks[].rev); a different current value returns 'conflict'", 1));

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_component_block", "Add block",
                "Add a block at the end of a component (\"הוספת בלוק\"): type fields (קבוצת שדות: fields in 1, 2 or 3 columns) or table (טבלה: columns you define, rows added in each version, optional row numbers, optional statuses per environment). The type never changes. title is optional. A field group may start with fields, a table with columns and statuses (the same lists set_component_fields / set_component_columns / set_component_statuses take); otherwise it starts empty. Returns blockId.",
                Schema.Object(Schema.Props(new[] { IdArg, ("type", Schema.Enum("Block type (fixed for good)", "fields", "table")), ("title", Schema.Str("Optional title shown above the block (up to 200 characters)")),
                    ("layout", Schema.Int("Field groups only: 1, 2 or 3 columns (default 1)", 1)), ("numbered", Schema.Bool("Tables only: show a row-number column (default false)")),
                    ("fields", ComponentBlockListTools.FieldsSchema()), ("columns", ComponentBlockListTools.ColumnsSchema()), ("statuses", ComponentBlockListTools.StatusesSchema()) }, Schema.WriteCommon()), "componentId", "type"), false, false, AddAsync),
            new ToolSpec("update_component_block", "Update block",
                "Change a block's title, a field group's layout (1, 2 or 3 columns) or a table's row numbers. Give at least one. The type cannot change. Fields, columns and statuses have their own tools; hiding is set_component_block_hidden.",
                Schema.Object(Schema.Props(new[] { IdArg, BlockArg, BlockRevArg, ("title", Schema.Str("New title, \"\" clears it")), ("layout", Schema.Int("Field groups only: 1, 2 or 3", 1)), ("numbered", Schema.Bool("Tables only: row numbers on / off")) }, Schema.WriteCommon()), "componentId", "blockId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_component_block_hidden", "Hide or restore block",
                "Hide a block (\"הסתרה\": it disappears from every version's tab; its values and rows stay saved in the versions) or restore it. Nothing is deleted.",
                Schema.Object(Schema.Props(new[] { IdArg, BlockArg, BlockRevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "componentId", "blockId", "rev", "hidden"), false, false, HiddenAsync),
            new ToolSpec("move_component_block", "Move block",
                "Move a visible block to a position among the visible blocks (0 = first), like the builder's move up / down. The visible blocks are renumbered 10, 20, ... and only the ones whose order changes are written. Takes the file's rev (fileRev from get_component_definition): any change to the file since returns 'stale' without writing.",
                Schema.Object(Schema.Props(new[] { IdArg, ("fileRev", Schema.Int("The component file's rev (fileRev) from get_component_definition", 1)), BlockArg, ("toIndex", Schema.Int("New position among the visible blocks, 0 = first", 0)) }, Schema.WriteCommon()), "componentId", "fileRev", "blockId", "toIndex"), false, false, MoveAsync)
        };

        private static JsObject Summary(string id, JsObject content) => ComponentView.Block(Js.Obj(("id", id), ("type", content.Get("type")), ("title", content.Get("title")), ("order", content.Get("order")), ("hidden", content.Get("hidden")), ("config", content.Get("config"))), null);

        private static int? Layout(ToolContext c)
        {
            int? layout = c.Args.OptionalInt("layout");
            if (layout is not null && !ComponentBlocks.Layouts.Contains(layout.Value)) throw ToolFailure.Invalid("'layout' must be 1, 2 or 3");
            return layout;
        }

        private static string? Title(ToolContext c)
        {
            if (!c.Args.Raw.Has("title")) return null;
            if (c.Args.Raw.Get("title") is not JsString t) throw ToolFailure.Invalid("'title' must be a string");
            return LibraryAccess.Text(Js.Trim(t.Value), "title", ComponentParts.MaxLabel);
        }

        private static async Task<JsObject> AddAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string type = c.Args.String("type");
            if (type != "fields" && type != "table") throw ToolFailure.Invalid("'type' must be fields or table (get_component_block_types)");
            string? title = Title(c);
            int? layout = Layout(c);
            bool? numbered = c.Args.OptionalBool("numbered");
            JsArray? fields = c.Args.OptionalArray("fields");
            JsArray? columns = c.Args.OptionalArray("columns");
            JsArray? statuses = c.Args.OptionalArray("statuses");
            if (type == "fields" && (numbered is not null || columns is not null || statuses is not null)) throw ToolFailure.Invalid("numbered, columns and statuses belong to a table; a field group takes layout and fields");
            if (type == "table" && (layout is not null || fields is not null)) throw ToolFailure.Invalid("layout and fields belong to a field group; a table takes numbered, columns and statuses");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            if (((JsArray)f.Def.Get("blocks")!).Count >= ComponentParts.MaxBlocks) throw ToolFailure.Invalid("A component has at most " + ComponentParts.MaxBlocks + " blocks");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                NewPart part = ComponentLibrary.NewBlock(session.Working, type, c.Rng);
                JsObject content = part.Content;
                var config = (JsObject)content.Get("config")!;
                if (title is not null) content.Set("title", title);
                if (layout is not null) config.Set("layout", layout.Value);
                if (numbered is not null) config.Set("numbered", numbered.Value);
                var kept = new JsArray();
                if (fields is not null) config.Set("fields", ComponentBlockListTools.Fields(c, null, fields, kept));
                if (columns is not null) config.Set("columns", ComponentBlockListTools.Columns(c, null, columns, kept));
                if (statuses is not null) config.Set("statuses", ComponentBlockListTools.Statuses(c, null, statuses, kept));
                LibraryAccess.RequireValid(ComponentBlocks.BlockProblems(content), "block");
                string path = ComponentLibrary.BlockPath(part.Id);
                session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("blockId", part.Id);
                extras.Set("block", Summary(part.Id, content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> UpdateAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string blockId = c.Args.Id("blockId", "blk");
            int rev = c.Args.Int("rev", 1);
            string? title = Title(c);
            int? layout = Layout(c);
            bool? numbered = c.Args.OptionalBool("numbered");
            if (title is null && layout is null && numbered is null) throw ToolFailure.Invalid("give title, layout (field group) or numbered (table)");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            JsObject block = LibraryAccess.Block(f, blockId);
            bool isTable = Js.IsString(block.Get("type"), "table");
            if (layout is not null && isTable) throw ToolFailure.Invalid("'layout' belongs to a field group; " + blockId + " is a table");
            if (numbered is not null && !isTable) throw ToolFailure.Invalid("'numbered' belongs to a table; " + blockId + " is a field group");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = ComponentLibrary.BlockPath(blockId);
                LibraryWriter.CheckRev(session, path, rev, "The block");
                JsObject before = LibraryAccess.StoredContent(session, path);
                JsObject content = LibraryAccess.StoredContent(session, path);
                var config = content.Get("config") as JsObject ?? new JsObject();
                content.Set("config", config);
                if (title is not null) content.Set("title", title);
                if (layout is not null) config.Set("layout", layout.Value);
                if (numbered is not null) config.Set("numbered", numbered.Value);
                if (JsonWriter.Stringify(content) == JsonWriter.Stringify(before)) extras.Set("message", "The block already has these settings.");
                else session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("block", Summary(blockId, content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HiddenAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string blockId = c.Args.Id("blockId", "blk");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.Block(f, blockId);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = ComponentLibrary.BlockPath(blockId);
                LibraryWriter.CheckRev(session, path, rev, "The block");
                JsObject content = LibraryAccess.StoredContent(session, path);
                if (Js.StrictEquals(content.Get("hidden"), JsBoolean.Of(hidden))) extras.Set("message", "The block is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    if (!hidden) LibraryAccess.RequireValid(ComponentBlocks.BlockProblems(content), "block");
                    session.Set(path, content, c.Args.Note);
                }
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("block", Summary(blockId, content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> MoveAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string blockId = c.Args.Id("blockId", "blk");
            int fileRev = c.Args.Int("fileRev", 1);
            int toIndex = c.Args.Int("toIndex", 0);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            if (Js.Truthy(LibraryAccess.Block(f, blockId).Get("hidden"))) throw ToolFailure.Invalid("The block " + blockId + " is hidden; restore it first (set_component_block_hidden). Only visible blocks are ordered.");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, fileRev, (session, extras) =>
            {
                List<(string Id, double Order)> visible = LibraryAccess.Visible((JsArray)f.Def.Get("blocks")!);
                if (toIndex >= visible.Count) throw ToolFailure.Invalid("'toIndex' must be 0.." + (visible.Count - 1) + " (there are " + visible.Count + " visible blocks)");
                List<OrderChange> changes = ComponentParts.Move(visible, blockId, toIndex);
                foreach (OrderChange ch in changes) session.Patch(ComponentLibrary.BlockPath(ch.Id), Js.Obj(("order", ch.Order)), c.Args.Note);
                if (changes.Count == 0) extras.Set("message", "The block is already at this position.");
                extras.Set("componentId", id);
                extras.Set("moved", new JsArray(changes.Select(ch => (JsValue)Js.Obj(("blockId", ch.Id), ("order", ch.Order)))));
            }).ConfigureAwait(false);
        }
    }
}
