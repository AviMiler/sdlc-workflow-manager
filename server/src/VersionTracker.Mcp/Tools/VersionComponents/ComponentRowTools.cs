// add_version_component_row, update_version_component_row and set_version_component_row_hidden (docs/MCP_STAGE6B_PLAN.md, free-form builder round 2): the rows of a table block of a version's component, written as the tab's table writes them: `componentData.<cmp>.records.<rec>` = {blockId, cells, status, order, hidden} (path cmp:<cmp>.rec:<rec>), one element per row (two agents adding rows never conflict). Cells are named by column id and checked like the list-table cell editors; a status is a status of the table in a visible environment. A row is "removed" by hiding it (nothing is deleted); rows are not reordered (a new row goes to the end). Permission and the released / cancelled lock are the authorizer's.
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

        private const string CellsHelp = "cells = {column id: value} with the column ids and kinds from get_version_component (text: string · number: finite number · date: YYYY-MM-DD · select: option id · person: user id · link: {url, label} · bool: true|false); a cell sent as null is cleared; hidden columns are not accepted. status = {environment id: status id} for visible environments and statuses of the table (a hidden status only when the row already has it; only a table with statuses); a null status resets that environment to the default (the first visible status).";

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_version_component_row", "Add a component table row",
                "Add a row at the end of a table block of a component of a live version, as the table's \"+ שורה\". " + CellsHelp + " Both are optional (an empty row is allowed, as on the page). No rev: adding never conflicts with another agent's add. Returns rowId, its number and rev. The server refuses everything in a released or cancelled version.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, ("blockId", Schema.Str("The table block id (blk_xxxxxxxx) from get_version_component; it must be a visible table")), ("cells", Schema.AnyObject("The cells by column id")), ("status", Schema.AnyObject("{environment id: status id or null}")) }, Schema.WriteCommon()), "file", "componentId", "blockId"), false, false, AddAsync),
            new ToolSpec("update_version_component_row", "Edit a component table row",
                "Change a visible row of a table block: only what you send changes (cells: only the cell keys you send; status: only the environments you send). " + CellsHelp + " At least one of cells, status. A removed row cannot be edited: restore it with set_version_component_row_hidden first. rev = the row's rev from get_version_component.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, RowArg, RowRev, ("cells", Schema.AnyObject("The cells to change, by column id")), ("status", Schema.AnyObject("{environment id: status id or null}")) }, Schema.WriteCommon()), "file", "componentId", "rowId", "rev"), false, false, UpdateAsync),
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
            JsObject o = VersionComponentView.Row(r, numbers.TryGetValue(rowId, out int n) ? n : null, block, LibraryIndex.VisibleEnvironments(e.Lib.Environments));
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

        /// <summary>Applies the sent keys (cells, status) to a row's content (problems = invalid, warnings added).</summary>
        private static void Apply(ToolContext ctx, ComponentEdit e, JsObject block, ComponentRow? current, JsObject content, UserDirectory users, JsArray warnings)
        {
            JsObject? cells = ctx.Args.OptionalObject("cells");
            if (cells is not null) content.Set("cells", Cells(block, (JsObject)content.Get("cells")!, cells, users, ctx, warnings));
            if (ctx.Args.Get("status") is not null)
            {
                var status = (JsObject)content.Get("status")!;
                foreach ((string envId, string? statusId) in VersionComponentAccess.CheckStatuses(ctx.Args.Get("status"), block, e.Lib.Environments, current))
                {
                    if (statusId is null) status.Remove(envId); else status.Set(envId, statusId);
                }
            }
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
                Apply(ctx, e, block, null, n.Content, users, warnings);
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
            if (!ctx.Args.Raw.Has("cells") && ctx.Args.Get("status") is null) throw ToolFailure.Invalid("Send at least one of 'cells' or 'status'");
            string path = ComponentData.RowPath(cmpId, rowId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, (session, extras, e) =>
            {
                (ComponentRow r, JsObject block) = Editable(e, rowId, true);
                FieldAccess.CheckRev(session.Base, path, rev, "The row", "get_version_component");
                JsObject content = r.Content();
                var warnings = new JsArray();
                Apply(ctx, e, block, r, content, users, warnings);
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
