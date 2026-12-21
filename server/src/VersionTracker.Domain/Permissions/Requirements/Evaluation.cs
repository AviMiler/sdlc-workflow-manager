// Judges a requirement result for one user (port of evaluate in the former js/model/permissionsRequired.js): one denial per invalid path and per unmet requirement.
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
        private static readonly string[] ListTiers = { "perform", "slot" };

        /// <summary>
        /// Invalid paths are denied with their reason (and cause); a gate-blocked requirement with 'gate-blocked'; an unmet
        /// requirement with 'not-listed' when it offers the perform/slot tier, else 'forbidden'.
        /// </summary>
        public static Evaluated Evaluate(RequiredResult required, JsValue? user, AccessContext ctx)
        {
            var denied = new List<Denial>();
            foreach (PathReason i in required.Invalid) denied.Add(new Denial(i.Path, new string[0], i.Reason, string.IsNullOrEmpty(i.Cause) ? null : i.Cause));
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
