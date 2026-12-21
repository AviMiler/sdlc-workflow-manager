// What the builder's config editor never lets a version lose (port of the isSaved rules of js/ui/configEditors.js, which have no model function in JS): an option, checklist entry or table column that is saved in the file is hidden, not lost, when an edit leaves it out (deleting it is a separate, explicit action) (values point at its id), and a saved column keeps its kind (a component table may change it: allowKindChange).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>A visible saved list entry that a new config left out and that was put back hidden (one that was already hidden is put back silently): the list ("options", "entries", "columns", or "columns.col_x.options"), its id and label.</summary>
    public sealed record KeptEntry(string List, string Id, string Label);

    /// <summary>The config to store plus what had to be kept and what is refused.</summary>
    public sealed record ConfigKeepResult(JsObject Config, IReadOnlyList<KeptEntry> Kept, IReadOnlyList<string> Problems);

    /// <summary>Saved entries of a version field's config survive an edit.</summary>
    public static class ConfigKeep
    {
        private static readonly string[] ListKinds = { "entries", "options" };

        /// <summary>
        /// Compares the saved config of a field with the cleaned config an edit produced: every saved entry (by id) missing from the new list is put back as saved with hidden:true at its old position (clamped);
        /// a saved column whose kind changed is a problem (the editor disables the kind of a saved column), unless allowKindChange (a component table): then a column that is no longer a select keeps the saved options as they were. The new config is not changed in place.
        /// </summary>
        public static ConfigKeepResult Apply(string type, JsValue? saved, JsObject cleaned, bool allowKindChange = false)
        {
            var config = (JsObject)Js.DeepClone(cleaned)!;
            var kept = new List<KeptEntry>();
            var problems = new List<string>();
            FieldType? ft = FieldTypeCatalog.Get(type);
            if (ft is null || saved is not JsObject savedConfig) return new ConfigKeepResult(config, kept, problems);
            foreach (ConfigControl control in ft.Controls)
            {
                if (ListKinds.Contains(control.Kind)) KeepList(control.Key, savedConfig, config, control.Key, kept);
                else if (control.Kind == "columns") KeepColumns(savedConfig, config, kept, problems, allowKindChange);
            }
            return new ConfigKeepResult(config, kept, problems);
        }

        private static List<JsValue> Items(JsValue? list) => list is JsArray a ? a.Items.ToList() : new List<JsValue>();

        private static string? IdOf(JsValue? entry) => Js.Get(entry, "id") is JsString s ? s.Value : null;

        /// <summary>Puts back, hidden, the saved entries of savedHolder[key] that are missing from newHolder[key].</summary>
        private static void KeepList(string key, JsValue savedHolder, JsObject newHolder, string label, List<KeptEntry> kept)
        {
            List<JsValue> savedList = Items(Js.Get(savedHolder, key));
            if (savedList.Count == 0) return;
            List<JsValue> list = Items(newHolder.Get(key));
            var ids = new HashSet<string>(list.Select(IdOf).Where(i => i is not null)!, System.StringComparer.Ordinal);
            for (int k = 0; k < savedList.Count; k++)
            {
                string? id = IdOf(savedList[k]);
                if (id is null || ids.Contains(id)) continue;
                var copy = (JsObject)Js.DeepClone(savedList[k])!;
                bool wasHidden = Js.Truthy(copy.Get("hidden"));
                copy.Set("hidden", true);
                list.Insert(System.Math.Min(k, list.Count), copy);
                ids.Add(id);
                if (!wasHidden) kept.Add(new KeptEntry(label, id, Js.AsString(copy.Get("label")) ?? ""));
            }
            newHolder.Set(key, new JsArray(list));
        }

        private static void KeepColumns(JsValue savedConfig, JsObject config, List<KeptEntry> kept, List<string> problems, bool allowKindChange)
        {
            KeepList("columns", savedConfig, config, "columns", kept);
            List<JsValue> newColumns = Items(config.Get("columns"));
            foreach (JsValue saved in Items(Js.Get(savedConfig, "columns")))
            {
                string? id = IdOf(saved);
                JsValue? now = id is null ? null : newColumns.FirstOrDefault(c => IdOf(c) == id);
                if (now is not JsObject column) continue;
                string? savedKind = Js.AsString(Js.Get(saved, "kind"));
                string? kind = Js.AsString(column.Get("kind"));
                if (allowKindChange)
                {
                    bool backToSelect = kind == "select" && savedKind != "select" && !(column.Get("options") is JsArray given && given.Count > 0);
                    if (backToSelect && Js.Get(saved, "options") is JsArray back) column.Set("options", Js.DeepClone(back)!); // back to a select: its kept options as they were
                    else if (kind == "select") KeepList("options", saved, column, "columns." + id + ".options", kept);
                    else if (Js.Get(saved, "options") is JsArray savedOptions && savedOptions.Count > 0) column.Set("options", Js.DeepClone(savedOptions)!);
                    continue;
                }
                if (savedKind != kind)
                {
                    problems.Add("column " + id + " (" + Js.AsString(Js.Get(saved, "label")) + ") is saved as '" + savedKind + "': the kind of a saved column cannot change (hide it and add a new column)");
                    continue;
                }
                if (savedKind == "select") KeepList("options", saved, column, "columns." + id + ".options", kept);
            }
        }
    }
}
