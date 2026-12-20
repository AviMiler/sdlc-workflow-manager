// Recording an approval decision or a go/no-go vote (port of applyDecision in js/model/versions.js): who may decide (the field's performers, or the position of a slot), what a decision may hold, and the edit written into the session. These checks belong to the data model of the page, not to the authorizer, so they apply whatever the enforcement mode is.
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>What to record: entryKey = the position of a slot (go/no-go, or an approval of kind "all"; ignored otherwise); decision for an approval, vote for a go/no-go; comment.</summary>
    public sealed record DecisionInput(string? EntryKey, string? Decision, string? Vote, string? Comment);

    /// <summary>Ok, or the reason of the refusal: unknown | not-decision | unstaffed | not-slot | role | invalid | comment.</summary>
    public sealed record DecisionResult(bool Ok, string? Reason);

    /// <summary>applyDecision.</summary>
    public static class Decisions
    {
        private static readonly string[] DecisionValues = { "approved", "rejected", "pending" };
        private static readonly string[] Votes = { "go", "no_go", "pending" };

        /// <summary>The Hebrew refusal text of the page (versionEdit.decisionError); roleLabel is the position name.</summary>
        public static string HebrewReason(string reason, string? roleLabel)
        {
            string tail = string.IsNullOrEmpty(roleLabel) ? "" : " (" + roleLabel + ")";
            switch (reason)
            {
                case "role": return "אינך משובץ לתפקיד שמבצע את השדה" + tail;
                case "unstaffed": return "התפקיד טרם שובץ בגירסה" + tail + ", ולכן אי אפשר לרשום החלטה";
                case "not-slot": return "התפקיד אינו מבצע את השדה";
                case "comment": return "דחייה דורשת הערה";
                case "invalid": return "החלטה לא חוקית";
                default: return "לא ניתן לרשום החלטה בשדה זה";
            }
        }

        /// <summary>
        /// applyDecision(session, itemId, user, input): writes {data:{decision|vote, comment}} to the value (approval kind "any") or to the slot entry of the position, and returns Ok; otherwise nothing is written.
        /// note is the history note of the change (the page passes none).
        /// </summary>
        public static DecisionResult Apply(EditSession session, string itemId, string userId, DecisionInput input, string? note = null)
        {
            FoundItem? found = DocumentPaths.FindItem(session.Working, itemId);
            if (found is null) return new DecisionResult(false, "unknown");
            JsValue item = found.Item;
            string type = Js.ToJsString(Js.Get(Js.Get(item, "def"), "type"));
            if (type != "approval" && type != "gonogo") return new DecisionResult(false, "not-decision");
            string comment = input.Comment ?? "";
            TeamIndex idx = TeamRules.TeamIndexOf(session.Working);
            bool slotted = TeamRules.SlotKeys(item).Count > 0 || type == "gonogo" || TeamRules.ApprovalModeOf(item) == "all";
            string key = input.EntryKey ?? "";
            if (!slotted)
            {
                if (!TeamRules.CanPerform(new JsString(userId), item, idx))
                    return new DecisionResult(false, TeamRules.PerformersSpecOf(item).Mode == "positions" && TeamRules.WaitingFor(item, idx).Count > 0 ? "unstaffed" : "role");
            }
            else
            {
                if (!TeamRules.SlotKeys(item).Contains(key)) return new DecisionResult(false, "not-slot");
                if (!TeamRules.CanActForSlot(new JsString(userId), item, key, idx)) return new DecisionResult(false, idx.UsersAt(key).Count > 0 ? "role" : "unstaffed");
            }
            if (type == "approval")
            {
                if (input.Decision is null || !System.Array.Exists(DecisionValues, d => d == input.Decision)) return new DecisionResult(false, "invalid");
                JsValue? cfg = Js.Get(Js.Get(item, "def"), "config");
                if (input.Decision == "rejected" && Js.IsPlain(cfg) && Js.Truthy(Js.Get(cfg, "requireCommentOnReject")) && Js.Trim(comment).Length == 0) return new DecisionResult(false, "comment");
                JsObject content = Js.Obj(("data", Js.Obj(("decision", input.Decision), ("comment", comment))));
                if (slotted) session.Set("item:" + itemId + ".value.entries." + key, content, note);
                else session.Patch("item:" + itemId + ".value", content, note);
                return new DecisionResult(true, null);
            }
            if (input.Vote is null || !System.Array.Exists(Votes, v => v == input.Vote)) return new DecisionResult(false, "invalid");
            session.Set("item:" + itemId + ".value.entries." + key, Js.Obj(("data", Js.Obj(("vote", input.Vote), ("comment", comment)))), note);
            return new DecisionResult(true, null);
        }
    }
}
