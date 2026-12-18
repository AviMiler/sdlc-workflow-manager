// The component list of a template or version as the permission rules read it (port of versionComponents.isListed / isLocked / visibleContent and componentLibrary.withoutSnapshot): listed entries, the released/cancelled lock, the visible entries a new version must copy, and a version without its archive snapshot.
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>`components.&lt;cmp_id&gt;` = element {order, hidden}; `componentSnapshot` = what an archive copy keeps of the library.</summary>
    public static class VersionComponents
    {
        private static readonly string[] LockedStatuses = { "released", "cancelled" };

        /// <summary>isListed: the component is on the list (visible or removed).</summary>
        public static bool IsListed(JsValue? doc, string componentId)
        {
            if (!Js.Truthy(doc)) return false;
            JsValue? m = Js.Get(doc, "components");
            return m is JsObject map && map.Get(componentId) is JsObject;
        }

        /// <summary>isLocked: a version whose stored meta.status.value is released or cancelled (its components are read-only, also with enforcement off).</summary>
        public static bool IsLocked(JsValue? doc)
        {
            JsValue? meta = Js.Truthy(doc) ? Js.Get(doc, "meta") : null;
            JsValue? status = Js.Truthy(meta) ? Js.Get(meta, "status") : null;
            JsValue? s = Js.Truthy(status) ? Js.Get(status, "value") : new JsString("");
            return JsProps.Includes(LockedStatuses, s);
        }

        /// <summary>
        /// visibleContent: {cmp_id: {order, hidden:false}} for every visible, well-formed entry (order = the stored finite number, else 0), in tab order: by order, then the
        /// element's `at` (String(at || '') compared like localeCompare), then id.
        /// </summary>
        public static JsObject VisibleContent(JsValue? doc)
        {
            var output = new JsObject();
            JsValue? m = Js.Truthy(doc) ? Js.Get(doc, "components") : null;
            if (m is not JsObject map) return output;
            var list = new List<(string Id, double Order, string At)>();
            foreach (string id in map.Keys.Where(k => IdFactory.IsId(k, "cmp") && map.Get(k) is JsObject))
            {
                var el = (JsObject)map.Get(id)!;
                if (Js.StrictEquals(el.Get("hidden"), JsBoolean.True)) continue;
                JsValue? order = el.Get("order");
                double o = order is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : 0;
                list.Add((id, o, Js.ToJsString(Js.Or(el.Get("at"), new JsString("")))));
            }
            list.Sort((a, b) => a.Order != b.Order ? a.Order.CompareTo(b.Order)
                : CultureInfo.InvariantCulture.CompareInfo.Compare(a.At, b.At, CompareOptions.None) is int c && c != 0 ? c
                : string.CompareOrdinal(a.Id, b.Id));
            foreach (var x in list) output.Set(x.Id, Js.Obj(("order", x.Order), ("hidden", false)));
            return output;
        }

        /// <summary>withoutSnapshot: the same document without `componentSnapshot` (a shallow copy; the input itself when it has none or is not an object).</summary>
        public static JsValue? WithoutSnapshot(JsValue? doc)
        {
            if (doc is not JsObject o || !o.Has("componentSnapshot")) return doc;
            var copy = new JsObject();
            foreach (string k in o.Keys) if (k != "componentSnapshot") copy.Set(k, o.Get(k));
            return copy;
        }
    }
}
