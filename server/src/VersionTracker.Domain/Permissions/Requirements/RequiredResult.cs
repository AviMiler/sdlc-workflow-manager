// What a write needs (the RequiredResult of js/model/permissionsRequired.js): requirements (ANDed) of alternatives (ORed) that are catalog objects in a scope or access tiers, exempt and invalid paths, plus the server-only list of paths left to phase B2 (refused).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>One acceptable way to satisfy a requirement.</summary>
    public abstract record Alternative
    {
        /// <summary>What a denial lists for it: the object id, or "@&lt;tier&gt;".</summary>
        public abstract string Label { get; }

        /// <summary>The JS object.</summary>
        public abstract JsObject ToJs();
    }

    /// <summary>A catalog object in a scope (null = global): {object, scope}.</summary>
    public sealed record ObjectAlternative(string Object, PermissionScope? Scope) : Alternative
    {
        /// <inheritdoc />
        public override string Label => Object;

        /// <inheritdoc />
        public override JsObject ToJs() => Js.Obj(("object", Object), ("scope", Scope is null ? JsNull.Instance : Scope.ToJs()));
    }

    /// <summary>An access tier (versionAccess.tierAllows): manager / owner / holders / perform / slot / member-or-manager, with the parts that tier reads.</summary>
    public sealed record TierAlternative(string Tier) : Alternative
    {
        /// <summary>manager, member-or-manager: the version scope.</summary>
        public PermissionScope? Scope { get; init; }
        /// <summary>owner: the system (any JSON value; undefined = C# null).</summary>
        public JsValue? ProductId { get; init; }
        /// <summary>holders: the users that must hold a position.</summary>
        public IReadOnlyList<string>? UserIds { get; init; }
        /// <summary>holders: the acceptable positions.</summary>
        public IReadOnlyList<string>? Positions { get; init; }
        /// <summary>perform, slot: the field's STORED performers.</summary>
        public PerformersSpec? Spec { get; init; }
        /// <summary>perform, slot, member-or-manager: the version's STORED team.</summary>
        public TeamIndex? Team { get; init; }
        /// <summary>slot: the position of the slot.</summary>
        public string? Key { get; init; }

        /// <inheritdoc />
        public override string Label => "@" + Tier;

        /// <summary>{tier:'manager', scope}.</summary>
        public static TierAlternative Manager(PermissionScope? scope) => new TierAlternative("manager") { Scope = scope };
        /// <summary>{tier:'owner', productId}.</summary>
        public static TierAlternative Owner(JsValue? productId) => new TierAlternative("owner") { ProductId = productId };
        /// <summary>{tier:'holders', userIds, positions}.</summary>
        public static TierAlternative Holders(IReadOnlyList<string> userIds, IReadOnlyList<string> positions) => new TierAlternative("holders") { UserIds = userIds, Positions = positions };
        /// <summary>{tier:'perform', spec, team}.</summary>
        public static TierAlternative Perform(PerformersSpec spec, TeamIndex team) => new TierAlternative("perform") { Spec = spec, Team = team };
        /// <summary>{tier:'slot', spec, team, key}.</summary>
        public static TierAlternative Slot(PerformersSpec spec, TeamIndex team, string key) => new TierAlternative("slot") { Spec = spec, Team = team, Key = key };

        /// <inheritdoc />
        public override JsObject ToJs() => Tier switch
        {
            "manager" => Js.Obj(("tier", Tier), ("scope", Scope?.ToJs())),
            "owner" => Js.Obj(("tier", Tier), ("productId", ProductId)),
            "holders" => Js.Obj(("tier", Tier), ("userIds", UserIds is null ? null : Js.StringArray(UserIds)), ("positions", Positions is null ? null : Js.StringArray(Positions))),
            "perform" => Js.Obj(("tier", Tier), ("spec", Spec?.ToJs()), ("team", Team?.ToJs())),
            "slot" => Js.Obj(("tier", Tier), ("spec", Spec?.ToJs()), ("team", Team?.ToJs()), ("key", Key is null ? null : new JsString(Key))),
            _ => Js.Obj(("tier", Tier), ("scope", Scope?.ToJs()), ("team", Team?.ToJs()))
        };
    }

    /// <summary>One requirement: any alternative will do; Gate 'blocked' = the release gate refuses (no alternative helps).</summary>
    public sealed record Requirement(string Path, IReadOnlyList<Alternative> AnyOf, string? Gate = null)
    {
        /// <summary>{path, anyOf[, gate]}.</summary>
        public JsObject ToJs() => Js.Obj(("path", Path), ("anyOf", new JsArray(AnyOf.Select(a => (JsValue)a.ToJs()))), ("gate", Gate is null ? null : new JsString(Gate)));
    }

    /// <summary>A path with a reason (exempt, invalid) and an optional cause.</summary>
    public sealed record PathReason(string Path, string Reason, string? Cause = null)
    {
        /// <summary>{path, reason[, cause]}.</summary>
        public JsObject ToJs() => Js.Obj(("path", Path), ("reason", Reason), ("cause", Cause is null ? null : new JsString(Cause)));
    }

    /// <summary>
    /// The requirements of a write. Requirements are ANDed; Exempt paths need nothing; Invalid paths are never allowed.
    /// NotImplemented (server only, not in the JS shape): paths whose rules belong to phase B2 (Reason = 'side-lists' | 'components' | 'archive'); always refused.
    /// </summary>
    public sealed class RequiredResult
    {
        /// <summary>ANDed requirements.</summary>
        public List<Requirement> Requirements { get; } = new List<Requirement>();
        /// <summary>Paths that need nothing (bootstrap and self-service).</summary>
        public List<PathReason> Exempt { get; } = new List<PathReason>();
        /// <summary>Paths no one may write through this route.</summary>
        public List<PathReason> Invalid { get; } = new List<PathReason>();
        /// <summary>Paths left to phase B2 (Reason = the area).</summary>
        public List<PathReason> NotImplemented { get; } = new List<PathReason>();

        /// <summary>Adds a requirement with one alternative.</summary>
        public void Need(string path, Alternative alt) => Requirements.Add(new Requirement(path, new[] { alt }));

        /// <summary>Adds an invalid path.</summary>
        public void Refuse(string path, string reason, string? cause = null) => Invalid.Add(new PathReason(path, reason, cause));

        /// <summary>{requirements, exempt, invalid} (the JS shape; NotImplemented is not part of it).</summary>
        public JsObject ToJs() => Js.Obj(
            ("requirements", new JsArray(Requirements.Select(r => (JsValue)r.ToJs()))),
            ("exempt", new JsArray(Exempt.Select(e => (JsValue)e.ToJs()))),
            ("invalid", new JsArray(Invalid.Select(i => (JsValue)i.ToJs()))));
    }
}
