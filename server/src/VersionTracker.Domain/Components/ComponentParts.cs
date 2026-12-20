// What the library editors do with the parts of a component that have no model function in JS (the rules live in js/ui/componentEditor.js and componentLibraryView.js): the status list edit (a saved status is hidden, never dropped), the checks of a section's columns, and the new order of a moved part.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Domain.Components
{
    /// <summary>The status list to store, what was put back hidden, and the problems the editor would refuse.</summary>
    public sealed record StatusesResult(JsArray List, IReadOnlyList<KeptEntry> Kept, IReadOnlyList<string> Problems);

    /// <summary>The order changes of a move: id and new order of every part whose order changes.</summary>
    public sealed record OrderChange(string Id, double Order);

    /// <summary>Library part rules (statuses, section columns, ordering).</summary>
    public static class ComponentParts
    {
        /// <summary>The most statuses a plan can have (the authorizer's limit).</summary>
        public const int MaxStatuses = 50;

        /// <summary>The longest name of a status, section, field or environment (the authorizer's limit).</summary>
        public const int MaxLabel = 200;

        /// <summary>The most extra fields a general-info component can have (the authorizer's limit).</summary>
        public const int MaxFields = 100;

        /// <summary>The most columns in one section (the authorizer's limit).</summary>
        public const int MaxColumns = 100;

        /// <summary>The most options in one select (the authorizer's limit).</summary>
        public const int MaxOptions = 200;

        /// <summary>
        /// The status list after an edit. input = the full list the caller wants: {id? (a saved one keeps it, none = new), label, done?, hidden?}; a saved status the input leaves out stays, hidden, at its old position
        /// (reported in Kept); done / hidden left out keep the saved value (false for a new status). Problems are the editor's: a name for every status, at least one visible, at most 50, ids known and unique.
        /// </summary>
        public static StatusesResult ApplyStatuses(JsValue? saved, IReadOnlyList<JsObject> input, Func<double>? rng = null)
        {
            var savedList = JsProps.Items(saved).Where(s => s is JsObject && Js.Get(s, "id") is JsString).Cast<JsObject>().ToList();
            var problems = new List<string>();
            var list = new List<JsObject>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsObject entry in input)
            {
                string? id = Js.AsString(entry.Get("id"));
                JsObject? old = id is null ? null : savedList.FirstOrDefault(s => Js.IsString(s.Get("id"), id));
                if (id is not null && old is null) { problems.Add("status " + id + " does not exist in this component (leave 'id' out for a new status)"); continue; }
                if (id is not null && !seen.Add(id)) { problems.Add("the status id " + id + " appears twice"); continue; }
                bool done = entry.Get("done") is JsBoolean d ? d.Value : old is not null && Js.StrictEquals(old.Get("done"), JsBoolean.True);
                bool hidden = entry.Get("hidden") is JsBoolean h ? h.Value : old is not null && Js.StrictEquals(old.Get("hidden"), JsBoolean.True);
                list.Add(Js.Obj(("id", id ?? IdFactory.NewId("sts", rng)), ("label", Js.Trim(Js.ToJsString(Js.Or(entry.Get("label"), new JsString(""))))), ("done", done), ("hidden", hidden)));
            }
            var kept = new List<KeptEntry>();
            for (int k = 0; k < savedList.Count; k++)
            {
                string id = Js.AsString(savedList[k].Get("id"))!;
                if (list.Any(x => Js.IsString(x.Get("id"), id))) continue;
                bool wasHidden = Js.StrictEquals(savedList[k].Get("hidden"), JsBoolean.True);
                list.Insert(Math.Min(k, list.Count), Js.Obj(("id", id), ("label", Js.ToJsString(Js.Or(savedList[k].Get("label"), new JsString("")))), ("done", Js.StrictEquals(savedList[k].Get("done"), JsBoolean.True)), ("hidden", true)));
                if (!wasHidden) kept.Add(new KeptEntry("statuses", id, Js.AsString(savedList[k].Get("label")) ?? ""));
            }
            if (!list.Any(s => !Js.StrictEquals(s.Get("hidden"), JsBoolean.True))) problems.Add("חייב להישאר לפחות סטטוס אחד גלוי");
            if (list.Any(s => Js.Trim(Js.AsString(s.Get("label")) ?? "").Length == 0)) problems.Add("לכל סטטוס חייב להיות שם");
            if (list.Any(s => (Js.AsString(s.Get("label")) ?? "").Length > MaxLabel)) problems.Add("a status name is at most " + MaxLabel + " characters");
            if (list.Count > MaxStatuses) problems.Add("a plan has at most " + MaxStatuses + " statuses");
            return new StatusesResult(new JsArray(list.Select(x => (JsValue)x)), kept, problems);
        }

        /// <summary>columnProblems of js/ui/componentEditor.js: Hebrew problems of a section's columns (a section may have no visible column at all: #, responsible and statuses are always there).</summary>
        public static List<string> ColumnProblems(JsValue? columns)
        {
            JsArray list = columns as JsArray ?? new JsArray();
            if (!list.Items.Any(c => !Js.Truthy(Js.Get(c, "hidden")))) return new List<string>();
            return FieldConfigRules.ValidateListConfig("list_table", Js.Obj(("minRows", 1), ("columns", list))).Where(x => !x.Contains("לפחות עמודה אחת")).ToList();
        }

        /// <summary>
        /// The order changes that put the visible part id at position toIndex of the visible list (0 = first; clamped): the visible parts are numbered 10, 20, 30 ... in the new sequence and only those whose order changes are returned.
        /// Empty when the part is already there. Hidden parts keep their order.
        /// </summary>
        public static List<OrderChange> Move(IReadOnlyList<(string Id, double Order)> visible, string id, int toIndex)
        {
            var sequence = visible.Select(v => v.Id).ToList();
            if (!sequence.Remove(id)) throw new ArgumentException("Not a visible part: " + id);
            sequence.Insert(Math.Max(0, Math.Min(toIndex, sequence.Count)), id);
            var changes = new List<OrderChange>();
            if (sequence.SequenceEqual(visible.Select(v => v.Id))) return changes;
            for (int i = 0; i < sequence.Count; i++)
            {
                double want = (i + 1) * 10;
                double have = visible.First(v => v.Id == sequence[i]).Order;
                if (have != want) changes.Add(new OrderChange(sequence[i], want));
            }
            return changes;
        }
    }
}
