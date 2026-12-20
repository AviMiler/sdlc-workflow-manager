// set_field_value, set_checklist_item, set_not_relevant, set_no_content (docs/MCP_STAGE3_PLAN.md §2): filling the value of a version's field exactly as the page writes it: the data keys of the type merged into value.data (set_field_value), one checklist item (its own element), the "not relevant" mark and the "no content" mark of a list. A value that does not complete the field is saved and comes back with warnings, like the page's form hint. Local checks: the payload of the type, the dependency 'block' lock and, for marks, the page's own conditions; permission is the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The value and mark tools.</summary>
    public static class FieldValueTools
    {
        private const string ValueHelp = "value = the data keys of the field type (a key sent as null, \"\" or [] is cleared): task {done:true|false} · status {status: not_started|in_progress|blocked|done} · text and textarea {text} · number {number} · date {date: YYYY-MM-DD} · datetime {datetime: local YYYY-MM-DDTHH:mm, no time zone} · select {selected: option id} · multiselect {selected: [option ids]} · person {userId} · link {url, label} · testResults {passed, failed, blocked, total} (whole numbers). Option ids come from get_field config.options.";

        /// <summary>The four tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_field_value", "Set field value",
                "Fill a single-value field (task, status, text, textarea, number, date, datetime, select, multiselect, person, link, testResults) as the version page does: the keys you send replace those keys of the field's value, the others stay. " + ValueHelp
                + " A value outside the number range, different from mustEqual, not matching the text pattern, or a test total below the sum is saved (as on the page) and returned in warnings; the field then stays not complete (see state). A status 'blocked' on a field that requires a reason needs note. Other kinds have their own tools: set_checklist_item, add_list_row, set_approval, set_vote. rev = valueRev from get_field. Writing a field that is locked by an unmet 'block' dependency returns 'locked'.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("rev", FieldSchema.ValueRev), ("value", Schema.AnyObject("The data keys to write (see the tool description)")) }, Schema.WriteCommon()), "file", "fieldId", "rev", "value"), false, false, SetValueAsync),
            new ToolSpec("set_checklist_item", "Tick a checklist item",
                "Tick or untick one item of a checklist field (each item is its own element with its own rev). entryId is an id from get_field config.entries (a hidden item only to untick one that is checked). rev = the item's rev from get_field (checklist[].rev), null while it was never ticked.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("entryId", Schema.Str("The checklist item id (ent_xxxxxxxx)")), ("checked", Schema.Bool("true = done")), ("rev", FieldSchema.EntryRev("the item")) }, Schema.WriteCommon()), "file", "fieldId", "entryId", "checked", "rev"), false, false, SetChecklistAsync),
            new ToolSpec("set_not_relevant", "Mark not relevant",
                "Mark a field 'not relevant' with a reason, or clear the mark (clear: true). Only fields that allow it (allowNA), never an approval of everyone or a go/no-go (counted per position); the reason is required and the field counts as done only with it. A value the field already has is kept (you get a warning); the mark does not delete it. rev = valueRev.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("rev", FieldSchema.ValueRev), ("reason", Schema.Str("Why the field is not relevant (not blank)")), ("clear", Schema.Bool("true = remove the mark (instead of reason)")) }, Schema.WriteCommon()), "file", "fieldId", "rev"), false, false, SetNotRelevantAsync),
            new ToolSpec("set_no_content", "Mark list as no content",
                "Mark a dynamic list 'no content' with a reason (only lists whose config allows it, and only while no row counts), or clear the mark (clear: true). Adding a row with add_list_row clears the mark by itself. rev = valueRev.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[] { ("rev", FieldSchema.ValueRev), ("reason", Schema.Str("Why the list is empty (not blank)")), ("clear", Schema.Bool("true = remove the mark (instead of reason)")) }, Schema.WriteCommon()), "file", "fieldId", "rev"), false, false, SetNoContentAsync)
        };

        private static JsValue? Child(JsValue? parent, string key) => Js.Truthy(parent) ? Js.Get(parent, key) : null;

        private static async Task<JsObject> SetValueAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            int? rev = ctx.Args.Rev();
            JsObject value = ctx.Args.OptionalObject("value") ?? throw ToolFailure.Invalid("'value' is required (an object of the field type's data keys)");
            string note = ctx.Args.Note ?? "";
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            string path = "item:" + fieldId + ".value";
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FieldAccess.Find(session.Base, fieldId);
                if (!ValuePayload.IsSingleValueType(t.Type))
                    throw ToolFailure.Invalid("A " + t.Type + " field is not filled with set_field_value: " + KindTool(t.Type));
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The field's value");
                PayloadResult p = ValuePayload.PartialFor(t.Type, t.Config, t.Data, value, users);
                if (p.Partial is null)
                    throw ToolFailure.Invalid("The value is not valid for a " + t.Type + " field; nothing was written.", Js.Obj(("problems", new JsArray(p.Problems.Select(x => (JsValue)x.ToJs())))));
                bool becomesBlocked = t.Type == "status" && Js.IsString(p.Partial.Get("status"), "blocked") && !Js.IsString(Js.Get(t.Data, "status"), "blocked");
                if (becomesBlocked && Js.Truthy(Js.Get(t.Config, "requireNoteOnBlocked")) && string.IsNullOrWhiteSpace(note))
                    throw ToolFailure.Invalid("This status field requires a reason when it is set to blocked: pass it as note (it is saved as the history note, as on the page).");
                JsObject merged = FieldValues.MergeData(t.Data, p.Partial);
                session.Patch(path, Js.Obj(("data", merged)), ctx.Args.Note);
                JsValue item = DocumentPaths.FindItem(session.Working, fieldId)!.Item;
                FieldAccess.AddProblem(warnings, FieldValues.ProblemOf(item));
                AddTypeWarnings(t, merged, warnings);
                if (FieldState.HasValidNA(item))
                    warnings.Add("The field is also marked 'not relevant' (reason: " + Js.ToJsString(Js.Get(Js.Get(Js.Get(item, "value"), "na"), "reason")) + "); both are kept, and with the mark the page counts the field as done. Clear the mark with set_not_relevant clear:true if the value should count.");
                extras.Set("path", path);
                extras.Set("data", merged);
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }

        private static string KindTool(string type) => type switch
        {
            "checklist" => "tick items with set_checklist_item.",
            "approval" => "record decisions with set_approval.",
            "gonogo" => "vote with set_vote.",
            _ when type.StartsWith("list_", System.StringComparison.Ordinal) => "add and edit rows with add_list_row, update_list_row and set_list_row_hidden.",
            _ => "it has no value."
        };

        private static void AddTypeWarnings(FieldTarget t, JsObject data, JsArray warnings)
        {
            double Num(string k) => Js.Get(data, k) is JsNumber n && n.Value > 0 ? n.Value : 0;
            if (t.Type == "testResults")
            {
                double sum = Num("passed") + Num("failed") + Num("blocked");
                if (Num("total") > 0 && Num("total") < sum) warnings.Add("The total (" + Num("total") + ") is below the sum of passed, failed and blocked (" + sum + ").");
                double max = Js.Get(t.Config, "maxFailed") is JsNumber m ? m.Value : 0;
                if (Num("failed") > max) warnings.Add("The number of failed tests (" + Num("failed") + ") is above the allowed " + max + ", so the field is not complete.");
            }
            else if (t.Type == "multiselect")
            {
                double min = Js.Get(t.Config, "min") is JsNumber m ? m.Value : 1;
                int count = (Js.Get(data, "selected") as JsArray)?.Count ?? 0;
                if (count < min) warnings.Add("Fewer than the required " + min + " option(s) are selected, so the field is not complete.");
            }
            else if (t.Type == "link" && Js.Get(data, "url") is JsString url && url.Value.Trim().Length > 0 && !UrlRules.IsWebUrl(url.Value))
                warnings.Add("The url is not an http/https web address: the page shows it as plain text, not as a link.");
        }

        private static async Task<JsObject> SetChecklistAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            string entryId = ctx.Args.String("entryId").Trim();
            if (!System.Text.RegularExpressions.Regex.IsMatch(entryId, @"^[A-Za-z0-9_-]+\z")) throw ToolFailure.Invalid("'entryId' must be a checklist item id like ent_xxxxxxxx, got '" + entryId + "'");
            bool checkedValue = ctx.Args.Bool("checked");
            int? rev = ctx.Args.Rev();
            string path = "item:" + fieldId + ".value.entries." + entryId;
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FieldAccess.Find(session.Base, fieldId);
                if (t.Type != "checklist") throw ToolFailure.Invalid("The field " + fieldId + " is a " + t.Type + ", not a checklist");
                JsValue? entry = JsProps.Items(Js.Get(t.Config, "entries")).FirstOrDefault(e => Js.IsString(Js.Get(e, "id"), entryId));
                if (entry is null) throw ToolFailure.Invalid("No item " + entryId + " in this checklist (items: " + string.Join(", ", JsProps.Items(Js.Get(t.Config, "entries")).Select(e => Js.ToJsString(Js.Get(e, "id")))) + ")");
                JsValue? existing = t.Entry(entryId);
                bool nowChecked = Js.StrictEquals(Child(Child(existing, "data") ?? new JsObject(), "checked"), JsBoolean.True);
                if (Js.Truthy(Js.Get(entry, "hidden")) && !nowChecked) throw ToolFailure.Invalid("The item " + entryId + " is hidden; only a checked hidden item can still be unticked");
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The checklist item");
                session.Set(path, Js.Obj(("data", FieldValues.MergeData(Js.Truthy(existing) ? Js.Get(existing, "data") : null, Js.Obj(("checked", checkedValue))))), ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("item", Js.Obj(("entryId", entryId), ("label", Js.Get(entry, "label") ?? new JsString("")), ("checked", checkedValue)));
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }

        private static (string? Reason, bool Clear) ReasonOrClear(ToolContext ctx)
        {
            string? reason = ctx.Args.OptionalString("reason");
            bool clear = ctx.Args.OptionalBool("clear") ?? false;
            if (clear && reason is not null) throw ToolFailure.Invalid("Send either 'reason' (set the mark) or 'clear: true' (remove it), not both");
            if (!clear && reason is null) throw ToolFailure.Invalid("Send 'reason' to set the mark or 'clear: true' to remove it");
            return (reason, clear);
        }

        private static ToolFailure MarkFailure(MarkResult r) => r.Reason == "unknown" ? ToolFailure.NotFound(r.Message!) : ToolFailure.Invalid(r.Message!, Js.Obj(("reason", r.Reason!)));

        private static async Task<JsObject> SetNotRelevantAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            int? rev = ctx.Args.Rev();
            (string? reason, bool clear) = ReasonOrClear(ctx);
            string path = "item:" + fieldId + ".value";
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FieldAccess.Find(session.Base, fieldId);
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The field's value");
                MarkResult r = FieldMarks.SetNotRelevant(session, fieldId, clear ? null : reason, ctx.Args.Note);
                if (!r.Ok) throw MarkFailure(r);
                if (!clear && FieldState.IsTypeFilled(t.Item)) warnings.Add("The field also has a value; both are kept (the mark does not delete it). With the mark the page counts the field as done.");
                extras.Set("path", path);
                extras.Set("notRelevant", clear ? JsNull.Instance : Js.Obj(("reason", reason!)));
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> SetNoContentAsync(ToolContext ctx)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            int? rev = ctx.Args.Rev();
            (string? reason, bool clear) = ReasonOrClear(ctx);
            string path = "item:" + fieldId + ".value";
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldAccess.Find(session.Base, fieldId);
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                FieldAccess.CheckRev(session.Base, path, rev, "The field's value");
                MarkResult r = FieldMarks.SetNoContent(session, fieldId, clear ? null : reason, ctx.Args.Note);
                if (!r.Ok) throw MarkFailure(r);
                extras.Set("path", path);
                extras.Set("noContent", clear ? JsNull.Instance : Js.Obj(("reason", reason!)));
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }
    }
}
