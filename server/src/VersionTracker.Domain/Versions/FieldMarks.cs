// The two marks a field can carry besides its value: "not relevant" with a reason and, on a dynamic list, "no content" with a reason (as fieldRow.js and listWidget.js write them: a patch of `na` / `noContent` on the field's value, leaving the data alone), with the page's conditions: the type must allow the mark, a mark on a field counted per position is never honored, "no content" only while no counted row exists, and the reason must not be blank.
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>Ok, or why the mark was refused (Reason is a short code, Message an English sentence).</summary>
    public sealed record MarkResult(bool Ok, string? Reason, string? Message)
    {
        /// <summary>Success.</summary>
        public static readonly MarkResult Done = new MarkResult(true, null, null);
    }

    /// <summary>Not-relevant and no-content marks.</summary>
    public static class FieldMarks
    {
        private static MarkResult No(string reason, string message) => new MarkResult(false, reason, message);

        /// <summary>
        /// Marks the field "not relevant" with a reason, or clears the mark (reason null). Marking needs def.allowNA, a field not counted per position and a non-blank reason; clearing is always allowed.
        /// The value's data is left as it is.
        /// </summary>
        public static MarkResult SetNotRelevant(EditSession session, string itemId, string? reason, string? note)
        {
            FoundItem? found = DocumentPaths.FindItem(session.Working, itemId);
            if (found is null) return No("unknown", "no such field");
            JsValue item = found.Item;
            string path = "item:" + itemId + ".value";
            if (reason is null)
            {
                session.Patch(path, Js.Obj(("na", JsNull.Instance)), note);
                return MarkResult.Done;
            }
            if (ItemCompletion.IsDisplayOnly(Js.Get(Js.Get(item, "def"), "type"))) return No("display-only", "a heading or note has no value");
            if (TeamRules.IsSlotted(item)) return No("slotted", "this field is counted per position (approval of all / go-no-go); a not-relevant mark is not honored on it");
            if (!Js.Truthy(Js.Get(Js.Get(item, "def"), "allowNA"))) return No("not-allowed", "this field does not allow 'not relevant'");
            if (Js.Trim(reason).Length == 0) return No("blank-reason", "a reason is required: the field counts as done only with a reason");
            session.Patch(path, Js.Obj(("na", Js.Obj(("reason", reason)))), note);
            return MarkResult.Done;
        }

        /// <summary>
        /// Marks a dynamic list "no content" with a reason, or clears the mark (reason null). Marking needs def.config.allowNoContent, a non-blank reason and no counted row; clearing is always allowed.
        /// </summary>
        public static MarkResult SetNoContent(EditSession session, string itemId, string? reason, string? note)
        {
            FoundItem? found = DocumentPaths.FindItem(session.Working, itemId);
            if (found is null) return No("unknown", "no such field");
            JsValue item = found.Item;
            string path = "item:" + itemId + ".value";
            if (!ListRows.IsList(Js.Get(Js.Get(item, "def"), "type"))) return No("not-list", "'no content' exists only on dynamic list fields");
            if (reason is null)
            {
                session.Patch(path, Js.Obj(("noContent", JsNull.Instance)), note);
                return MarkResult.Done;
            }
            if (!Js.StrictEquals(Js.Get(Js.Get(Js.Get(item, "def"), "config"), "allowNoContent"), JsBoolean.True)) return No("not-allowed", "this list does not allow 'no content'");
            int rows = ListRows.CountedRowData(item).Count;
            if (rows > 0) return No("has-rows", "the list has " + rows + " row(s) that count; 'no content' is only for a list without rows");
            if (Js.Trim(reason).Length == 0) return No("blank-reason", "a reason is required");
            session.Patch(path, Js.Obj(("noContent", Js.Obj(("reason", reason)))), note);
            return MarkResult.Done;
        }
    }
}
