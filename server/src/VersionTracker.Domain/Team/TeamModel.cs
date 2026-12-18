// Value types of the version team (js/core/team.js typedefs): who performs a field (PerformersSpec) and the visible team of a version (TeamIndex), with their JS-shaped forms.
using System.Collections.Generic;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Team
{
    /// <summary>Who performs a field. Mode: 'all' (every team member) | 'positions' | 'none' (display-only, or damaged = closed for everyone).</summary>
    public sealed record PerformersSpec(string Mode, IReadOnlyList<string> Positions, bool Damaged)
    {
        /// <summary>Display-only field: no performers.</summary>
        public static readonly PerformersSpec None = new PerformersSpec("none", new string[0], false);

        /// <summary>Missing or invalid performers: nobody.</summary>
        public static readonly PerformersSpec DamagedSpec = new PerformersSpec("none", new string[0], true);

        /// <summary>{mode, positions, damaged}.</summary>
        public JsObject ToJs() => Js.Obj(("mode", Mode), ("positions", Js.StringArray(Positions)), ("damaged", Damaged));
    }

    /// <summary>The visible team of a version: users per position (keys in first-seen order), distinct members, skipped malformed keys, and whether the map itself is damaged.</summary>
    public sealed class TeamIndex
    {
        /// <summary>Creates an index.</summary>
        public TeamIndex(IReadOnlyList<KeyValuePair<string, List<string>>> byPosition, List<string> members, List<string> damagedKeys, bool damagedMap)
        {
            ByPosition = byPosition;
            Members = members;
            DamagedKeys = damagedKeys;
            DamagedMap = damagedMap;
        }

        /// <summary>position -> user ids, in first-seen order.</summary>
        public IReadOnlyList<KeyValuePair<string, List<string>>> ByPosition { get; }

        /// <summary>Distinct user ids on the visible team.</summary>
        public List<string> Members { get; }

        /// <summary>Team keys skipped as malformed (bad key or non-object element).</summary>
        public List<string> DamagedKeys { get; }

        /// <summary>`team` is present but not an object.</summary>
        public bool DamagedMap { get; }

        /// <summary>usersAt: the users of a position (an own key only), else empty.</summary>
        public IReadOnlyList<string> UsersAt(string positionId)
        {
            foreach (var kv in ByPosition) if (kv.Key == positionId) return kv.Value;
            return new string[0];
        }

        /// <summary>{byPosition, members, damagedKeys, damagedMap}.</summary>
        public JsObject ToJs()
        {
            var by = new JsObject();
            foreach (var kv in ByPosition) by.Set(kv.Key, Js.StringArray(kv.Value));
            return Js.Obj(("byPosition", by), ("members", Js.StringArray(Members)), ("damagedKeys", Js.StringArray(DamagedKeys)), ("damagedMap", DamagedMap));
        }

        /// <summary>An empty, undamaged team.</summary>
        public static TeamIndex Empty() => new TeamIndex(new List<KeyValuePair<string, List<string>>>(), new List<string>(), new List<string>(), false);
    }
}
