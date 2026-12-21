// set_approval and set_vote (docs/MCP_STAGE3_PLAN.md §2): recording an approval decision or a go/no-go vote as the version page does (Domain Decisions.Apply, a port of applyDecision). An ordinary approval keeps one decision in the field's value; an approval of everyone and a go/no-go keep one decision per position (a slot, its own element), one position per call. Undoing a decision is writing 'pending' (the history keeps the old one; no confirm). The checks of the page run whatever the enforcement mode (the caller must perform the field, or be assigned to the slot's position); the authorizer decides on top of them.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The decision tools.</summary>
    public static class DecisionTools
    {
        /// <summary>The two tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_approval", "Approve or reject",
                "Record your decision on an approval field: approved, rejected or pending (pending undoes a decision; the comment is then cleared). An ordinary approval ('any', one decision for the field) takes no positionId; an approval of everyone ('all') needs positionId: the position whose slot you decide, one per call, and you must be assigned to it. Rejecting needs a comment when the field requires one. comment is the decision's comment (saved with the decision); note is the optional history note. rev = the rev of the decision: the field's valueRev for 'any', the slot's rev from get_field (slots[].rev; null if never decided) for 'all'. Overriding another user's decision needs a note when the version's rules require one (status needs-note: ask the user, then call again with note). The result shows the previous decision.",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[]
                {
                    ("decision", Schema.Enum("approved, rejected, or pending (= undo)", "approved", "rejected", "pending")), ("comment", Schema.Str("The decision's comment (required to reject when the field says so)")),
                    ("positionId", Schema.Str("Position id of the slot (approval of everyone only)")), ("rev", FieldSchema.EntryRev("the decision (valueRev for an ordinary approval, the slot's rev for an approval of everyone)"))
                }, Schema.WriteCommon()), "file", "fieldId", "decision", "rev"), false, false, ApprovalAsync),
            new ToolSpec("set_vote", "Go / No-Go vote",
                "Record the vote of one position on a go/no-go field: go, no_go or pending (pending undoes the vote). Each position is its own slot and call; you must be assigned to that position in this version. comment is the vote's comment; note is the optional history note. rev = the slot's rev from get_field (slots[].rev; null if the position never voted). Overriding another user's vote needs a note when the rules require one (status needs-note).",
                Schema.Object(Schema.Props(FieldSchema.Head, new (string, JsObject)[]
                {
                    ("positionId", Schema.Str("Position id of the slot (get_field slots)")), ("vote", Schema.Enum("go, no_go, or pending (= undo)", "go", "no_go", "pending")),
                    ("comment", Schema.Str("The vote's comment")), ("rev", FieldSchema.EntryRev("the slot"))
                }, Schema.WriteCommon()), "file", "fieldId", "positionId", "vote", "rev"), false, false, VoteAsync)
        };

        private static Task<JsObject> ApprovalAsync(ToolContext ctx) => RunAsync(ctx, "approval");

        private static Task<JsObject> VoteAsync(ToolContext ctx) => RunAsync(ctx, "gonogo");

        private static JsValue DataOf(JsValue? el) => (Js.Truthy(el) ? Js.Get(el, "data") : null) ?? new JsObject();

        private static JsObject Previous(JsValue? el, string key)
        {
            JsValue? state = Js.Truthy(el) ? Js.Get(DataOf(el), key) : null;
            if (!Js.Truthy(state) || Js.IsString(state, "pending")) return Js.Obj(("state", "pending"));
            return Js.Obj(("state", state), ("comment", Js.Get(DataOf(el), "comment") ?? new JsString("")), ("by", Js.Get(el, "by")), ("at", Js.Get(el, "at")), ("rev", Js.Get(el, "rev")));
        }

        private static async Task<JsObject> RunAsync(ToolContext ctx, string kind)
        {
            (string file, string fieldId) = FieldSchema.Read(ctx);
            string key = kind == "approval" ? "decision" : "vote";
            string choice = ctx.Args.String(key);
            string comment = ctx.Args.OptionalString("comment") ?? "";
            string? position = ctx.Args.OptionalString("positionId")?.Trim();
            int? rev = ctx.Args.Rev();
            VersionWorld world = await VersionWorld.LoadBasicAsync(ctx).ConfigureAwait(false);
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                FieldTarget t = FieldAccess.Find(session.Base, fieldId);
                if (t.Type != kind) throw ToolFailure.Invalid("The field " + fieldId + " is a " + t.Type + (t.Type == "approval" ? ": use set_approval" : t.Type == "gonogo" ? ": use set_vote" : ", not " + (kind == "approval" ? "an approval" : "a go/no-go") + " field"));
                bool slotted = TeamRules.IsSlotted(t.Item);
                List<string> slots = TeamRules.SlotKeys(t.Item);
                if (slotted && string.IsNullOrEmpty(position)) throw ToolFailure.Invalid("'positionId' is required: this field is counted per position (positions: " + string.Join(", ", slots) + ")");
                if (!slotted && position is not null) throw ToolFailure.Invalid("'positionId' is not used for an ordinary approval (one decision for the whole field); leave it out");
                var warnings = new JsArray();
                FieldAccess.RequireUnlocked(session.Base, fieldId, warnings);
                string path = "item:" + fieldId + ".value" + (slotted ? ".entries." + position : "");
                FieldAccess.CheckRev(session.Base, path, rev, slotted ? "The slot of position " + position : "The field's decision");
                JsValue? before = slotted ? t.Entry(position!) : t.Value;
                string positionName = slotted ? Js.ToJsString(world.PositionName(position!)) : "";
                var input = new DecisionInput(position, kind == "approval" ? choice : null, kind == "approval" ? null : choice, choice == "pending" ? "" : comment);
                DecisionResult r = Decisions.Apply(session, fieldId, world.UserId, input, ctx.Args.Note);
                if (!r.Ok) throw Failure(r.Reason!, t, position, positionName, slots);
                extras.Set("path", path);
                if (slotted) extras.Set("positionId", position!);
                extras.Set("previous", Previous(before, key));
                extras.Set("recorded", Js.Obj((key, choice), ("comment", choice == "pending" ? "" : comment)));
                if (choice == "pending") extras.Set("undone", true);
                FieldAccess.Describe(extras, session.Working, fieldId, warnings);
            }).ConfigureAwait(false);
        }

        /// <summary>The page's refusal as a tool failure: who may not (forbidden, with the page's reason) or what is wrong with the input.</summary>
        private static ToolFailure Failure(string reason, FieldTarget t, string? position, string positionName, List<string> slots)
        {
            string at = position is null ? "" : " (position " + position + (positionName.Length > 0 && positionName != position ? " " + positionName : "") + ")";
            switch (reason)
            {
                case "role":
                    return new ToolFailure("forbidden", "You are not assigned to the position that performs this field" + at + ", so you cannot decide here; the page refuses it in every enforcement mode.", Js.Obj(("verdict", Js.Obj(("reason", "role")))));
                case "unstaffed":
                    return new ToolFailure("forbidden", "Nobody is assigned to the position" + (position is null ? "s that perform" : at) + " in this version, so no decision can be recorded; assign someone first (assign_team).", Js.Obj(("verdict", Js.Obj(("reason", "unstaffed")))));
                case "not-slot":
                    return ToolFailure.Invalid("'positionId' must be one of the field's positions: " + string.Join(", ", slots));
                case "comment":
                    return ToolFailure.Invalid("Rejecting requires a comment on this field: pass comment.");
                case "unknown":
                    return ToolFailure.NotFound("No field " + t.Id + " in this version");
                default:
                    return ToolFailure.Invalid("Not a valid decision for this field (" + reason + ")");
            }
        }
    }
}
