// When a saved edit of a field definition or side list permanently drops options, checklist entries or columns, the values, rows and cells of the same file that pointed at them are cleaned (port of js/core/configCleanup.js).
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Merge
{
    /// <summary>Same behaviour as js/core/configCleanup.js.</summary>
    public static class ConfigCleanup
    {
        private static IEnumerable<JsValue> ListOf(JsValue? v) => v is JsArray a ? a.Items.Where(x => x is JsObject) : Enumerable.Empty<JsValue>();

        private static IEnumerable<string> IdsOf(JsValue? config)
        {
            List<JsValue> columns = ListOf(Js.Get(config, "columns")).ToList();
            return ListOf(Js.Get(config, "entries")).Concat(ListOf(Js.Get(config, "options"))).Concat(columns)
                .Concat(columns.SelectMany(c => ListOf(Js.Get(c, "options")))).Select(x => Js.ToJsString(Js.Get(x, "id")));
        }

        /// <summary>A copy of value data without the gone ids, or null when nothing pointed at them.</summary>
        private static JsObject? Purged(JsValue? data, HashSet<string> gone)
        {
            if (data is not JsObject) return null;
            var output = (JsObject)Js.DeepClone(data)!;
            bool changed = false;
            bool Gone(JsValue? v) => v is JsString s && gone.Contains(s.Value);
            if (output.Get("selected") is JsArray chosen && chosen.Items.Any(Gone))
            {
                output.Set("selected", new JsArray(chosen.Items.Where(x => !Gone(x))));
                changed = true;
            }
            else if (Gone(output.Get("selected"))) { output.Remove("selected"); changed = true; }
            foreach (string name in new[] { "cells", "kinds" })
            {
                if (output.Get(name) is not JsObject map) continue;
                foreach (string k in map.Keys.ToList())
                {
                    if (!gone.Contains(k) && !(name == "cells" && Gone(map.Get(k)))) continue;
                    map.Remove(k);
                    if (name == "cells" && output.Get("kinds") is JsObject kinds) kinds.Remove(k);
                    changed = true;
                }
            }
            return changed ? output : null;
        }

        private static JsObject WithData(JsValue element, JsObject data, Actor actor, string now)
        {
            var content = (JsObject)ElementModel.ContentOf(element)!;
            content.Set("data", data);
            return ElementModel.ApplyChange(element, content, actor, now, new JsString(""));
        }

        private static void CleanEntries(JsValue? entries, HashSet<string> gone, Actor actor, string now)
        {
            if (entries is not JsObject map) return;
            foreach (string key in map.Keys.ToList())
            {
                if (gone.Contains(key)) { map.Remove(key); continue; }
                JsValue? row = map.Get(key);
                JsObject? data = Js.Truthy(row) ? Purged(Js.Get(row, "data"), gone) : null;
                if (data is not null) map.Set(key, WithData(row!, data, actor, now));
            }
        }

        /// <summary>Called by the merge after it replaced the element at path (an item def or side list; anything else is left alone). doc is mutated.</summary>
        public static void AfterChange(JsObject doc, string path, JsValue before, JsValue after, Actor actor, string now)
        {
            ParsedPath p = PathGrammar.Parse(path);
            if ((p.Kind != "itemDef" && p.Kind != "sideList") || !Js.StrictEquals(Js.Get(before, "type"), Js.Get(after, "type"))) return;
            var kept = new HashSet<string>(IdsOf(Js.Get(after, "config")), StringComparer.Ordinal);
            var gone = new HashSet<string>(IdsOf(Js.Get(before, "config")).Where(id => !kept.Contains(id)), StringComparer.Ordinal);
            if (gone.Count == 0) return;
            if (p.Kind == "sideList") { CleanEntries(Js.Get(after, "entries"), gone, actor, now); return; }
            FoundItem? found = DocumentPaths.FindItem(doc, p.ItemId!);
            JsValue? value = found is null ? null : Js.Get(found.Item, "value");
            if (!Js.Truthy(value)) return;
            JsObject? data = Purged(Js.Get(value, "data"), gone);
            if (data is not null) Js.Set(found!.Item, "value", WithData(value!, data, actor, now));
            CleanEntries(Js.Get(Js.Get(found!.Item, "value"), "entries"), gone, actor, now);
        }
    }
}
