// "My tasks" (port of myTasks / teamReason / managesVersion in js/model/dashboard.js and groupTasks in js/ui/myTasks.js, SPEC 5.7): open fields of active versions I am assigned to on the version team (a per-position slot while it is still open), my open list_tasks rows (fields and side lists I may see), and for a manager or system owner one "staff" entry per unstaffed position; scope 'current' keeps the current stage plus everything late.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Dashboard
{
    /// <summary>Same behaviour as dashboard.myTasks (entries are the JS-shaped objects, in document order).</summary>
    public static class MyTasks
    {
        private static bool SlotDecided(JsValue item, string key)
        {
            JsValue? value = Js.Get(item, "value");
            JsValue? entries = Js.Truthy(value) ? Js.Get(value, "entries") : null;
            JsValue? e = entries is JsObject map ? map.Get(key) : null;
            JsValue d = e is JsObject && Js.Get(e, "data") is JsObject data ? data : new JsObject();
            return Js.Get(d, "vote") is JsString v && (v.Value == "go" || v.Value == "no_go") || Js.Get(d, "decision") is JsString dec && (dec.Value == "approved" || dec.Value == "rejected");
        }

        /// <summary>teamReason: 'slot' (an open slot of mine on a go/no-go or "all" approval), 'performer', or null.</summary>
        public static string? TeamReason(JsValue item, TeamIndex idx, string userId)
        {
            List<string> keys = TeamRules.SlotKeys(item);
            var me = new JsString(userId);
            if (keys.Count > 0) return keys.Any(k => TeamRules.CanActForSlot(me, item, k, idx) && !SlotDecided(item, k)) ? "slot" : null;
            return TeamRules.CanPerform(me, item, idx) ? "performer" : null;
        }

        /// <summary>managesVersion: a manager of the version or an owner of its system.</summary>
        public static bool ManagesVersion(JsValue doc, string userId, JsValue? settings)
        {
            var me = new JsString(userId);
            return JsProps.Includes(VersionAccess.ManagersOf(doc), me) || JsProps.Includes(VersionAccess.OwnersOf(settings, Js.Get(Js.Get(Js.Get(doc, "meta"), "productId"), "value")), me);
        }

        private static JsValue Due(string? d) => d is null ? (JsValue)JsNull.Instance : new JsString(d);

        /// <summary>myTasks(docs, user, now, {settings, scope, product, isActiveUser}).</summary>
        public static List<JsObject> Of(IEnumerable<JsValue> docs, string? userId, string now, JsValue? settings = null, string scope = "all", string? product = null, System.Func<string, bool>? isActiveUser = null)
        {
            var output = new List<JsObject>();
            if (userId is null || Js.Trim(userId).Length == 0) return output;
            bool currentOnly = scope == "current";
            string today = ComputeDates.TodayStr(now);
            foreach (JsValue doc in docs)
            {
                if (!DashboardRows.IsVersionDoc(doc)) continue;
                JsValue? meta = Js.Get(doc, "meta");
                if (!VersionState.IsActiveStatus(Js.Get(Js.Get(meta, "status"), "value"))) continue;
                if (!string.IsNullOrEmpty(product) && !Js.IsString(Js.Get(Js.Get(meta, "productId"), "value"), product!)) continue;
                JsObject? cur = currentOnly ? VersionState.StageForNow(doc) : null;
                bool InScope(JsValue stage, bool overdue) => !currentOnly || overdue || (cur is not null && Js.StrictEquals(cur.Get("id"), Js.Get(stage, "id")));
                TeamIndex idx = TeamRules.TeamIndexOf(doc);
                JsValue? versionId = Js.Get(doc, "id");
                JsValue? versionName = Js.Get(Js.Get(meta, "name"), "value");
                foreach (JsValue stage in VersionState.VisibleStages(doc))
                {
                    foreach (JsValue item in VersionState.VisibleValueItems(stage))
                    {
                        bool stageLate = VersionState.IsVersionStageOverdue(doc, stage, now);
                        JsValue? def = Js.Get(item, "def");
                        if (Js.IsString(Js.Get(def, "type"), "list_tasks") && !FieldState.HasValidNA(item))
                        {
                            foreach (OpenTask t in ListText.OpenTasksFor(item, userId))
                            {
                                bool late = t.DueDate is not null && string.CompareOrdinal(t.DueDate, today) < 0;
                                if (!InScope(stage, late)) continue;
                                output.Add(Js.Obj(("kind", "row"), ("versionId", versionId), ("versionName", versionName), ("stageId", Js.Get(stage, "id")), ("stageName", Js.Get(Js.Get(stage, "def"), "title")),
                                    ("itemId", Js.Get(item, "id")), ("label", Js.Get(def, "label")), ("rowId", t.RowId), ("rowTitle", t.Title), ("dueDate", Due(t.DueDate)), ("overdue", late),
                                    ("blocked", false), ("assignee", userId), ("reason", "assignee")));
                            }
                        }
                        if (FieldState.IsComplete(item)) continue;
                        string? reason = TeamReason(item, idx, userId);
                        if (reason is null || !InScope(stage, stageLate)) continue;
                        output.Add(Js.Obj(("kind", "field"), ("versionId", versionId), ("versionName", versionName), ("stageId", Js.Get(stage, "id")), ("stageName", Js.Get(Js.Get(stage, "def"), "title")),
                            ("itemId", Js.Get(item, "id")), ("label", Js.Get(def, "label")), ("dueDate", Due(VersionState.StageTarget(stage))), ("overdue", stageLate), ("blocked", FieldState.IsBlocked(item)), ("reason", reason)));
                    }
                }
                foreach (var (listId, listName, t) in SideLists.OpenTasksFor(doc, userId))
                {
                    output.Add(Js.Obj(("kind", "row"), ("sideList", true), ("versionId", versionId), ("versionName", versionName), ("stageId", JsNull.Instance), ("stageName", "רשימות צד"),
                        ("itemId", listId), ("label", listName), ("rowId", t.RowId), ("rowTitle", t.Title), ("dueDate", Due(t.DueDate)),
                        ("overdue", t.DueDate is not null && string.CompareOrdinal(t.DueDate, today) < 0), ("blocked", false), ("assignee", userId), ("reason", "assignee")));
                }
                if (ManagesVersion(doc, userId, settings))
                {
                    TeamIndex staffing = TeamRules.ActiveIndex(idx, isActiveUser);
                    foreach (string p in TeamRules.UnstaffedPositions(doc, staffing))
                    {
                        output.Add(Js.Obj(("kind", "staff"), ("versionId", versionId), ("versionName", versionName), ("positionId", p), ("lockedCount", TeamRules.LockedCount(doc, p, staffing)), ("reason", "staff")));
                    }
                }
            }
            return output;
        }

        /// <summary>
        /// groupTasks (js/ui/myTasks.js): the tasks grouped by version in file order: {id, file, name, versionNumber, plannedRelease, health, tasks}; health = healthOfDoc under the
        /// template's risk rule (riskRule by template id, null = the default).
        /// </summary>
        public static List<JsObject> Group(IReadOnlyList<(string File, JsObject Doc)> docs, List<JsObject> tasks, string now, System.Func<string, JsValue?>? riskRule)
        {
            var groups = new List<JsObject>();
            foreach (JsObject t in tasks)
            {
                JsObject? g = groups.FirstOrDefault(x => Js.StrictEquals(x.Get("id"), t.Get("versionId")));
                if (g is null)
                {
                    var (file, doc) = docs.Last(d => Js.StrictEquals(d.Doc.Get("id"), t.Get("versionId")));
                    JsValue? meta = doc.Get("meta");
                    JsValue? origin = doc.Get("origin");
                    string? templateId = Js.Truthy(origin) ? Js.AsString(Js.Get(origin, "templateId")) : null;
                    JsValue? rule = riskRule is not null && templateId is not null ? riskRule(templateId) : null;
                    g = Js.Obj(("id", t.Get("versionId")), ("file", file), ("name", t.Get("versionName")), ("versionNumber", Js.Get(Js.Get(meta, "versionNumber"), "value")),
                        ("plannedRelease", Js.Or(Js.Get(Js.Get(meta, "plannedRelease"), "value"), new JsString(""))), ("health", VersionState.HealthOfDoc(doc, now, rule)), ("tasks", new JsArray()));
                    groups.Add(g);
                }
                ((JsArray)g.Get("tasks")!).Add(t);
            }
            return groups;
        }
    }
}
