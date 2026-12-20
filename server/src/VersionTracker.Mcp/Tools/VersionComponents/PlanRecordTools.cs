// add_plan_record, update_plan_record, set_plan_record_hidden and move_plan_record (docs/MCP_STAGE6B_PLAN.md §2): the rows of a deployment plan written as the plan table writes them: `componentData.<cmp>.records.<rec>` = {sectionId, cells, responsible, status, order, hidden}, one element per record (two agents adding records never conflict). Cells are named by column id and checked like the list-table cell editors; the responsible person is a registered, active user; a status is a status of the plan in a visible environment. A record is "removed" by hiding it (nothing is deleted); moving writes only the moved record's order. Permission and the released / cancelled lock are the authorizer's.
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
    /// <summary>The plan record write tools.</summary>
    public static class PlanRecordTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ComponentArg = VersionComponentAccess.ComponentArg;
        private static readonly (string, JsObject) RecordArg = ("recordId", Schema.Str("The record id (rec_xxxxxxxx) from get_version_plan"));
        private static readonly (string, JsObject) RecordRev = ("rev", FieldSchema.EntryRev("the record (records[].rev of get_version_plan)"));

        private const string CellsHelp = "cells = {column id: value} with the column ids and kinds from get_version_plan (text: string · number: finite number · date: YYYY-MM-DD · select: option id · person: user id · link: {url, label}); a cell sent as null is cleared; hidden columns are not accepted. responsible = a user id (registered and active), or null to clear. status = {environment id: status id} for visible environments and statuses of the plan (a hidden status only when the record already has it); a null status resets that environment to the plan's default.";

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_plan_record", "Add a plan record",
                "Add a record at the end of a section of a deployment plan (plan component of a live version), as the plan table's \"+ רשומה\". " + CellsHelp + " All three are optional (an empty record is allowed, as on the page). No rev: adding never conflicts with another agent's add. The new record's status in every environment is the plan's default until you set it. Returns recordId, its number and rev. The server refuses everything in a released or cancelled version.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, ("sectionId", Schema.Str("The section id (sec_xxxxxxxx) from get_version_plan; it must be visible")), ("cells", Schema.AnyObject("The cells by column id")), ("responsible", Js.Obj(("type", new JsArray(new JsValue[] { "string", "null" })), ("description", "A user id, or null for nobody"))), ("status", Schema.AnyObject("{environment id: status id or null}")) }, Schema.WriteCommon()), "file", "componentId", "sectionId"), false, false, AddAsync),
            new ToolSpec("update_plan_record", "Edit a plan record",
                "Change a visible record of a deployment plan: only what you send changes (cells: only the cell keys you send; responsible; status: only the environments you send). " + CellsHelp + " At least one of cells, responsible, status. A removed record cannot be edited: restore it with set_plan_record_hidden first. rev = the record's rev from get_version_plan.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, RecordArg, RecordRev, ("cells", Schema.AnyObject("The cells to change, by column id")), ("responsible", Js.Obj(("type", new JsArray(new JsValue[] { "string", "null" })), ("description", "A user id, or null to clear"))), ("status", Schema.AnyObject("{environment id: status id or null}")) }, Schema.WriteCommon()), "file", "componentId", "recordId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_plan_record_hidden", "Remove or restore a plan record",
                "Remove a record from the plan by hiding it (nothing is deleted; it has no number and does not count towards the progress), or restore a removed one (hidden: false; it goes back where its order puts it). A record whose section is hidden or gone from the plan cannot be changed. rev = the record's rev from get_version_plan (include removed ones with includeHidden).",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, RecordArg, RecordRev, ("hidden", Schema.Bool("true = remove, false = restore")) }, Schema.WriteCommon()), "file", "componentId", "recordId", "rev", "hidden"), false, false, HideAsync),
            new ToolSpec("move_plan_record", "Move a plan record",
                "Move a visible record to a position among the visible records of its section (0 = first), as dragging a row: only the moved record's order is written (a value between its new neighbours), the others keep theirs and the numbers follow the order. toIndex outside 0..(visible records - 1) is invalid; the same position is 'unchanged'. rev = the record's rev from get_version_plan.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, RecordArg, RecordRev, ("toIndex", Schema.Int("The new position among the section's visible records, 0 = first", 0)) }, Schema.WriteCommon()), "file", "componentId", "recordId", "rev", "toIndex"), false, false, MoveAsync)
        };

        private static string RecordId(ToolContext ctx) => ctx.Args.Id("recordId", "rec");

        private static JsObject Summary(ComponentEdit e, JsObject working, string recordId)
        {
            List<PlanRecord> all = PlanRecords.Records(working, e.Comp.Id, true);
            PlanRecord r = all.First(x => x.Id == recordId);
            Dictionary<string, int> numbers = PlanRecords.Numbers(all.Where(x => x.SectionId == r.SectionId));
            JsObject o = VersionComponentView.Record(r, numbers.TryGetValue(recordId, out int n) ? n : null, e.Comp.Def, LibraryIndex.VisibleEnvironments(e.Lib.Environments), e.World);
            o.Remove("rev");
            o.Remove("by");
            o.Remove("at");
            o.Set("sectionId", r.SectionId);
            return o;
        }

        /// <summary>The cells after the sent ones: checked like the list-table cell editors of the section, problems = invalid, warnings added.</summary>
        private static JsObject Cells(JsObject section, JsObject current, JsObject input, UserDirectory users, ToolContext ctx, JsArray warnings)
        {
            JsObject cfg = Js.Obj(("columns", section.Get("columns")));
            RowEdits edits = RowPayload.EditsFor("list_table", cfg, Js.Obj(("cells", input)), Js.Obj(("cells", current)), users);
            if (edits.Problems.Count > 0) throw ToolFailure.Invalid("The cells are not valid for this section; nothing was written.", ListRowTools.Problems(CellsHelp, edits));
            foreach (string w in edits.Warnings) warnings.Add(w);
            string now = ListRowOps.LocalNow(ctx.Now());
            JsValue data = Js.Obj(("cells", Js.DeepClone(current)));
            foreach (RowEdit x in edits.Edits) data = ListRowOps.EditRow("list_table", cfg, data, x.Key, x.Value, now);
            return (JsObject)Js.Get(data, "cells")!;
        }

        /// <summary>Applies the sent keys (cells, responsible, status) to a record's content (problems = invalid, warnings added).</summary>
        private static void Apply(ToolContext ctx, ComponentEdit e, JsObject section, PlanRecord? current, JsObject content, UserDirectory users, JsArray warnings)
        {
            JsObject? cells = ctx.Args.OptionalObject("cells");
            if (cells is not null)
            {
                content.Set("cells", Cells(section, (JsObject)content.Get("cells")!, cells, users, ctx, warnings));
            }
            if (ctx.Args.Raw.Has("responsible"))
            {
                string? who = VersionComponentAccess.CheckResponsible(ctx.Args.Raw.Get("responsible"), current?.Responsible, users);
                content.Set("responsible", who is null ? JsNull.Instance : new JsString(who));
            }
            if (ctx.Args.Get("status") is not null)
            {
                var status = (JsObject)content.Get("status")!;
                foreach ((string envId, string? statusId) in VersionComponentAccess.CheckStatuses(ctx.Args.Get("status"), e.Comp.Def, e.Lib.Environments, current))
                {
                    if (statusId is null) status.Remove(envId); else status.Set(envId, statusId);
                }
            }
        }

        private static async Task<JsObject> AddAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string sectionId = ctx.Args.Id("sectionId", "sec");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "plan", (session, extras, e) =>
            {
                JsObject section = VersionComponentAccess.VisibleSection(e.Comp.Def, sectionId);
                NewPart n = PlanRecords.NewRecord(session.Base, cmpId, sectionId, ctx.Rng);
                var warnings = new JsArray();
                Apply(ctx, e, section, null, n.Content, users, warnings);
                string path = PlanRecords.Path(cmpId, n.Id);
                session.Set(path, n.Content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("recordId", n.Id);
                extras.Set("record", Summary(e, session.Working, n.Id));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        /// <summary>The record as the plan table lets it be changed: it exists, its section is visible; for an edit it is not removed.</summary>
        private static (PlanRecord Record, JsObject Section) Editable(ComponentEdit e, string recordId, bool forEdit)
        {
            PlanRecord r = VersionComponentAccess.Record(e.Doc, e.Comp.Id, recordId);
            JsObject section = VersionComponentAccess.VisibleSection(e.Comp.Def, r.SectionId);
            if (forEdit && r.Hidden) throw ToolFailure.Invalid("The record " + recordId + " was removed; the page does not edit a removed record. Restore it with set_plan_record_hidden hidden:false first.");
            return (r, section);
        }

        private static async Task<JsObject> UpdateAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string recordId = RecordId(ctx);
            int? rev = ctx.Args.Rev();
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            if (!ctx.Args.Raw.Has("cells") && !ctx.Args.Raw.Has("responsible") && ctx.Args.Get("status") is null)
                throw ToolFailure.Invalid("Send at least one of 'cells', 'responsible' or 'status'");
            string path = PlanRecords.Path(cmpId, recordId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "plan", (session, extras, e) =>
            {
                (PlanRecord r, JsObject section) = Editable(e, recordId, true);
                FieldAccess.CheckRev(session.Base, path, rev, "The record", "get_version_plan");
                JsObject content = r.Content();
                var warnings = new JsArray();
                Apply(ctx, e, section, r, content, users, warnings);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("recordId", recordId);
                extras.Set("record", Summary(e, session.Working, recordId));
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> HideAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string recordId = RecordId(ctx);
            int? rev = ctx.Args.Rev();
            bool hidden = ctx.Args.Bool("hidden");
            string path = PlanRecords.Path(cmpId, recordId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "plan", (session, extras, e) =>
            {
                (PlanRecord r, _) = Editable(e, recordId, false);
                FieldAccess.CheckRev(session.Base, path, rev, "The record", "get_version_plan");
                JsObject content = r.Content();
                content.Set("hidden", hidden);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("recordId", recordId);
                extras.Set("record", Summary(e, session.Working, recordId));
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> MoveAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string recordId = RecordId(ctx);
            int? rev = ctx.Args.Rev();
            int toIndex = ctx.Args.Int("toIndex", 0);
            string path = PlanRecords.Path(cmpId, recordId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, "plan", (session, extras, e) =>
            {
                (PlanRecord r, _) = Editable(e, recordId, true);
                List<PlanRecord> visible = PlanRecords.Records(e.Doc, cmpId, false, r.SectionId);
                if (toIndex > visible.Count - 1) throw ToolFailure.Invalid("'toIndex' must be 0.." + (visible.Count - 1) + " (the section has " + visible.Count + " visible records)");
                double? order = PlanRecords.MoveOrder(visible, recordId, toIndex);
                extras.Set("recordId", recordId);
                if (order is null)
                {
                    extras.Set("message", "The record is already at that position.");
                    return;
                }
                FieldAccess.CheckRev(session.Base, path, rev, "The record", "get_version_plan");
                JsObject content = r.Content();
                content.Set("order", order.Value);
                session.Set(path, content, ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("record", Summary(e, session.Working, recordId));
            }).ConfigureAwait(false);
        }
    }
}
