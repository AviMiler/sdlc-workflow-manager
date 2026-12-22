// Dashboard rows (port of isVersionDoc / splitEntries / assigneeIdsOf / listTextOf / alerts / buildDashboard / filterRows in js/model/dashboard.js, summarize in versions.js and the views of dashboardViews.js): one JS-shaped row per readable version file with its computed state, warnings for files that cannot be summarized, and the "mine" / status / system / text filter.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Dashboard
{
    /// <summary>A loaded file as storage.loadDir returns it.</summary>
    public sealed record VersionEntry(string File, JsValue? State, JsValue? Doc, string? Error);

    /// <summary>A file that cannot be summarized: kind = corrupt / newer / unreadable / invalid / the stored state.</summary>
    public sealed record EntryWarning(string File, string Kind, string Error)
    {
        /// <summary>{file, kind, error}.</summary>
        public JsObject ToJs() => Js.Obj(("file", File), ("kind", Kind), ("error", Error));
    }

    /// <summary>
    /// What a row needs from outside the version: productName (settings), userName (users), tagName ('' for a deleted tag), riskRule (the template's rule by template id,
    /// null = the default), isMine (the signed-in user's versions; null = all mine), isActiveUser (UserRules.ActiveCheck; null = everyone on the team counts as staffing).
    /// </summary>
    public sealed record RowContext(Func<JsValue?, JsValue?> ProductName, Func<JsValue?, string> UserName, Func<JsValue?, JsValue?>? TagName, Func<string, JsValue?>? RiskRule, Func<JsValue, bool>? IsMine, Func<string, bool>? IsActiveUser = null);

    /// <summary>The dashboard: rows, the documents behind them (same order) and warnings.</summary>
    public sealed record DashboardResult(List<JsObject> Rows, List<JsObject> Docs, List<EntryWarning> Warnings);

    /// <summary>Same behaviour as dashboard.js / versions.summarize.</summary>
    public static class DashboardRows
    {
        private static readonly string[] RequiredMeta = { "name", "versionNumber", "productId", "plannedRelease", "status" };
        private static readonly string[] SearchKeys = { "name", "versionNumber", "productName", "notes", "listText" };
        private static readonly Regex Ymd = new Regex(@"^[0-9]{4}-[0-9]{2}-[0-9]{2}\z", RegexOptions.CultureInvariant);
        private const int TextLimit = 200;
        private const int WeekDays = 7;

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        /// <summary>isVersionDoc: every part summarize / compute read is there (meta fields with a value, stages with def and items, items with def).</summary>
        public static bool IsVersionDoc(JsValue? doc)
        {
            if (doc is not JsObject o || o.Get("meta") is not JsObject meta || o.Get("stages") is not JsArray stages) return false;
            if (!RequiredMeta.All(k => meta.Get(k) is JsObject el && el.Has("value"))) return false;
            return stages.Items.All(s => s is JsObject so && so.Get("def") is JsObject && so.Get("items") is JsArray items && items.Items.All(i => i is JsObject io && io.Get("def") is JsObject));
        }

        /// <summary>splitEntries: usable version documents, and warnings for corrupt / newer / unreadable / malformed files (null entries ignored).</summary>
        public static (List<(string File, JsObject Doc)> Docs, List<EntryWarning> Warnings) SplitEntries(IEnumerable<VersionEntry?> entries)
        {
            var docs = new List<(string, JsObject)>();
            var warnings = new List<EntryWarning>();
            foreach (VersionEntry? e in entries)
            {
                if (e is null) continue;
                if (Js.IsString(e.State, "ok"))
                {
                    if (IsVersionDoc(e.Doc)) docs.Add((e.File, (JsObject)e.Doc!));
                    else warnings.Add(new EntryWarning(e.File, "invalid", "Unexpected file structure"));
                }
                else warnings.Add(new EntryWarning(e.File, e.State is JsString s ? s.Value : "invalid", e.Error ?? ""));
            }
            return (docs, warnings);
        }

        /// <summary>assigneeIdsOf: the team members performing a visible field of a visible stage, then the assignees of counted list_tasks rows (distinct, in JS key order).</summary>
        public static List<string> AssigneeIdsOf(JsValue doc)
        {
            var seen = new JsObject();
            TeamIndex idx = TeamRules.TeamIndexOf(doc);
            foreach (JsValue s in VersionState.VisibleStages(doc))
            {
                foreach (JsValue i in VersionState.VisibleValueItems(s))
                {
                    foreach (string u in TeamRules.PerformersOf(i, idx)) seen.Set(u, true);
                    if (Js.IsString(Js.Get(Js.Get(i, "def"), "type"), "list_tasks"))
                    {
                        foreach (ListRow r in ListRows.CountedRows(i)) if (NonBlank(Js.Get(r.Data, "assignee"))) seen.Set(((JsString)Js.Get(r.Data, "assignee")!).Value, true);
                    }
                }
            }
            return seen.Keys.ToList();
        }

        /// <summary>listTextOf: the counted rows of every visible list field (visible stages), one line each; a damaged list contributes nothing. Side lists are not included.</summary>
        public static string ListTextOf(JsValue doc, Func<JsValue?, string>? userName)
        {
            var parts = new List<string>();
            foreach (JsValue s in VersionState.VisibleStages(doc))
            {
                foreach (JsValue i in VersionState.VisibleValueItems(s))
                {
                    if (!ListRows.IsList(Js.Get(Js.Get(i, "def"), "type"))) continue;
                    string text;
                    try { text = ListText.CsvValue(i, userName ?? (id => Js.ToJsString(id))); }
                    catch (Exception e) when (e is JsTypeError || e is UncertainRuleException) { text = ""; }
                    if (text.Length > 0) parts.Add(text);
                }
            }
            return string.Join("\n", parts);
        }

        /// <summary>versions.summarize: one dashboard row (see the JS typedef; health under the template's risk rule).</summary>
        public static JsObject Summarize(JsValue doc, RowContext ctx, string now)
        {
            JsObject st = VersionState.Of(doc, now);
            JsValue? origin = Js.Get(doc, "origin");
            string templateId = Js.Truthy(origin) && Js.Get(origin, "templateId") is JsString tid ? tid.Value : "";
            JsObject riskRule = RiskRules.OrDefault(ctx.RiskRule is not null && templateId.Length > 0 ? ctx.RiskRule(templateId) : null);
            TeamIndex team = TeamRules.TeamIndexOf(doc);
            JsValue? meta = Js.Get(doc, "meta");
            JsValue? M(string k) => Js.Get(Js.Get(meta, k), "value");
            JsValue? tagsEl = Js.Get(meta, "tags");
            List<JsValue> tagIds = Js.Truthy(tagsEl) && Js.Get(tagsEl, "value") is JsArray ta ? ta.Items.Where(x => x is JsString).ToList() : new List<JsValue>();
            List<string> unstaffed = TeamRules.UnstaffedPositions(doc, TeamRules.ActiveIndex(team, ctx.IsActiveUser));
            var alerts = new JsArray();
            var blocked = (JsArray)st.Get("blockedItems")!;
            var overdue = (JsArray)st.Get("overdueStages")!;
            bool pastDue = Js.Truthy(st.Get("pastDue"));
            if (blocked.Count > 0) alerts.Add("שדה חסום");
            if (overdue.Count > 0) alerts.Add("שלב באיחור");
            if (pastDue) alerts.Add("תאריך יעד עבר");
            string health = VersionState.Health(Js.Obj(("status", M("status")), ("plannedRelease", M("plannedRelease")), ("pastDue", pastDue), ("blockedCount", blocked.Count),
                ("overdueCount", overdue.Count), ("stageDone", VersionState.StageDoneMap(doc))), now, riskRule);
            return Js.Obj(
                ("id", Js.Get(doc, "id")), ("productName", ctx.ProductName(M("productId"))), ("name", M("name")), ("versionNumber", M("versionNumber")),
                ("tagIds", new JsArray(tagIds)), ("tags", new JsArray(tagIds.Select(id => ctx.TagName is not null ? ctx.TagName(id) : id).Where(x => Js.Truthy(x)).Select(x => x!))),
                ("status", M("status")), ("plannedRelease", M("plannedRelease")),
                ("progressPercent", Js.Get(st.Get("progress"), "percent")), ("stageStates", st.Get("stages")), ("alerts", alerts), ("blockedItems", blocked), ("overdueStages", overdue), ("pastDue", pastDue),
                ("unstaffed", unstaffed.Count), ("unstaffedPositions", Js.StringArray(unstaffed)),
                ("health", health), ("riskRule", riskRule),
                ("currentStage", (JsValue?)VersionState.StageForNow(doc) ?? JsNull.Instance), ("teamUserIds", Js.StringArray(team.Members)),
                ("teamDamaged", team.DamagedMap || team.DamagedKeys.Count > 0), ("teamMapDamaged", team.DamagedMap));
        }

        /// <summary>alerts (document form): blocked / rejected (an approval) fields, late stages, planned date passed, damaged team, unstaffed positions (not when the whole team map is damaged).</summary>
        public static JsArray Alerts(JsValue doc, string now, Func<string, bool>? isActiveUser = null)
        {
            JsObject st = VersionState.Of(doc, now);
            JsValue? planned = Js.Get(Js.Get(Js.Get(doc, "meta"), "plannedRelease"), "value");
            TeamIndex idx = TeamRules.TeamIndexOf(doc);
            int unstaffed = TeamRules.UnstaffedPositions(doc, TeamRules.ActiveIndex(idx, isActiveUser)).Count;
            bool mapDamaged = idx.DamagedMap;
            bool teamDamaged = idx.DamagedMap || idx.DamagedKeys.Count > 0;
            var typeOf = new JsObject();
            foreach (JsValue s in VersionState.VisibleStages(doc)) foreach (JsValue i in VersionState.VisibleValueItems(s)) typeOf.Set(JsProps.Key(Js.Get(i, "id")), Js.Get(Js.Get(i, "def"), "type"));
            var output = new JsArray();
            foreach (JsValue r in ((JsArray)st.Get("blockedItems")!).Items)
            {
                bool approval = Js.IsString(typeOf.Get(JsProps.Key(Js.Get(r, "itemId"))), "approval");
                output.Add(Js.Obj(("kind", approval ? "rejected" : "blocked"), ("stageId", Js.Get(r, "stageId")), ("itemId", Js.Get(r, "itemId")), ("label", Js.Get(r, "label"))));
            }
            foreach (JsValue r in ((JsArray)st.Get("overdueStages")!).Items) output.Add(Js.Obj(("kind", "overdue"), ("stageId", Js.Get(r, "stageId")), ("itemId", Js.Get(r, "itemId")), ("label", Js.Get(r, "label"))));
            if (Js.Truthy(st.Get("pastDue"))) output.Add(Js.Obj(("kind", "pastDue"), ("plannedRelease", planned)));
            if (teamDamaged) output.Add(Js.Obj(("kind", "teamDamaged")));
            if (unstaffed > 0 && !mapDamaged) output.Add(Js.Obj(("kind", "unstaffed"), ("count", unstaffed)));
            return output;
        }

        /// <summary>buildDashboard: summarize plus file, productId, notes, assigneeIds, alertList, isMine and listText per usable file; a file whose summary throws becomes an 'invalid' warning.</summary>
        public static DashboardResult Build(IEnumerable<VersionEntry?> entries, RowContext ctx, string now)
        {
            var (docs, warnings) = SplitEntries(entries);
            var rows = new List<JsObject>();
            var used = new List<JsObject>();
            foreach (var (file, doc) in docs)
            {
                try
                {
                    JsObject row = Summarize(doc, ctx, now);
                    JsValue? meta = doc.Get("meta");
                    JsValue? notes = Js.Get(meta, "notes");
                    row.Set("file", file);
                    row.Set("productId", Js.Get(Js.Get(meta, "productId"), "value"));
                    row.Set("notes", Js.Truthy(notes) && Js.Truthy(Js.Get(notes, "value")) ? Js.ToJsString(Js.Get(notes, "value")) : "");
                    row.Set("assigneeIds", Js.StringArray(AssigneeIdsOf(doc)));
                    row.Set("alertList", Alerts(doc, now, ctx.IsActiveUser));
                    row.Set("isMine", ctx.IsMine is null || ctx.IsMine(doc));
                    row.Set("listText", ListTextOf(doc, ctx.UserName));
                    rows.Add(row);
                    used.Add(doc);
                }
                catch (Exception e) when (e is JsTypeError || e is UncertainRuleException || e is InvalidCastException || e is ArgumentException)
                {
                    warnings.Add(new EntryWarning(file, "invalid", e.Message));
                }
            }
            return new DashboardResult(rows, used, warnings);
        }

        /// <summary>The free-text filter value as normalizeFilters keeps it: trimmed and cut at 200 characters.</summary>
        public static string NormalizeText(string? text) => text is null ? "" : Cut(Js.Trim(text));

        private static string Cut(string s) => s.Length > TextLimit ? s.Substring(0, TextLimit) : s;

        private static string Haystack(JsObject row) =>
            string.Join("\n", SearchKeys.Select(k => row.Get(k) is JsValue v && v is not JsNull ? Js.ToJsString(v) : "")).ToLowerInvariant();

        /// <summary>
        /// filterRows over the keys the agent uses: product (the row's productId), mine (view "mine": rows with isMine !== false, ignored while a text search is set),
        /// status (a lifecycle: active / on_hold / released / cancelled), text (every whitespace-separated word occurs, case-insensitively, in name, number, system, notes or list rows).
        /// </summary>
        public static List<JsObject> FilterRows(IEnumerable<JsObject> rows, string? product, bool mine, string? status, string? text)
        {
            string p = product is null ? "" : Cut(Js.Trim(product));
            string t = NormalizeText(text);
            string[] words = t.Length == 0 ? new string[0] : Regex.Split(t.ToLowerInvariant(), @"\s+");
            string s = status ?? "";
            return rows.Where(r =>
            {
                if (p.Length > 0 && !Js.IsString(r.Has("productId") && r.Get("productId") is not null ? r.Get("productId") : r.Get("productName"), p)) return false;
                if (mine && t.Length == 0 && Js.StrictEquals(r.Get("isMine"), JsBoolean.False)) return false;
                if (s.Length > 0 && VersionState.LifecycleOf(r.Get("status")) != s) return false;
                if (words.Length > 0)
                {
                    string h = Haystack(r);
                    if (!words.All(w => h.Contains(w, StringComparison.Ordinal))) return false;
                }
                return true;
            }).ToList();
        }

        /// <summary>dashboardViews.healthOf: the row's health, or computed from its counts under its rule.</summary>
        public static string HealthOf(JsObject row, string now)
        {
            if (Js.Truthy(row.Get("health"))) return Js.ToJsString(row.Get("health"));
            return VersionState.Health(Js.Obj(("status", row.Get("status")), ("plannedRelease", row.Get("plannedRelease")), ("pastDue", Js.Truthy(row.Get("pastDue"))),
                ("blockedCount", (row.Get("blockedItems") as JsArray)?.Count ?? 0), ("overdueCount", (row.Get("overdueStages") as JsArray)?.Count ?? 0)), now, row.Get("riskRule"));
        }

        /// <summary>dashboardViews.needsAttention: an active, not on-hold version that is late or at risk, has unstaffed positions, or a damaged team list.</summary>
        public static bool NeedsAttention(JsObject row, string now)
        {
            if (!VersionState.IsActiveStatus(row.Get("status")) || VersionState.IsOnHold(row.Get("status"))) return false;
            string health = HealthOf(row, now);
            return health == "late" || health == "risk" || Js.ToNumber(Js.Or(row.Get("unstaffed"), new JsNumber(0))) > 0
                || Js.StrictEquals(row.Get("teamDamaged"), JsBoolean.True) || Js.StrictEquals(row.Get("teamMapDamaged"), JsBoolean.True);
        }

        /// <summary>dashboardViews.inWeek: an active version planned from today through today+7.</summary>
        public static bool InWeek(JsObject row, string now)
        {
            JsValue? planned = row.Get("plannedRelease");
            if (!VersionState.IsActiveStatus(row.Get("status")) || !Ymd.IsMatch(Js.ToJsString(Js.Or(planned, new JsString(""))))) return false;
            string today = ComputeDates.TodayStr(now);
            return JsCompare.LessOrEqual(new JsString(today), planned) && JsCompare.LessOrEqual(planned, new JsString(ComputeDates.AddDays(today, WeekDays)));
        }
    }
}
