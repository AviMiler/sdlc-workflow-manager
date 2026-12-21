// add_version_component_row, update_version_component_row and set_version_component_row_hidden (docs/MCP_STAGE6B_PLAN.md, free-form builder round 2): the rows of a table block of a version's component, written as the tab's table writes them: `componentData.<cmp>.records.<rec>` = {blockId, cells, kinds, order, hidden} (path cmp:<cmp>.rec:<rec>), one element per row (two agents adding rows never conflict). Cells are named by column id and checked like the list-table cell editors; a written cell records the column's current kind in kinds (a cell of an older kind is replaced). A row is "removed" by hiding it (nothing is deleted); rows are not reordered (a new row goes to the end). Permission and the released / cancelled lock are the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The table row write tools.</summary>
    public static class ComponentRowTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ComponentArg = VersionComponentAccess.ComponentArg;
        private static readonly (string, JsObject) RowArg = ("rowId", Schema.Str("The row id (rec_xxxxxxxx) from get_version_component"));
        private static readonly (string, JsObject) RowRev = ("rev", FieldSchema.EntryRev("the row (rows[].rev of get_version_component)"));

        private const string CellsHelp = "cells = {column id: value} with the column ids and kinds from get_version_component (text: string · number: finite number · date: YYYY-MM-DD · select: option id · person: user id · link: {url, label} · bool: true|false); a cell sent as null is cleared; hidden columns are not accepted. A cell entered under an older kind of its column (rows[].kinds differs from the column's kind) is shown as entered; a cell you send replaces it under the current kind.";

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_version_component_row", "Add a component table row",
                "Add a row at the end of a table block of a component of a live version, as the table's \"+ שורה\". " + CellsHelp + " cells is optional (an empty row is allowed, as on the page). No rev: adding never conflicts with another agent's add. Returns rowId, its number and rev. The server refuses everything in a released or cancelled version.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, ("blockId", Schema.Str("The table block id (blk_xxxxxxxx) from get_version_component; it must be a visible table")), ("cells", Schema.AnyObject("The cells by column id")) }, Schema.WriteCommon()), "file", "componentId", "blockId"), false, false, AddAsync),
            new ToolSpec("update_version_component_row", "Edit a component table row",
                "Change a visible row of a table block: only the cell keys you send change. " + CellsHelp + " cells is required. A removed row cannot be edited: restore it with set_version_component_row_hidden first. rev = the row's rev from get_version_component.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, RowArg, RowRev, ("cells", Schema.AnyObject("The cells to change, by column id")) }, Schema.WriteCommon()), "file", "componentId", "rowId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_version_component_row_hidden", "Remove or restore a component table row",
                "Remove a row from its table by hiding it (nothing is deleted; it has no number), or restore a removed one (hidden: false; it goes back where its order puts it). A row whose table is hidden or gone from the component cannot be changed. rev = the row's rev from get_version_component (include removed ones with includeHidden).",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, RowArg, RowRev, ("hidden", Schema.Bool("true = remove, false = restore")) }, Schema.WriteCommon()), "file", "componentId", "rowId", "rev", "hidden"), false, false, HideAsync)
        };

        private static string RowId(ToolContext ctx) => ctx.Args.Id("rowId", "rec");

        private static JsObject Summary(ComponentEdit e, JsObject working, JsObject block, string rowId)
        {
            List<ComponentRow> all = ComponentData.Rows(working, e.Comp.Id, Js.AsString(block.Get("id"))!, true);
            ComponentRow r = all.First(x => x.Id == rowId);
            Dictionary<string, int> numbers = ComponentData.Numbers(all);
            JsObject o = VersionComponentView.Row(r, numbers.TryGetValue(rowId, out int n) ? n : null);
            o.Remove("rev");
            o.Remove("by");
            o.Remove("at");
            o.Set("blockId", r.BlockId);
            return o;
        }

        /// <summary>The cells after the sent ones: checked like the list-table cell editors of the table, problems = invalid, warnings added.</summary>
        private static JsObject Cells(JsObject block, JsObject current, JsObject input, UserDirectory users, ToolContext ctx, JsArray warnings)
        {
            JsObject cfg = Js.Obj(("columns", Js.Or(Js.Get(block.Get("config"), "columns"), new JsArray())));
            RowEdits edits = RowPayload.EditsFor("list_table", cfg, Js.Obj(("cells", input)), Js.Obj(("cells", current)), users);
            if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The cells are not valid for this table; nothing was written.", ListRowTools.Problems(CellsHelp, edits));
            foreach (string w in edits.Warnings) warnings.Add(w);
            string now = ListRowOps.LocalNow(ctx.Now());
            JsValue data = Js.Obj(("cells", Js.DeepClone(current)));
            foreach (RowEdit x in edits.Edits) data = ListRowOps.EditRow("list_table", cfg, data, x.Key, x.Value, now);
            return (JsObject)Js.Get(data, "cells")!;
        }

        /// <summary>Applies the sent cells to a row's content (problems = invalid, warnings added).</summary>
        private static void Apply(ToolContext ctx, JsObject block, JsObject content, UserDirectory users, JsArray warnings)
        {
            JsObject? cells = ctx.Args.OptionalObject("cells");
            if (cells is null) return;
            var row = (JsObject)content.Get("cells")!;
            var kinds = content.Get("kinds") as JsObject ?? new JsObject();
            var columnKinds = new Dictionary<string, string>(System.StringComparer.Ordinal);
            foreach (JsObject c in ComponentBlocks.VisibleColumns(block)) if (Js.AsString(c.Get("id")) is string cid && Js.AsString(c.Get("kind")) is string k) columnKinds[cid] = k;
            foreach (string key in cells.Keys)
                if (columnKinds.TryGetValue(key, out string? now) && ComponentData.FrozenCellKind(row, kinds, key, now) is string old)
                {
                    row.Remove(key); // replaced, never merged with a value of another kind
                    warnings.Add("The cell " + key + " was entered when the column was a " + old + " column; it was replaced under the current kind.");
                }
            JsObject next = Cells(block, row, cells, users, ctx, warnings);
            content.Set("cells", next);
            content.Set("kinds", ComponentData.KindsAfter(next, kinds, cells.Keys, columnKinds));
        }

        private static async Task<JsObject> AddAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string blockId = ctx.Args.Id("blockId", "blk");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, (session, extras, e) =>
            {
                JsObject block = VersionComponentAccess.VisibleBlock(e.Comp.Def, blockId, "table");
                NewPart n = ComponentData.NewRow(session.Base, cmpId, blockId, ctx.Rng);
                var warnings = new JsArray();
                Apply(ctx, block, n.Content, users, warnings);
                string path = ComponentData.RowPath(cmpId, n.Id);
                session.Set(path, n.Content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("rowId", n.Id);
                extras.Set("row", Summary(e, session.Working, block, n.Id));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        /// <summary>The row as the table lets it be changed: it exists, its table is visible; for an edit it is not removed.</summary>
        private static (ComponentRow Row, JsObject Block) Editable(ComponentEdit e, string rowId, bool forEdit)
        {
            ComponentRow r = VersionComponentAccess.Row(e.Doc, e.Comp.Id, rowId);
            JsObject block = VersionComponentAccess.VisibleBlock(e.Comp.Def, r.BlockId, "table");
            if (forEdit && r.Hidden) throw ToolFailure.Invalid("The row " + rowId + " was removed; the page does not edit a removed row. Restore it with set_version_component_row_hidden hidden:false first.");
            return (r, block);
        }

        private static async Task<JsObject> UpdateAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string rowId = RowId(ctx);
            int? rev = ctx.Args.Rev();
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            if (!ctx.Args.Raw.Has("cells")) throw ToolFailure.Invalid("Send 'cells'");
            string path = ComponentData.RowPath(cmpId, rowId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, (session, extras, e) =>
            {
                (ComponentRow r, JsObject block) = Editable(e, rowId, true);
                FieldAccess.CheckRev(session.Base, path, rev, "The row", "get_version_component");
                JsObject content = r.Content();
                var warnings = new JsArray();
                Apply(ctx, block, content, users, warnings);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("rowId", rowId);
                extras.Set("row", Summary(e, session.Working, block, rowId));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HideAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string rowId = RowId(ctx);
            int? rev = ctx.Args.Rev();
            bool hidden = ctx.Args.Bool("hidden");
            string path = ComponentData.RowPath(cmpId, rowId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, (session, extras, e) =>
            {
                (ComponentRow r, JsObject block) = Editable(e, rowId, false);
                FieldAccess.CheckRev(session.Base, path, rev, "The row", "get_version_component");
                JsObject content = r.Content();
                content.Set("hidden", hidden);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("rowId", rowId);
                extras.Set("row", Summary(e, session.Working, block, rowId));
            }).ConfigureAwait(false);
        }
    }
}
