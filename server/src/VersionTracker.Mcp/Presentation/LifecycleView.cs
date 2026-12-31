// The lifecycle of a version in the shape the lifecycle tools return (display only): the moves the "⋯" menu offers with the tool that makes each (none for the release), and the release gate with its blocking and warning fields.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Lifecycle presentation helpers.</summary>
    public static class LifecycleView
    {
        /// <summary>The tool that makes a move; null for the release, which is done only in the page (it writes the completion export files).</summary>
        public static string? ToolOf(string moveId) => moveId switch { "release" => null, "hold" => "hold_version", "cancel" => "cancel_version", _ => "reactivate_version" };

        private static string LabelOf(string moveId) => moveId switch
        {
            "release" => "Release",
            "hold" => "Put on hold",
            "resume" => "Resume (back to active)",
            "reactivate" => "Return to active",
            _ => "Cancel the version"
        };

        /// <summary>[{id, label, tool, to, permission}] the moves the menu offers from the stored status; tool is null and pageOnly true for the release; permission is the object the server's authorizer checks (display only).</summary>
        public static JsArray Moves(JsValue? status) => new JsArray(Lifecycle.Moves(status).Select(m => (JsValue)Js.Obj(
            ("id", m.Id), ("label", LabelOf(m.Id)), ("tool", ToolOf(m.Id) is string tool ? new JsString(tool) : JsNull.Instance), ("pageOnly", m.Id == "release"), ("to", m.To), ("permission", m.Perm == "release" ? "version.release" : "version.status.set"),
            ("needsConfirm", m.Id == "cancel"))));

        private static JsArray Entries(JsObject doc, IReadOnlyList<GateEntry> entries) => new JsArray(entries.Select(e =>
        {
            FoundItem? found = e.ItemId is JsString id ? DocumentPaths.FindItem(doc, id.Value) : null;
            return (JsValue)Js.Obj(("stageId", e.StageId), ("stage", e.StageTitle), ("fieldId", e.ItemId), ("label", e.Label), ("requirement", e.Requirement), ("type", found is null ? null : Js.Get(Js.Get(found.Item, "def"), "type")));
        }));

        /// <summary>The gate for a move to "released" on this document: {mode, allowed, needsConfirm, blockers, warnings}; the field lists carry the stage, label, requirement and type.</summary>
        public static JsObject Gate(JsObject doc, GateResult gate) => Js.Obj(
            ("mode", gate.Mode), ("allowed", gate.Allowed), ("needsConfirm", gate.NeedsConfirm),
            ("blockers", Entries(doc, gate.Blockers)), ("warnings", Entries(doc, gate.Warnings)));
    }
}
