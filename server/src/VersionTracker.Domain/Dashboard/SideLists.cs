// Side lists of a version as the screen reads them (port of list / isPersonal / asItem / openTasksFor in js/model/sideLists.js): sound entries only, sorted, hidden ones on request, and with a viewer the personal lists of OTHER users are always left out (privacy of the screen; the file itself is readable).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Dashboard
{
    /// <summary>One side list: id, element, name, type, config, hidden, order, owner (null = shared).</summary>
    public sealed record SideList(string Id, JsObject Element, string Name, string Type, JsObject Config, bool Hidden, double Order, string? Owner)
    {
        /// <summary>A personal list (it has an owner).</summary>
        public bool Personal => Owner is not null;

        /// <summary>asItem: the list as a field item {id, def:{type, label, config}, value:{entries}} so the list-field rules apply as is.</summary>
        public JsObject AsItem() => Js.Obj(("id", Id), ("def", Js.Obj(("type", Type), ("label", Name), ("config", Config))),
            ("value", Js.Obj(("entries", Element.Get("entries") is JsObject e ? e : new JsObject()))));
    }

    /// <summary>Same behaviour as sideLists.js (reading only).</summary>
    public static class SideLists
    {
        private static JsObject MapOf(JsValue? doc) => Js.Truthy(doc) && Js.Get(doc, "sideLists") is JsObject m ? m : new JsObject();

        private static bool IsSound(JsObject m, string id)
        {
            if (!IdFactory.IsId(id, "lst") || m.Get(id) is not JsObject el || !ListRows.IsList(el.Get("type"))) return false;
            return !el.Has("owner") || (el.Get("owner") is JsString s && s.Value.Length > 0);
        }

        /// <summary>skippedCount: damaged entries (left out of every list).</summary>
        public static int SkippedCount(JsValue? doc)
        {
            JsObject m = MapOf(doc);
            return m.Keys.Count(id => !IsSound(m, id));
        }

        /// <summary>
        /// list: sound lists sorted by order, creation time (el.at), id. viewer: personal lists of other users are left out (null = every list). scope: 'all', 'shared' (no owner) or 'personal'.
        /// </summary>
        public static List<SideList> List(JsValue? doc, bool includeHidden = false, string? viewer = null, string scope = "all")
        {
            JsObject m = MapOf(doc);
            var output = new List<SideList>();
            foreach (string id in m.Keys)
            {
                if (!IsSound(m, id)) continue;
                var el = (JsObject)m.Get(id)!;
                var sl = new SideList(id, el, Js.ToJsString(Js.Or(el.Get("name"), new JsString(""))), ((JsString)el.Get("type")!).Value,
                    el.Get("config") as JsObject ?? new JsObject(), Js.StrictEquals(el.Get("hidden"), JsBoolean.True), el.Get("order") is JsNumber n ? n.Value : 0, Js.AsString(el.Get("owner")));
                if (!includeHidden && sl.Hidden) continue;
                if (viewer is not null && sl.Personal && sl.Owner != viewer) continue;
                if (scope != "all" && (scope == "personal") != sl.Personal) continue;
                output.Add(sl);
            }
            string At(SideList s) => Js.ToJsString(Js.Or(s.Element.Get("at"), new JsString("")));
            return output.Select((s, i) => (s, i)).OrderBy(x => x.s.Order).ThenBy(x => At(x.s), System.StringComparer.Ordinal).ThenBy(x => x.s.Id, System.StringComparer.Ordinal).ThenBy(x => x.i).Select(x => x.s).ToList();
        }

        /// <summary>openTasksFor: open counted rows of visible list_tasks side lists assigned to the user, from shared lists and the user's own personal lists only.</summary>
        public static List<(string ListId, string ListName, OpenTask Task)> OpenTasksFor(JsValue? doc, string userId)
        {
            var output = new List<(string, string, OpenTask)>();
            foreach (SideList sl in List(doc, false, userId).Where(s => s.Type == "list_tasks"))
            {
                foreach (OpenTask t in ListText.OpenTasksFor(sl.AsItem(), userId)) output.Add((sl.Id, sl.Name, t));
            }
            return output;
        }
    }
}
