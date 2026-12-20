// get_release_gate, release_version, hold_version, reactivate_version, cancel_version (docs/MCP_STAGE4_PLAN.md §2): the "⋯" menu of the version page. Each move writes meta.status exactly as the page does (Lifecycle.ChangeStatus = versions.changeStatus through the release gate), only the moves the menu offers from the current lifecycle, judged on the latest file (no rev: a whole state, like the team tools). A gate that blocks is 'gate-blocked' (also with dry_run); a gate that warns needs confirm: true; cancel always needs confirm: true. Who may do it (version.release, version.status.set, version.gate.override) is the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The lifecycle tools.</summary>
    public static class LifecycleTools
    {
        private static readonly JsObject FileProp = Schema.Str("The version file name from list_versions (e.g. prd_a1b2c3d4__4.2.0__ab12.json)");
        private static readonly (string, JsObject) ConfirmProp = ("confirm", Schema.Bool("true = the user agreed. Required to release over a release gate that warns (overriding it), and always to cancel. Not needed with dry_run"));

        /// <summary>The five tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("get_release_gate", "Release gate", "The release gate of a live version as the page's \"release\" action would meet it, on the saved file: the lifecycle now, the lifecycle moves the page's \"⋯\" menu offers from it (with the tool for each), and the gate: mode (enforce / warn / off), allowed (false = blocked: fields that must be completed first), needsConfirm (warnings: releasing anyway overrides the gate and needs confirm: true and the permission to override it), and the blocking and warning fields (stage, label, requirement, type). Read-only; release_version with dry_run adds the server's answer for you.",
                Schema.Object(new[] { ("file", FileProp) }, "file"), true, false, GateAsync),
            new ToolSpec("release_version", "Release version", "Move a version to released, as the page's \"שחרור\" does (only from an active version). The release gate decides: blocked (enforce mode with an incomplete 'block' field) = status 'gate-blocked' with the fields, nothing written; warnings only = 'invalid' with requiresConfirm unless confirm is true (ask the user: it overrides the gate, which also needs the permission to override it, the server decides); clean = released. Released versions lock their components. Return it later with reactivate_version. No rev: it is judged on the latest file; already released = unchanged. dry_run shows the gate and the server's answer without writing.",
                Schema.Object(Schema.Props(new[] { ("file", FileProp), ConfirmProp }, Schema.WriteCommon()), "file"), false, true, ctx => MoveAsync(ctx, "release")),
            new ToolSpec("hold_version", "Put version on hold", "Put an active version on hold (\"השהיה\"): it stops counting as running and its health shows on hold. Only from an active version; already on hold = unchanged. Undo with reactivate_version.",
                Schema.Object(Schema.Props(new[] { ("file", FileProp) }, Schema.WriteCommon()), "file"), false, false, ctx => MoveAsync(ctx, "hold")),
            new ToolSpec("reactivate_version", "Reactivate version", "Make a version active again: resume (\"חידוש\") from on hold, or return to active (\"החזרה לפעילות\") from released or cancelled. The version gets the plain active status; already active = unchanged.",
                Schema.Object(Schema.Props(new[] { ("file", FileProp) }, Schema.WriteCommon()), "file"), false, false, ctx => MoveAsync(ctx, "reactivate")),
            new ToolSpec("cancel_version", "Cancel version", "Cancel a version (\"ביטול גירסה\"), from active or on hold only. The page asks \"cancel the version?\": ask the user and pass confirm: true. Cancelled versions lock their components; nothing is deleted, and reactivate_version brings it back. Already cancelled = unchanged.",
                Schema.Object(Schema.Props(new[] { ("file", FileProp), ConfirmProp }, Schema.WriteCommon()), "file"), false, true, ctx => MoveAsync(ctx, "cancel"))
        };

        private static async Task<JsObject> GateAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            JsValue? status = Js.Get(Js.Get(doc.Get("meta"), "status"), "value");
            GateResult gate = ReleaseGate.CheckStatusChange(doc, new JsString("released"));
            return Js.Obj(("status", "ok"), ("file", file), ("storedStatus", status), ("lifecycle", VersionState.LifecycleOf(status)), ("moves", LifecycleView.Moves(status)),
                ("gate", LifecycleView.Gate(doc, gate)), ("componentsLocked", VersionComponents.IsLocked(doc)));
        }

        /// <summary>The lifecycle a tool's move ends in.</summary>
        private static string TargetLife(string tool) => tool switch { "release" => "released", "hold" => "on_hold", "cancel" => "cancelled", _ => "active" };

        private static async Task<JsObject> MoveAsync(ToolContext ctx, string tool)
        {
            string file = VersionTools.VersionFile(ctx);
            bool confirm = ctx.Args.OptionalBool("confirm") ?? false;
            bool dry = ctx.Args.DryRun;
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            JsValue? stored = Js.Get(Js.Get(doc.Get("meta"), "status"), "value");
            string from = VersionState.LifecycleOf(stored);
            string target = TargetLife(tool);
            if (from == target)
                return Js.Obj(("status", "unchanged"), ("message", "The version is already " + (target == "active" ? "active" : target == "on_hold" ? "on hold" : target) + "; nothing to change."), ("file", file), ("lifecycle", from), ("storedStatus", stored));
            LifecycleMove? move = Lifecycle.Moves(stored).FirstOrDefault(m => VersionState.LifecycleOf(new JsString(m.To)) == target);
            if (move is null)
                throw ToolFailure.Invalid("The page does not offer this move from a " + from + " version. Moves from here: " + string.Join(", ", Lifecycle.Moves(stored).Select(m => LifecycleView.ToolOf(m.Id))) + ".", Js.Obj(("lifecycle", from), ("moves", LifecycleView.Moves(stored))));
            if (tool == "cancel" && !confirm && !dry)
                throw ToolFailure.Invalid("Cancelling a version requires confirm: true (ask the user first; reactivate_version brings it back). Nothing was written.", Js.Obj(("requiresConfirm", true)));

            JsObject result = await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                StatusChange change = Lifecycle.ChangeStatus(session, move.To, confirm || dry, ctx.Args.Note);
                JsObject gate = LifecycleView.Gate(session.Base, change.Gate);
                if (change.Reason == "blocked")
                    throw new ToolFailure("gate-blocked", "The release gate blocks this release: " + change.Gate.Blockers.Count + " required field(s) are not complete (enforce mode). Complete them first. Nothing was written.", Js.Obj(("gate", gate)));
                if (change.Gate.NeedsConfirm && !confirm && !dry)
                    throw ToolFailure.Invalid("The release gate warns: " + change.Gate.Warnings.Count + " field(s) are not complete. Releasing anyway overrides the gate and requires confirm: true (ask the user first). Nothing was written.", Js.Obj(("requiresConfirm", true), ("gate", gate)));
                if (move.Id == "release")
                {
                    extras.Set("gate", gate);
                    extras.Set("requiresConfirm", change.Gate.NeedsConfirm);
                }
                extras.Set("from", from);
                extras.Set("to", target);
                extras.Set("storedStatus", move.To);
                var warnings = new JsArray();
                if (change.Gate.NeedsConfirm && !dry) warnings.Add("The release gate was overridden: " + change.Gate.Warnings.Count + " field(s) were not complete.");
                if (change.Gate.NeedsConfirm && dry && !confirm) warnings.Add("Releasing would override the release gate (" + change.Gate.Warnings.Count + " field(s) not complete): a real call needs confirm: true.");
                if (VersionComponents.IsLocked(session.Working)) warnings.Add("The version's components are now read-only (released and cancelled versions lock them, whatever the permissions).");
                extras.Set("warnings", warnings);
                extras.Set("componentsLocked", VersionComponents.IsLocked(session.Working));
            }).ConfigureAwait(false);
            if (Js.IsString(result.Get("status"), "saved") && FieldAccess.AppliedRev(result, "meta.status") is JsValue rev) result.Set("rev", rev);
            return result;
        }
    }
}
