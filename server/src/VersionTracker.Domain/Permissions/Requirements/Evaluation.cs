// Judges a requirement result for one user (port of evaluate in js/model/permissionsRequired.js): one denial per invalid path, per phase-B2 path (reason not-implemented) and per unmet requirement.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>One refused path: the acceptable objects ("@tier" for an access tier), the reason, and an optional cause.</summary>
    public sealed record Denial(string Path, IReadOnlyList<string> Objects, string Reason, string? Cause = null)
    {
        /// <summary>{path, objects, reason, cause?}.</summary>
        public JsObject ToJs() => Js.Obj(("path", Path), ("objects", new JsArray(Objects.Select(o => (JsValue)new JsString(o)))), ("reason", Reason),
            ("cause", Cause is null ? null : new JsString(Cause)));
    }

    /// <summary>The verdict of evaluate: ok, and the denials.</summary>
    public sealed record Evaluated(bool Ok, IReadOnlyList<Denial> Denied)
    {
        /// <summary>{ok, denied}.</summary>
        public JsObject ToJs() => Js.Obj(("ok", Ok), ("denied", new JsArray(Denied.Select(d => (JsValue)d.ToJs()))));
    }

    /// <summary>evaluate.</summary>
    public static class Evaluation
    {
        /// <summary>The reason a phase-B2 path is refused with.</summary>
        public const string NotImplemented = "not-implemented";

        private static readonly string[] ListTiers = { "perform", "slot" };

        /// <summary>
        /// Invalid paths are denied with their reason (and cause); phase-B2 paths with 'not-implemented' (cause = the area); a gate-blocked requirement with 'gate-blocked'; an unmet
        /// requirement with 'not-listed' when it offers the perform/slot tier, else 'forbidden'.
        /// </summary>
        public static Evaluated Evaluate(RequiredResult required, JsValue? user, AccessContext ctx)
        {
            var denied = new List<Denial>();
            foreach (PathReason i in required.Invalid) denied.Add(new Denial(i.Path, new string[0], i.Reason, string.IsNullOrEmpty(i.Cause) ? null : i.Cause));
            foreach (PathReason n in required.NotImplemented) denied.Add(new Denial(n.Path, new string[0], NotImplemented, n.Reason));
            foreach (Requirement r in required.Requirements)
            {
                List<string> objects = r.AnyOf.Select(a => a.Label).ToList();
                if (r.Gate == "blocked") { denied.Add(new Denial(r.Path, objects, "gate-blocked")); continue; }
                bool allowed = r.AnyOf.Any(a => a is TierAlternative t ? VersionAccess.TierAllows(user, t, ctx) : PermissionRules.Can(user, ((ObjectAlternative)a).Object, ((ObjectAlternative)a).Scope, ctx));
                if (!allowed) denied.Add(new Denial(r.Path, objects, r.AnyOf.Any(a => a is TierAlternative t && ListTiers.Contains(t.Tier)) ? "not-listed" : "forbidden"));
            }
            return new Evaluated(denied.Count == 0, denied);
        }
    }
}
