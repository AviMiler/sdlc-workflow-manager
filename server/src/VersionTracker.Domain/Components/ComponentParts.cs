// What the component builder does with the lists inside a block that have no model function in JS (the rules live in js/ui/componentBuilderCanvas.js / componentBuilderInspector.js and the authorizer's block check): the fields of a field group, the columns and the statuses of a table, edited as a whole list where a saved entry left out is put back hidden (never dropped) and a saved field's type or column's kind never changes; and the new order of a moved block.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Domain.Components
{
    /// <summary>The list to store, what was put back hidden, and the problems the builder or the authorizer would refuse.</summary>
    public sealed record ListEditResult(JsArray List, IReadOnlyList<KeptEntry> Kept, IReadOnlyList<string> Problems);

    /// <summary>The order changes of a move: id and new order of every part whose order changes.</summary>
    public sealed record OrderChange(string Id, double Order);

    /// <summary>Block list rules (fields, columns, statuses) and block ordering.</summary>
    public static class ComponentParts
    {
        /// <summary>The most blocks in one component (the authorizer's limit).</summary>
        public const int MaxBlocks = 100;

        /// <summary>The most fields in one field group (the authorizer's limit).</summary>
        public const int MaxFields = 100;

        /// <summary>The most columns in one table (the authorizer's limit).</summary>
        public const int MaxColumns = 50;

        /// <summary>The most statuses in one table (the authorizer's limit).</summary>
        public const int MaxStatuses = 50;

        /// <summary>The most options in one select (the authorizer's limit).</summary>
        public const int MaxOptions = 200;

        /// <summary>The longest name of a component, block title, field, column, status or environment (the authorizer's limit).</summary>
        public const int MaxLabel = 200;

        /// <summary>The longest component description (the authorizer's limit).</summary>
        public const int MaxDescription = 2000;

        private static List<JsObject> SavedOf(JsValue? saved) => (saved as JsArray)?.Items.OfType<JsObject>().Where(x => x.Get("id") is JsString).ToList() ?? new List<JsObject>();

        private static string Label(JsValue? v) => Js.Trim(Js.ToJsString(Js.Or(v, new JsString(""))));

        /// <summary>Puts back, hidden, every saved entry the new list left out, at its old position (clamped); a visible one is reported in kept under listName.</summary>
        private static void KeepLeftOut(List<JsObject> savedList, List<JsObject> list, string listName, List<KeptEntry> kept)
        {
            for (int k = 0; k < savedList.Count; k++)
            {
                string id = Js.AsString(savedList[k].Get("id"))!;
                if (list.Any(x => Js.IsString(x.Get("id"), id))) continue;
                var copy = (JsObject)Js.DeepClone(savedList[k])!;
                bool wasHidden = Js.Truthy(copy.Get("hidden"));
                copy.Set("hidden", true);
                list.Insert(Math.Min(k, list.Count), copy);
                if (!wasHidden) kept.Add(new KeptEntry(listName, id, Js.AsString(copy.Get("label")) ?? ""));
            }
        }

        /// <summary>The id of an input entry: a saved one (problem when it is not saved or repeats), or a new one.</summary>
        private static (string Id, JsObject? Old)? IdOf(JsObject entry, List<JsObject> savedList, HashSet<string> seen, string what, string prefix, List<string> problems, Func<double>? rng)
        {
            string? id = Js.AsString(entry.Get("id"));
            JsObject? old = id is null ? null : savedList.FirstOrDefault(s => Js.IsString(s.Get("id"), id));
            if (id is not null && old is null) { problems.Add(what + " " + id + " does not exist in this block (leave 'id' out for a new " + what + ")"); return null; }
            id ??= IdFactory.NewId(prefix, rng);
            if (!seen.Add(id)) { problems.Add("the " + what + " id " + id + " appears twice"); return null; }
            return (id, old);
        }

        private static bool Flag(JsObject entry, string key, JsObject? old, bool fallback) =>
            entry.Get(key) is JsBoolean b ? b.Value : old is not null && old.Has(key) ? Js.StrictEquals(old.Get(key), JsBoolean.True) : fallback;

        /// <summary>
        /// The status list of a table after an edit. input = the full list wanted: {id? (a saved one keeps it, none = new), label, hidden?}; a status is {id, label} plus hidden:true when hidden.
        /// A saved status left out stays, hidden, at its old position (reported in Kept); hidden left out keeps the saved value. An empty list = no status columns.
        /// </summary>
        public static ListEditResult ApplyStatuses(JsValue? saved, IReadOnlyList<JsObject> input, Func<double>? rng = null)
        {
            List<JsObject> savedList = SavedOf(saved);
            var problems = new List<string>();
            var list = new List<JsObject>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsObject entry in input)
            {
                if (IdOf(entry, savedList, seen, "status", "sts", problems, rng) is not { } x) continue;
                var s = Js.Obj(("id", x.Id), ("label", Label(entry.Get("label"))));
                if (Flag(entry, "hidden", x.Old, false)) s.Set("hidden", true);
                list.Add(s);
            }
            var kept = new List<KeptEntry>();
            KeepLeftOut(savedList, list, "statuses", kept);
            if (list.Any(s => Label(s.Get("label")).Length == 0)) problems.Add("לכל סטטוס חייב להיות שם");
            if (list.Any(s => (Js.AsString(s.Get("label")) ?? "").Length > MaxLabel)) problems.Add("a status name is at most " + MaxLabel + " characters");
            if (list.Count > MaxStatuses) problems.Add("a table has at most " + MaxStatuses + " statuses");
            return new ListEditResult(new JsArray(list.Select(x => (JsValue)x)), kept, problems);
        }

        /// <summary>
        /// The field list of a field group after an edit. input = the full list wanted: {id?, label, type (required for a new field, fixed for a saved one), wide?, hidden?, options? (a select: [{id, label, hidden?}] with ids already assigned)}.
        /// A field is {id, label, type, wide} plus hidden:true when hidden and options for a select; wide / hidden / options left out keep the saved value (a new field: wide for a long text, no options).
        /// A saved field or option left out stays, hidden, at its old position (reported in Kept). Problems: an unknown or changed type, options on a non-select, a name for every field, the limits.
        /// </summary>
        public static ListEditResult ApplyFields(JsValue? saved, IReadOnlyList<JsObject> input, Func<double>? rng = null)
        {
            List<JsObject> savedList = SavedOf(saved);
            var problems = new List<string>();
            var list = new List<JsObject>();
            var kept = new List<KeptEntry>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsObject entry in input)
            {
                if (IdOf(entry, savedList, seen, "field", "fld", problems, rng) is not { } x) continue;
                string? want = Js.AsString(entry.Get("type"));
                string? oldType = x.Old is null ? null : Js.AsString(x.Old.Get("type"));
                if (x.Old is not null && want is not null && want != oldType) { problems.Add("field " + x.Id + " is saved as '" + oldType + "': the type of a saved field cannot change (hide it and add a new field)"); continue; }
                string? type = x.Old is not null ? oldType : want;
                if (!ComponentBlocks.IsFieldType(type is null ? null : new JsString(type))) { problems.Add("field " + Label(entry.Get("label")) + ": unknown type '" + (type ?? "") + "' (" + string.Join(", ", ComponentBlocks.FieldTypes.Select(t => t.Id)) + ")"); continue; }
                var f = Js.Obj(("id", x.Id), ("label", Label(entry.Get("label"))), ("type", type!), ("wide", Flag(entry, "wide", x.Old, x.Old is null && type == "textarea")));
                if (Flag(entry, "hidden", x.Old, false)) f.Set("hidden", true);
                JsValue? options = entry.Get("options");
                if (type == "select")
                {
                    List<JsObject> savedOptions = SavedOf(x.Old?.Get("options"));
                    if (options is JsArray given)
                    {
                        List<JsObject> next = given.Items.OfType<JsObject>().Select(o => (JsObject)Js.DeepClone(o)!).ToList();
                        KeepLeftOut(savedOptions, next, "fields." + x.Id + ".options", kept);
                        if (next.Count > MaxOptions) problems.Add("a select has at most " + MaxOptions + " options");
                        f.Set("options", new JsArray(next.Select(o => (JsValue)o)));
                    }
                    else f.Set("options", new JsArray(savedOptions.Select(o => Js.DeepClone(o)!)));
                }
                else if (options is not null && options is not JsNull) { problems.Add("only a select field has options (field " + x.Id + " is " + type + ")"); continue; }
                list.Add(f);
            }
            KeepLeftOut(savedList, list, "fields", kept);
            if (list.Any(f => Label(f.Get("label")).Length == 0)) problems.Add("לכל שדה חייב להיות שם");
            if (list.Any(f => (Js.AsString(f.Get("label")) ?? "").Length > MaxLabel)) problems.Add("a field name is at most " + MaxLabel + " characters");
            if (list.Count > MaxFields) problems.Add("a field group has at most " + MaxFields + " fields");
            return new ListEditResult(new JsArray(list.Select(x => (JsValue)x)), kept, problems);
        }

        /// <summary>
        /// The column list of a table after an edit: cleaned = the columns as list_table cleans them (ids assigned). A saved column or option left out stays, hidden (reported in Kept); a saved column's kind cannot change; every kind must be a table kind (bool = checkbox).
        /// </summary>
        public static ListEditResult ApplyColumns(JsValue? saved, JsArray cleaned)
        {
            ConfigKeepResult keep = ConfigKeep.Apply("list_table", Js.Obj(("columns", saved as JsArray ?? new JsArray())), Js.Obj(("columns", cleaned)));
            var problems = keep.Problems.ToList();
            JsArray list = keep.Config.Get("columns") as JsArray ?? new JsArray();
            foreach (JsValue c in list.Items.Where(c => !ComponentBlocks.IsColumnKind(Js.Get(c, "kind"))))
                problems.Add("column " + Js.AsString(Js.Get(c, "label")) + ": unknown kind '" + Js.AsString(Js.Get(c, "kind")) + "' (" + string.Join(", ", ComponentBlocks.ColumnKinds.Select(k => k.Id)) + ")");
            if (list.Items.Any(c => (Js.AsString(Js.Get(c, "label")) ?? "").Length > MaxLabel)) problems.Add("a column name is at most " + MaxLabel + " characters");
            if (list.Count > MaxColumns) problems.Add("a table has at most " + MaxColumns + " columns");
            if (list.Items.Any(c => (Js.Get(c, "options") as JsArray)?.Count > MaxOptions)) problems.Add("a select has at most " + MaxOptions + " options");
            return new ListEditResult(list, keep.Kept, problems);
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
