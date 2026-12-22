// A version as the version screen shows it, for the agent (display only): details with the rev of every element, the computed state (lifecycle, health under the template's risk rule, progress, current stage, alerts), visible stages and fields in order with their values and per-field state (complete, blocked, filled, locked by a dependency, waiting for staffing, may I perform it), team, managers, linked screens, side lists (never other users' personal ones) and components with their data. Users appear as {id, name} only; history arrays are left out.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>A component definition as available to the view: name, and the definition itself when it comes from an archive snapshot.</summary>
    public sealed record ComponentDef(string Source, JsValue? Name, JsValue? Definition);

    /// <summary>The version view.</summary>
    public static class VersionView
    {
        private static JsValue Rev(JsValue? el) => (Js.Truthy(el) ? Js.Get(el, "rev") : null) ?? JsNull.Instance;

        /// <summary>An element (or any JSON value) without `history`, recursively for nested element maps (entries).</summary>
        public static JsValue? Slim(JsValue? v)
        {
            switch (v)
            {
                case JsObject o:
                    var copy = new JsObject();
                    foreach (string k in o.Keys) if (k != "history") copy.Set(k, Slim(o.Get(k)));
                    return copy;
                case JsArray a: return new JsArray(a.Items.Select(x => Slim(x)!));
                default: return v;
            }
        }

        private static JsValue Opt(string? s) => s is null ? JsNull.Instance : (JsValue)new JsString(s);

        /// <summary>The whole view. location = {file} or {path}; archived: components read from the snapshot first.</summary>
        public static JsObject Build(JsObject doc, VersionWorld world, string now, JsObject location, IReadOnlyDictionary<string, ComponentDef> library, bool archived)
        {
            JsValue? meta = doc.Get("meta");
            JsValue? origin = doc.Get("origin");
            string? templateId = Js.Truthy(origin) ? Js.AsString(Js.Get(origin, "templateId")) : null;
            JsObject rule = world.RuleFor(templateId);
            JsObject state = VersionState.Of(doc, now);
            JsValue? status = Js.Get(Js.Get(meta, "status"), "value");
            var o = new JsObject();
            foreach (string k in location.Keys) o.Set(k, location.Get(k));
            o.Set("archived", archived);
            o.Set("id", doc.Get("id"));
            o.Set("fileRev", doc.Get("rev"));
            o.Set("templateId", Opt(templateId));
            o.Set("details", Details(meta, world));
            o.Set("rules", doc.Get("rules") is JsObject rules ? Js.Obj(("rev", Rev(rules)), ("value", ElementModel.ContentOf(rules))) : JsNull.Instance);
            o.Set("computed", Js.Obj(
                ("lifecycle", VersionState.LifecycleOf(status)),
                ("health", VersionState.Health(VersionState.HealthInput(doc, state), now, rule)),
                ("riskRule", rule),
                ("progress", state.Get("progress")),
                ("currentStage", (JsValue?)VersionState.StageForNow(doc) ?? JsNull.Instance),
                ("pastDue", state.Get("pastDue")),
                ("alerts", DashboardRows.Alerts(doc, now)),
                ("componentsLocked", VersionComponents.IsLocked(doc))));
            TeamIndex team = TeamRules.TeamIndexOf(doc);
            o.Set("stages", new JsArray(VersionState.VisibleStages(doc).Select(s => (JsValue)Stage(doc, s, team, world, now))));
            o.Set("team", Team(doc, team, world));
            o.Set("managers", new JsArray(VersionAccess.ManagersOf(doc).Select(id => (JsValue)world.UserRef(id))));
            o.Set("systemOwners", new JsArray(VersionAccess.OwnersOf(world.Settings, Js.Get(Js.Get(meta, "productId"), "value")).Select(id => (JsValue)world.UserRef(id))));
            o.Set("linkedScreens", LinkedScreens(doc));
            o.Set("sideLists", new JsArray(SideLists.List(doc, false, world.UserId).Select(sl => (JsValue)SideList(sl))));
            o.Set("components", Components(doc, library));
            return o;
        }

        private static JsObject Details(JsValue? meta, VersionWorld world)
        {
            var d = new JsObject();
            if (meta is not JsObject m) return d;
            foreach (string k in m.Keys)
            {
                JsValue? el = m.Get(k);
                JsValue? value = Js.Truthy(el) ? Js.Get(el, "value") : null;
                var entry = Js.Obj(("value", value ?? JsNull.Instance), ("rev", Rev(el)));
                if (k == "productId") entry.Set("name", world.ProductName(value));
                if (k == "tags" && value is JsArray tags) entry.Set("names", new JsArray(tags.Items.Select(t => world.TagName(t)).Where(Js.Truthy)));
                if (k == "status") entry.Set("lifecycle", VersionState.LifecycleOf(value));
                d.Set(k, entry);
            }
            return d;
        }

        internal static JsValue Performers(JsValue item)
        {
            PerformersSpec spec = TeamRules.PerformersSpecOf(item);
            if (spec.Damaged) return new JsString("damaged");
            if (spec.Mode == "all") return new JsString("all");
            if (spec.Mode == "none") return JsNull.Instance;
            return Js.StringArray(spec.Positions);
        }

        private static JsObject Stage(JsObject doc, JsValue s, TeamIndex team, VersionWorld world, string now)
        {
            JsValue? def = Js.Get(s, "def");
            JsObject deps = Dependencies.StageDependencies(doc, Js.Get(s, "id"));
            var fields = Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items.Where(i => !Js.Truthy(Js.Get(Js.Get(i, "def"), "hidden"))).Select(i => (JsValue)Field(doc, i, team, world));
            return Js.Obj(
                ("id", Js.Get(s, "id")), ("rev", Rev(def)), ("title", Js.Get(def, "title")), ("description", Js.Get(def, "description") ?? new JsString("")),
                ("order", Js.Get(def, "order") ?? JsNull.Instance), ("targetDate", Opt(VersionState.StageTarget(s))),
                ("state", VersionState.StageState(s)), ("progress", VersionState.StageProgress(s)), ("overdue", VersionState.IsVersionStageOverdue(doc, s, now)),
                ("dependsOn", Slim(Js.Get(def, "dependsOn")) ?? new JsArray()), ("locked", deps.Get("locked")), ("unmetDependencies", Js.Obj(("blocks", deps.Get("blocks")), ("warnings", deps.Get("warnings")))),
                ("fields", new JsArray(fields)));
        }

        private static JsObject Field(JsObject doc, JsValue item, TeamIndex team, VersionWorld world)
        {
            JsValue? def = Js.Get(item, "def");
            bool displayOnly = ItemCompletion.IsDisplayOnly(Js.Get(def, "type"));
            var f = Js.Obj(
                ("id", Js.Get(item, "id")), ("type", Js.Get(def, "type")), ("label", Js.Get(def, "label") ?? new JsString("")), ("help", Js.Get(def, "help") ?? new JsString("")),
                ("requirement", Js.Get(def, "requirement") ?? JsNull.Instance), ("allowNA", Js.Truthy(Js.Get(def, "allowNA"))), ("config", Slim(Js.Get(def, "config")) ?? new JsObject()),
                ("dependsOn", Slim(Js.Get(def, "dependsOn")) ?? new JsArray()), ("defRev", Rev(def)));
            if (displayOnly)
            {
                f.Set("displayOnly", true);
                return f;
            }
            JsValue? value = Js.Get(item, "value");
            f.Set("performers", Performers(item));
            if (Js.IsString(Js.Get(def, "type"), "approval")) f.Set("approvalMode", TeamRules.ApprovalModeOf(item));
            f.Set("accessRev", Rev(Js.Get(item, "access")));
            f.Set("valueRev", Rev(value));
            f.Set("value", value is JsObject ? Slim(ElementModelContentWithEntries(value)) : JsNull.Instance);
            JsObject edit = Dependencies.ItemEditState(doc, Js.AsString(Js.Get(item, "id")) ?? "");
            var me = new JsString(world.UserId);
            List<string> slots = TeamRules.SlotKeys(item);
            f.Set("state", Js.Obj(
                ("complete", FieldState.IsComplete(item)), ("blocked", FieldState.IsBlocked(item)), ("filled", FieldState.IsFilled(item)), ("counted", FieldState.IsCounted(item)),
                ("notRelevant", FieldState.HasValidNA(item)), ("locked", edit.Get("locked")), ("unmetDependencies", Js.Obj(("blocks", edit.Get("blocks")), ("warnings", edit.Get("warnings")))),
                ("waitingForStaffing", Js.StringArray(TeamRules.WaitingFor(item, TeamRules.ActiveIndex(team, world.IsActiveUser)))), ("performerIds", Js.StringArray(TeamRules.PerformersOf(item, team))),
                ("iAmPerformer", TeamRules.CanPerform(me, item, team)),
                ("mySlots", Js.StringArray(slots.Where(k => TeamRules.CanActForSlot(me, item, k, team))))));
            return f;
        }

        /// <summary>The value element's content plus its entries (rows / slots), each entry with its rev.</summary>
        private static JsObject ElementModelContentWithEntries(JsValue value)
        {
            JsObject c = ElementModel.ContentOf(value);
            if (Js.Get(value, "entries") is JsObject entries) c.Set("entries", entries);
            return c;
        }

        private static JsObject Team(JsObject doc, TeamIndex team, VersionWorld world)
        {
            TeamIndex staffing = TeamRules.ActiveIndex(team, world.IsActiveUser);
            List<string> positions = TeamRules.PositionsOfDoc(doc);
            foreach (var kv in team.ByPosition) if (!positions.Contains(kv.Key)) positions.Add(kv.Key);
            var byPosition = new JsArray(positions.Select(p => (JsValue)Js.Obj(
                ("positionId", p), ("positionName", world.PositionName(p)), ("users", new JsArray(team.UsersAt(p).Select(u => (JsValue)world.UserRef(u)))),
                ("usedByFields", TeamRules.FieldCount(doc, p)), ("lockedFields", TeamRules.LockedCount(doc, p, staffing)))));
            var entries = new JsArray();
            if (doc.Get("team") is JsObject map)
            {
                foreach (string key in map.Keys)
                {
                    var parsed = TeamRules.ParseTeamKey(new JsString(key));
                    JsValue? el = map.Get(key);
                    entries.Add(Js.Obj(("key", key), ("positionId", parsed is null ? (JsValue)JsNull.Instance : new JsString(parsed.Value.PositionId)),
                        ("userId", parsed is null ? (JsValue)JsNull.Instance : new JsString(parsed.Value.UserId)), ("damaged", parsed is null || !Js.IsPlain(el)), ("hidden", Js.Truthy(Js.Get(el, "hidden"))), ("rev", Js.IsPlain(el) ? Rev(el) : JsNull.Instance)));
                }
            }
            return Js.Obj(("positions", byPosition), ("unstaffedPositions", Js.StringArray(team.DamagedMap ? new List<string>() : TeamRules.UnstaffedPositions(doc, staffing))),
                ("entries", entries), ("damagedKeys", Js.StringArray(team.DamagedKeys)), ("damaged", team.DamagedMap));
        }

        private static JsArray LinkedScreens(JsObject doc)
        {
            var list = new List<(double Order, string At, string Id, JsObject Row)>();
            if (doc.Get("linkedScreens") is JsObject map)
            {
                foreach (string id in map.Keys)
                {
                    if (!IdFactory.IsId(id, "scr") || map.Get(id) is not JsObject el || Js.Truthy(el.Get("hidden"))) continue;
                    list.Add((el.Get("order") is JsNumber n ? n.Value : 0, Js.ToJsString(Js.Or(el.Get("at"), new JsString(""))), id,
                        Js.Obj(("id", id), ("name", Js.ToJsString(Js.Or(el.Get("name"), new JsString("")))), ("url", Js.ToJsString(Js.Or(el.Get("url"), new JsString("")))), ("rev", Rev(el)))));
                }
            }
            return new JsArray(list.OrderBy(x => x.Order).ThenBy(x => x.At, System.StringComparer.Ordinal).ThenBy(x => x.Id, System.StringComparer.Ordinal).Select(x => (JsValue)x.Row));
        }

        private static JsObject SideList(SideList sl)
        {
            JsObject asItem = sl.AsItem();
            var rows = ListRows.CountedRows(asItem).Select(r => (JsValue)Js.Obj(("id", r.Id), ("rev", Rev(r.Element)), ("data", Slim(r.Data)),
                ("closed", ListRows.IsClosedRow(new JsString(sl.Type), r.Data))));
            return Js.Obj(("id", sl.Id), ("name", sl.Name), ("type", sl.Type), ("personal", sl.Personal), ("rev", Rev(sl.Element)), ("config", Slim(sl.Config)), ("rows", new JsArray(rows)));
        }

        private static JsArray Components(JsObject doc, IReadOnlyDictionary<string, ComponentDef> library)
        {
            var output = new JsArray();
            JsObject visible = VersionComponents.VisibleContent(doc);
            JsValue? data = doc.Get("componentData");
            foreach (string id in visible.Keys)
            {
                library.TryGetValue(id, out ComponentDef? def);
                JsValue? el = Js.Get(doc.Get("components"), id);
                JsValue? own = data is JsObject d && d.Get(id) is JsObject x ? x : null;
                var c = Js.Obj(("id", id), ("order", Js.Get(visible.Get(id), "order")), ("rev", Rev(el)), ("state", def is null ? "unavailable" : "ok"),
                    ("source", def?.Source ?? "none"), ("name", def?.Name), ("data", Slim(own) ?? new JsObject()));
                if (def?.Definition is not null) c.Set("definition", def.Definition);
                output.Add(c);
            }
            return output;
        }
    }
}
