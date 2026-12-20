// The component list of a version resolved against the library (port of entries, nextOrder, tabs, hasForm, addable, suggestion and idsOf in js/model/versionComponents.js): the entries in tab order, the notebook tabs, what "add component" offers and the "new in the template" suggestion. The permission-side half (isListed, isLocked, visibleContent) is VersionComponents.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>One entry of `components`: id, order, hidden (removed from the version; its data is kept) and the stored element.</summary>
    public sealed record ListEntry(string Id, double Order, bool Hidden, JsObject El);

    /// <summary>A notebook tab: State 'ok' (Def) or 'unavailable' (Why: missing, damaged, newer, unknown-kind; Name when known).</summary>
    public sealed record ComponentTab(string Id, string State, JsObject? Def, string? Why, string? Name);

    /// <summary>A component "+" offers: where it comes from and whether it was removed from this version earlier.</summary>
    public sealed record Addable(string Id, string Name, string Kind, bool FromTemplate, bool Removed);

    /// <summary>Same behaviour as the list half of js/model/versionComponents.js.</summary>
    public static class VersionComponentList
    {
        /// <summary>The dirty path of a component on a version's list.</summary>
        public static string Path(string id) => "component:" + id;

        /// <summary>entries: the list in tab order (order, creation time, id); damaged entries skipped; hidden ones on request.</summary>
        public static List<ListEntry> Entries(JsValue? doc, bool includeHidden = false)
        {
            JsObject map = Js.Truthy(doc) && Js.Get(doc, "components") is JsObject m ? m : new JsObject();
            var list = new List<ListEntry>();
            foreach (string id in map.Keys)
            {
                if (!IdFactory.IsId(id, "cmp") || map.Get(id) is not JsObject el) continue;
                double order = el.Get("order") is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : 0;
                bool hidden = Js.StrictEquals(el.Get("hidden"), JsBoolean.True);
                if (hidden && !includeHidden) continue;
                list.Add(new ListEntry(id, order, hidden, el));
            }
            string At(ListEntry x) => Js.ToJsString(Js.Or(x.El.Get("at"), new JsString("")));
            return list.Select((x, i) => (x, i)).OrderBy(p => p.x.Order).ThenBy(p => At(p.x), StringComparer.Ordinal).ThenBy(p => p.x.Id, StringComparer.Ordinal).ThenBy(p => p.i).Select(p => p.x).ToList();
        }

        /// <summary>nextOrder: the highest order (removed entries too) plus 10.</summary>
        public static double NextOrder(JsValue? doc) => Entries(doc, true).Aggregate(0.0, (max, x) => Math.Max(max, x.Order)) + 10;

        /// <summary>tabs: every visible list entry whose component is not hidden in the library, in list order; one that cannot be read has a tab with a notice.</summary>
        public static List<ComponentTab> Tabs(JsValue? doc, ComponentIndex lib)
        {
            var output = new List<ComponentTab>();
            foreach (ListEntry x in Entries(doc))
            {
                LibraryEntry? e = LibraryIndex.EntryOf(lib, x.Id);
                if (e is not null && e.State == "ok")
                {
                    if (!Js.Truthy(e.Def!.Get("hidden"))) output.Add(new ComponentTab(x.Id, "ok", e.Def, null, null));
                    continue;
                }
                output.Add(new ComponentTab(x.Id, "unavailable", null, e?.State ?? "missing", e is not null && e.Name.Length > 0 ? e.Name : ""));
            }
            return output;
        }

        /// <summary>hasForm: a visible, readable general-info component is on the version's list (a version carries one: the summary tab reads it).</summary>
        public static bool HasForm(JsValue? doc, ComponentIndex lib) =>
            Entries(doc).Any(x => LibraryIndex.EntryOf(lib, x.Id) is { State: "ok" } e && !Js.Truthy(e.Def!.Get("hidden")) && Js.IsString(e.Def.Get("kind"), "form"));

        /// <summary>addable: visible library components not shown in the version (never listed, or removed earlier: adding again restores the data); the template's first, in its order, then the rest by name.</summary>
        public static List<Addable> AddableFor(JsValue? doc, ComponentIndex lib, IReadOnlyList<string> templateIds)
        {
            var shown = new HashSet<string>(Entries(doc).Select(x => x.Id), StringComparer.Ordinal);
            JsObject map = Js.Truthy(doc) && Js.Get(doc, "components") is JsObject m ? m : new JsObject();
            var all = LibraryIndex.Definitions(lib).Where(d => !shown.Contains(Js.AsString(d.Get("id"))!))
                .Select(d => new Addable(Js.AsString(d.Get("id"))!, Js.AsString(d.Get("name")) ?? "", Js.AsString(d.Get("kind")) ?? "", templateIds.Contains(Js.AsString(d.Get("id"))!), map.Get(Js.AsString(d.Get("id"))!) is JsObject)).ToList();
            return all.Where(x => x.FromTemplate).OrderBy(x => templateIds.ToList().IndexOf(x.Id)).Concat(all.Where(x => !x.FromTemplate)).ToList();
        }

        /// <summary>suggestion: the first component of the template the version has never had (a removed one is not offered again) that the library shows; a second general-info component is never suggested. Null when none.</summary>
        public static (string Id, string Name)? Suggestion(JsValue? doc, ComponentIndex lib, IReadOnlyList<string> templateIds, IReadOnlyCollection<string>? dismissed = null)
        {
            bool formTaken = HasForm(doc, lib);
            JsObject map = Js.Truthy(doc) && Js.Get(doc, "components") is JsObject m ? m : new JsObject();
            foreach (string id in templateIds)
            {
                if (map.Get(id) is JsObject || (dismissed is not null && dismissed.Contains(id))) continue;
                LibraryEntry? e = LibraryIndex.EntryOf(lib, id);
                if (e is { State: "ok" } && !Js.Truthy(e.Def!.Get("hidden")) && !(formTaken && Js.IsString(e.Def.Get("kind"), "form"))) return (id, Js.AsString(e.Def.Get("name")) ?? "");
            }
            return null;
        }

        /// <summary>idsOf: the visible component ids of a template, in its order.</summary>
        public static List<string> IdsOf(JsValue? templateDoc) => Entries(templateDoc).Select(x => x.Id).ToList();
    }
}
