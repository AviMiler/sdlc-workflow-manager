// What every field-filling tool does before and after its change (docs/MCP_STAGE3_PLAN.md §2): find a visible field with a value, stop on a dependency lock (the one model rule beyond the authorizer, with the decision checks), compare the rev the agent read with the file (a different rev = conflict, never an overwrite), and describe the field after the change (state and warnings).
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>A field of a version found for writing.</summary>
    public sealed record FieldTarget(JsValue Stage, JsValue Item, string Id, string Type)
    {
        /// <summary>The field's definition content (def element).</summary>
        public JsValue? Def => Js.Get(Item, "def");

        /// <summary>The field's config (an empty object when absent).</summary>
        public JsValue Config => Js.Or(Js.Get(Def, "config"), new JsObject())!;

        /// <summary>The value element, or null.</summary>
        public JsValue? Value => Js.Get(Item, "value") is JsObject v ? v : null;

        /// <summary>value.data, or an empty object.</summary>
        public JsValue Data => Js.Or(Value is null ? null : Js.Get(Value, "data"), new JsObject())!;

        /// <summary>value.entries, or null.</summary>
        public JsValue? Entries => Value is not null && Js.Get(Value, "entries") is JsObject e ? e : null;

        /// <summary>The element at value.entries.&lt;key&gt;, or null.</summary>
        public JsValue? Entry(string key) => Entries is JsObject e && e.Get(key) is JsObject x ? x : null;
    }

    /// <summary>Shared steps of the filling tools.</summary>
    public static class FieldAccess
    {
        /// <summary>The field in the version's document: not-found for an unknown or hidden field (the screen does not show it), invalid for a heading or note.</summary>
        public static FieldTarget Find(JsObject doc, string fieldId)
        {
            FoundItem? f = DocumentPaths.FindItem(doc, fieldId);
            if (f is null) throw ToolFailure.NotFound("No field " + fieldId + " in this version (get_version lists the fields)");
            if (Js.Truthy(Js.Get(Js.Get(f.Item, "def"), "hidden")) || Js.Truthy(Js.Get(Js.Get(f.Stage, "def"), "hidden"))) throw ToolFailure.NotFound("The field " + fieldId + " is hidden in this version (get_version does not list hidden fields)");
            JsValue? type = Js.Get(Js.Get(f.Item, "def"), "type");
            if (ItemCompletion.IsDisplayOnly(type)) throw ToolFailure.Invalid("The field " + fieldId + " is a heading or a note: it has no value to fill");
            return new FieldTarget(f.Stage, f.Item, fieldId, Js.ToJsString(type));
        }

        private static string DependencyText(JsValue dep) =>
            Js.Truthy(Js.Get(dep, "itemId")) ? "field \"" + Js.ToJsString(Js.Get(dep, "label")) + "\" (" + Js.ToJsString(Js.Get(dep, "itemId")) + ") is not complete"
                : "stage \"" + Js.ToJsString(Js.Get(dep, "title")) + "\" (" + Js.ToJsString(Js.Get(dep, "stageId")) + ") is not done";

        /// <summary>
        /// The dependency rule of the page: a field (or its stage) with an unmet 'block' dependency is closed (status 'locked', nothing written, also for dry_run); unmet 'warn' dependencies are added to warnings.
        /// Judged on the document as read, before the change.
        /// </summary>
        public static void RequireUnlocked(JsObject doc, string fieldId, JsArray warnings)
        {
            JsObject state = Dependencies.ItemEditState(doc, fieldId);
            foreach (JsValue w in ((JsArray)state.Get("warnings")!).Items) warnings.Add("Warning: " + DependencyText(w) + " (a 'warn' dependency, writing is allowed).");
            var blocks = (JsArray)state.Get("blocks")!;
            if (blocks.Count == 0) return;
            throw new ToolFailure("locked", "This field is locked, as on the page, until: " + string.Join("; ", blocks.Items.Select(DependencyText)) + ". Nothing was written.", Js.Obj(("blocks", blocks)));
        }

        /// <summary>
        /// Compares the rev the agent gave with the element in the file just read: an existing element needs exactly its rev, one that does not exist needs null. Otherwise 'conflict' with the current content, who wrote it and when; nothing is sent.
        /// </summary>
        public static void CheckRev(JsObject baseDoc, string path, int? given, string what, string reread = "get_field")
        {
            JsValue? el = DocumentPaths.GetAt(baseDoc, path);
            JsValue? current = el is JsObject ? Js.Get(el, "rev") : null;
            bool same = el is JsObject ? current is JsNumber n && given is not null && n.Value == given.Value : given is null;
            if (same) return;
            JsObject conflict = Js.Obj(("path", path), ("yourRev", given is null ? JsNull.Instance : new JsNumber(given.Value)), ("currentRev", current ?? JsNull.Instance));
            if (el is JsObject)
            {
                conflict.Set("current", ElementModel.ContentOf(el));
                conflict.Set("by", Js.Get(el, "by"));
                conflict.Set("at", Js.Get(el, "at"));
                conflict.Set("note", Js.Get(el, "note"));
            }
            string now = el is JsObject ? "it is now at rev " + Js.ToJsString(current) : "it was never written";
            throw new ToolFailure("conflict", what + " changed since you read it (your rev " + (given is null ? "null" : given.Value.ToString()) + ", " + now + "). Read it again with " + reread + " and ask the user; nothing was written.", Js.Obj(("conflicts", new JsArray(new JsValue[] { conflict }))));
        }

        /// <summary>The field's summary and its state after the change (judged on the working copy), as the page would show it.</summary>
        public static void Describe(JsObject extras, JsObject working, string fieldId, JsArray warnings)
        {
            FoundItem item = DocumentPaths.FindItem(working, fieldId)!;
            JsValue? def = Js.Get(item.Item, "def");
            extras.Set("field", Js.Obj(("id", fieldId), ("label", Js.Get(def, "label") ?? new JsString("")), ("type", Js.Get(def, "type"))));
            extras.Set("state", Js.Obj(("complete", FieldState.IsComplete(item.Item)), ("blocked", FieldState.IsBlocked(item.Item)), ("filled", FieldState.IsFilled(item.Item)), ("counted", FieldState.IsCounted(item.Item)), ("notRelevant", FieldState.HasValidNA(item.Item))));
            extras.Set("warnings", warnings);
        }

        /// <summary>Adds the English text of a value problem (and a note when the pattern could not be checked) to warnings.</summary>
        public static void AddProblem(JsArray warnings, ValueProblem problem)
        {
            if (problem.Any) warnings.Add(problem.English);
            else if (problem.Uncertain) warnings.Add("The field's text pattern could not be checked by the server; the page may still show the field as not complete.");
        }

        /// <summary>After a save the new rev of the written path (from the server's applied list); null when none.</summary>
        public static JsValue? AppliedRev(JsObject result, string path)
        {
            if (result.Get("applied") is not JsArray applied) return null;
            JsValue? hit = applied.Items.FirstOrDefault(a => Js.IsString(Js.Get(a, "path"), path));
            return hit is null ? null : Js.Get(hit, "rev");
        }

        /// <summary>Runs one field edit: VersionWriter.EditAsync, then puts the written path and, when the server answered, its new rev into the result.</summary>
        public static async System.Threading.Tasks.Task<JsObject> EditAsync(ToolContext ctx, string file, System.Action<VersionTracker.Domain.Templates.EditSession, JsObject> build)
        {
            JsObject result = await VersionWriter.EditAsync(ctx, file, build).ConfigureAwait(false);
            if (result.Get("path") is JsString p && AppliedRev(result, p.Value) is JsValue rev) result.Set("rev", rev);
            return result;
        }
    }
}
