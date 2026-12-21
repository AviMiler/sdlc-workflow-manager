// Version team rules (port of js/core/team.js): the performers of a field, the team of a version (position -> users), who may perform, unstaffed and waiting positions, the two approval kinds and go/no-go slots.
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Team
{
    /// <summary>The version-team model, same behaviour as js/core/team.js.</summary>
    public static class TeamRules
    {
        /// <summary>Field types that carry no value and so no performers.</summary>
        public static readonly string[] DisplayOnly = { "heading", "info" };

        /// <summary>The most positions a field may list.</summary>
        public const int MaxPositions = 50;

        private static readonly Regex PositionRe = new Regex(@"^[a-z][a-z0-9_]*\z", RegexOptions.CultureInvariant);
        private static readonly Regex UserRe = new Regex(@"^[a-z0-9_]+\z", RegexOptions.CultureInvariant);
        private static readonly string[] Reserved = { "constructor", "prototype" };

        /// <summary>A position id: lower-case letter first, then lower-case letters, digits, '_'; never constructor/prototype.</summary>
        public static bool IsPositionId(JsValue? v) => v is JsString s && PositionRe.IsMatch(s.Value) && !Reserved.Contains(s.Value);

        /// <summary>item.def.type when the def is an object, else undefined.</summary>
        public static JsValue? TypeOf(JsValue? item) => Js.Truthy(item) && Js.IsPlain(Js.Get(item, "def")) ? Js.Get(Js.Get(item, "def"), "type") : null;

        private static bool IsDisplayOnlyItem(JsValue? item) => TypeOf(item) is JsString t && DisplayOnly.Contains(t.Value);

        private static bool IsVisible(JsValue? node) => Js.IsPlain(node) && Js.IsPlain(Js.Get(node, "def")) && !Js.Truthy(Js.Get(Js.Get(node, "def"), "hidden"));

        private static IEnumerable<JsValue> StagesOf(JsValue? doc) =>
            Js.Truthy(doc) && Js.Get(doc, "stages") is JsArray a ? a.Items.Where(IsVisible) : Enumerable.Empty<JsValue>();

        private static IEnumerable<JsValue> ItemsOf(JsValue stage) => Js.Get(stage, "items") is JsArray a ? a.Items.Where(IsVisible) : Enumerable.Empty<JsValue>();

        private static List<string> Unique(IEnumerable<string> list) => list.Distinct().ToList();

        /// <summary>approvalModeOf: 'all' only for an approval whose config says so; anything else reads as 'any'.</summary>
        public static string ApprovalModeOf(JsValue? item)
        {
            if (!Js.IsString(TypeOf(item), "approval")) return "any";
            JsValue? config = Js.Get(Js.Get(item, "def"), "config");
            return Js.IsPlain(config) && Js.IsString(Js.Get(config, "approvalMode"), "all") ? "all" : "any";
        }

        /// <summary>isSlotted: counted per position (go/no-go, or an approval of kind 'all').</summary>
        public static bool IsSlotted(JsValue? item) => Js.IsString(TypeOf(item), "gonogo") || ApprovalModeOf(item) == "all";

        /// <summary>validatePerformers: English problems of an `access` content (empty = valid). opts = the field's type and approval kind.</summary>
        public static List<string> ValidatePerformers(JsValue? content, JsValue? type, JsValue? approvalMode)
        {
            if (!Js.IsPlain(content)) return new List<string> { "access content must be an object" };
            var errors = new List<string>();
            foreach (string k in ((JsObject)content!).Keys) if (k != "performers") errors.Add("unknown key " + k);
            if (type is JsString ts && DisplayOnly.Contains(ts.Value)) errors.Add("a display-only field has no performers");
            JsValue? p = Js.Get(content, "performers");
            if (Js.IsString(p, "all"))
            {
                if (Js.IsString(type, "gonogo") || (Js.IsString(type, "approval") && Js.IsString(approvalMode, "all"))) errors.Add("\"all\" is not allowed here: the field is counted per position");
            }
            else if (p is not JsArray list) errors.Add("performers must be \"all\" or a list of positions");
            else
            {
                if (list.Count < 1) errors.Add("performers needs at least one position");
                if (list.Count > MaxPositions) errors.Add("performers has too many positions");
                if (!list.Items.All(IsPositionId)) errors.Add("performers holds a malformed position id");
                else if (list.Items.Select(x => ((JsString)x).Value).Distinct().Count() != list.Count) errors.Add("performers has a duplicate position");
            }
            return errors;
        }

        /// <summary>performersSpec: who performs a field, read from its `access` element (damaged = nobody).</summary>
        public static PerformersSpec PerformersSpecOf(JsValue? item)
        {
            if (!Js.IsPlain(item) || IsDisplayOnlyItem(item)) return PerformersSpec.None;
            JsValue? el = Js.Get(item, "access");
            if (el is not JsObject access) return PerformersSpec.DamagedSpec;
            var content = new JsObject();
            foreach (string k in access.Keys) if (!ElementModel.MetaKeys.Contains(k)) content.Set(k, access.Get(k));
            if (ValidatePerformers(content, TypeOf(item), new JsString(ApprovalModeOf(item))).Count > 0) return PerformersSpec.DamagedSpec;
            JsValue? performers = content.Get("performers");
            return Js.IsString(performers, "all")
                ? new PerformersSpec("all", new string[0], false)
                : new PerformersSpec("positions", ((JsArray)performers!).Items.Select(x => ((JsString)x).Value).ToList(), false);
        }

        /// <summary>teamKey: "&lt;position&gt;:&lt;user&gt;".</summary>
        public static string TeamKey(JsValue? positionId, JsValue? userId) => Js.ToJsString(positionId) + ":" + Js.ToJsString(userId);

        /// <summary>parseTeamKey: the parts of a team key, or null for a malformed one.</summary>
        public static (string PositionId, string UserId)? ParseTeamKey(JsValue? key)
        {
            if (key is not JsString s) return null;
            string[] parts = s.Value.Split(':');
            return parts.Length == 2 && IsPositionId(new JsString(parts[0])) && UserRe.IsMatch(parts[1]) ? (parts[0], parts[1]) : ((string, string)?)null;
        }

        /// <summary>teamIndex: the visible team of a version. Hidden entries are skipped; malformed keys or non-object elements are listed in DamagedKeys; a non-object `team` is a damaged map.</summary>
        public static TeamIndex TeamIndexOf(JsValue? doc)
        {
            if (!Js.Truthy(doc) || Js.Get(doc, "team") is null) return TeamIndex.Empty();
            if (Js.Get(doc, "team") is not JsObject team) return new TeamIndex(new List<KeyValuePair<string, List<string>>>(), new List<string>(), new List<string>(), true);
            var byPosition = new List<KeyValuePair<string, List<string>>>();
            var members = new List<string>();
            var damaged = new List<string>();
            foreach (string key in team.Keys)
            {
                var parsed = ParseTeamKey(new JsString(key));
                JsValue? el = team.Get(key);
                if (parsed is null || !Js.IsPlain(el)) { damaged.Add(key); continue; }
                if (Js.Truthy(Js.Get(el, "hidden"))) continue;
                (string position, string user) = parsed.Value;
                int at = byPosition.FindIndex(kv => kv.Key == position);
                if (at == -1) { byPosition.Add(new KeyValuePair<string, List<string>>(position, new List<string>())); at = byPosition.Count - 1; }
                byPosition[at].Value.Add(user);
                if (!members.Contains(user)) members.Add(user);
            }
            return new TeamIndex(byPosition, members, damaged, false);
        }

        /// <summary>
        /// activeIndex: the index as staffing sees it, only users who can act (a position held only by hidden or inactive users is unstaffed). For reporting only, never for judging who may write.
        /// isActive from UserRules.ActiveCheck; null (no user data) = the index as it is.
        /// </summary>
        public static TeamIndex ActiveIndex(TeamIndex idx, System.Func<string, bool>? isActive)
        {
            if (isActive is null) return idx;
            var byPosition = idx.ByPosition.Select(kv => new KeyValuePair<string, List<string>>(kv.Key, kv.Value.Where(isActive).ToList())).Where(kv => kv.Value.Count > 0).ToList();
            return new TeamIndex(byPosition, idx.Members.Where(isActive).ToList(), idx.DamagedKeys.ToList(), idx.DamagedMap);
        }

        /// <summary>stagePositions: the positions of the stage's visible fields, once each.</summary>
        public static List<string> StagePositions(JsValue? stage)
        {
            JsValue s = Js.Truthy(stage) ? stage! : new JsObject();
            return Unique(ItemsOf(s).SelectMany(i => PerformersSpecOf(i).Positions));
        }

        /// <summary>positionsOfDoc: every position named by a visible field of a visible stage, once each, in order of appearance.</summary>
        public static List<string> PositionsOfDoc(JsValue? doc) => Unique(StagesOf(doc).SelectMany(StagePositions));

        /// <summary>unstaffedPositions: the positions nobody visible is assigned to.</summary>
        public static List<string> UnstaffedPositions(JsValue? doc, TeamIndex? idx = null)
        {
            TeamIndex index = idx ?? TeamIndexOf(doc);
            return PositionsOfDoc(doc).Where(p => index.UsersAt(p).Count == 0).ToList();
        }

        /// <summary>performersOf: the user ids who may perform the field.</summary>
        public static List<string> PerformersOf(JsValue? item, TeamIndex idx)
        {
            PerformersSpec spec = PerformersSpecOf(item);
            if (spec.Mode == "all") return idx.Members.ToList();
            if (spec.Mode != "positions") return new List<string>();
            return Unique(spec.Positions.SelectMany(p => idx.UsersAt(p)));
        }

        /// <summary>waitingFor: the positions a field waits to have staffed ("*" for "all" with an empty team).</summary>
        public static List<string> WaitingFor(JsValue? item, TeamIndex idx)
        {
            PerformersSpec spec = PerformersSpecOf(item);
            if (spec.Mode == "all") return idx.Members.Count > 0 ? new List<string>() : new List<string> { "*" };
            if (spec.Mode != "positions") return new List<string>();
            List<string> empty = spec.Positions.Where(p => idx.UsersAt(p).Count == 0).ToList();
            if (IsSlotted(item)) return empty;
            return empty.Count == spec.Positions.Count ? spec.Positions.ToList() : new List<string>();
        }

        /// <summary>lockedCount: how many visible fields wait for that position to be staffed.</summary>
        public static int LockedCount(JsValue? doc, string positionId, TeamIndex? idx = null)
        {
            TeamIndex index = idx ?? TeamIndexOf(doc);
            return StagesOf(doc).Sum(s => ItemsOf(s).Count(i => WaitingFor(i, index).Contains(positionId)));
        }

        /// <summary>fieldCount: how many visible fields of visible stages list the position as a performer.</summary>
        public static int FieldCount(JsValue? doc, string positionId) => StagesOf(doc).Sum(s => ItemsOf(s).Count(i => PerformersSpecOf(i).Positions.Contains(positionId)));

        /// <summary>itemsWithoutPerformers: visible value fields of visible stages whose performers are missing or invalid, as {stageId, itemId, label}.</summary>
        public static List<JsObject> ItemsWithoutPerformers(JsValue? doc)
        {
            var out_ = new List<JsObject>();
            foreach (JsValue s in StagesOf(doc))
            {
                foreach (JsValue i in ItemsOf(s))
                {
                    if (PerformersSpecOf(i).Damaged) out_.Add(Js.Obj(("stageId", Js.Get(s, "id")), ("itemId", Js.Get(i, "id")), ("label", Js.Or(Js.Get(Js.Get(i, "def"), "label"), new JsString("")))));
                }
            }
            return out_;
        }

        /// <summary>specAllows: the user is on the team in a position the spec names (or on the team at all for 'all'); nobody for none/damaged.</summary>
        public static bool SpecAllows(JsValue? userId, PerformersSpec? spec, TeamIndex idx)
        {
            if (spec is null || spec.Damaged) return false;
            if (spec.Mode == "all") return JsProps.Includes(idx.Members, userId);
            return spec.Mode == "positions" && spec.Positions.Any(p => JsProps.Includes(idx.UsersAt(p), userId));
        }

        /// <summary>slotAllows: the key is a position of the spec and the user is assigned to it.</summary>
        public static bool SlotAllows(JsValue? userId, PerformersSpec? spec, string key, TeamIndex idx) =>
            spec is not null && !spec.Damaged && spec.Mode == "positions" && spec.Positions.Contains(key) && JsProps.Includes(idx.UsersAt(key), userId);

        /// <summary>canPerform: may fill the field (no bypass for managers, owners or scope.all).</summary>
        public static bool CanPerform(JsValue? userId, JsValue? item, TeamIndex idx) => SpecAllows(userId, PerformersSpecOf(item), idx);

        /// <summary>slotKeys: the vote/approval slots of a field counted per position (its positions); none otherwise.</summary>
        public static List<string> SlotKeys(JsValue? item)
        {
            if (!IsSlotted(item)) return new List<string>();
            PerformersSpec spec = PerformersSpecOf(item);
            return spec.Mode == "positions" ? spec.Positions.ToList() : new List<string>();
        }

        /// <summary>canActForSlot: may act for that slot of a go/no-go or "all" approval field.</summary>
        public static bool CanActForSlot(JsValue? userId, JsValue? item, string key, TeamIndex idx) => SlotKeys(item).Contains(key) && SlotAllows(userId, PerformersSpecOf(item), key, idx);

        private static JsValue EntryData(JsValue? item, string key)
        {
            JsValue? value = Js.Truthy(item) ? Js.Get(item, "value") : null;
            JsValue? entries = Js.Truthy(value) ? Js.Get(value, "entries") : null;
            JsValue? e = Js.IsPlain(entries) ? Js.Get(entries, key) : null;
            return Js.IsPlain(e) && Js.IsPlain(Js.Get(e, "data")) ? Js.Get(e, "data")! : new JsObject();
        }

        private static JsValue? DataDecision(JsValue? item)
        {
            JsValue? value = Js.Truthy(item) ? Js.Get(item, "value") : null;
            return Js.Truthy(value) && Js.IsPlain(Js.Get(value, "data")) ? Js.Get(Js.Get(value, "data"), "decision") : null;
        }

        /// <summary>isApproved: kind 'any' = the stored decision is approved; kind 'all' = every position of the field has an approved entry.</summary>
        public static bool IsApproved(JsValue? item)
        {
            if (ApprovalModeOf(item) == "any") return Js.IsString(DataDecision(item), "approved");
            List<string> keys = SlotKeys(item);
            return keys.Count > 0 && keys.All(k => Js.IsString(Js.Get(EntryData(item, k), "decision"), "approved"));
        }

        /// <summary>isRejected: kind 'any' = the stored decision is rejected; kind 'all' = any position rejected.</summary>
        public static bool IsRejected(JsValue? item)
        {
            if (ApprovalModeOf(item) == "any") return Js.IsString(DataDecision(item), "rejected");
            return SlotKeys(item).Any(k => Js.IsString(Js.Get(EntryData(item, k), "decision"), "rejected"));
        }
    }
}
