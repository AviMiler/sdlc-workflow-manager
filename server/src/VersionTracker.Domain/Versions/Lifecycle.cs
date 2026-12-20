// The version lifecycle moves (ports of compute.lifecycleMoves and versions.changeStatus): which moves the "⋯" menu offers from a stored status, and a status change in an editing session that goes through the release gate (blocked / needs the user's confirmation / ok).
using System.Collections.Generic;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>One move: Id (release, hold, resume, reactivate, cancel), the status value it stores, and the permission it needs (release = version.release, status = version.status.set).</summary>
    public sealed record LifecycleMove(string Id, string To, string Perm)
    {
        /// <summary>{id, to, perm}.</summary>
        public JsObject ToJs() => Js.Obj(("id", Id), ("to", To), ("perm", Perm));
    }

    /// <summary>The outcome of a status change: Ok, or Reason 'blocked' / 'confirm'; Gate is the release gate result.</summary>
    public sealed record StatusChange(bool Ok, string? Reason, GateResult Gate);

    /// <summary>Lifecycle rules.</summary>
    public static class Lifecycle
    {
        /// <summary>lifecycleMoves: active = release, hold, cancel; on hold = resume, cancel; released or cancelled = reactivate (back to the active value).</summary>
        public static IReadOnlyList<LifecycleMove> Moves(JsValue? status)
        {
            string life = VersionState.LifecycleOf(status);
            var moves = new List<LifecycleMove>();
            if (life == "active")
            {
                moves.Add(new LifecycleMove("release", "released", "release"));
                moves.Add(new LifecycleMove("hold", "on_hold", "status"));
            }
            else moves.Add(new LifecycleMove(life == "on_hold" ? "resume" : "reactivate", VersionState.ActiveValue, "status"));
            if (life == "active" || life == "on_hold") moves.Add(new LifecycleMove("cancel", "cancelled", "status"));
            return moves;
        }

        /// <summary>changeStatus: the gate for the move (only "released" is gated); blocked = refused, a warning gate needs confirmed; otherwise meta.status is set in the session with the note.</summary>
        public static StatusChange ChangeStatus(EditSession session, string newStatus, bool confirmed, string? note = null)
        {
            GateResult gate = ReleaseGate.CheckStatusChange(session.Working, new JsString(newStatus));
            if (!gate.Allowed) return new StatusChange(false, "blocked", gate);
            if (gate.NeedsConfirm && !confirmed) return new StatusChange(false, "confirm", gate);
            session.Set("meta.status", Js.Obj(("value", newStatus)), note ?? "");
            return new StatusChange(true, null, gate);
        }
    }
}
