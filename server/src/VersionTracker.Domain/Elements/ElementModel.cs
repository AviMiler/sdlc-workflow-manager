// Element model (port of js/core/elements.js): the unit of editing and conflict (rev, by, at, note, 10-entry history) and its immutable change function.
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Elements
{
    /// <summary>Element helpers, same behaviour as js/core/elements.js.</summary>
    public static class ElementModel
    {
        /// <summary>History entries kept per element.</summary>
        public const int HistoryLimit = 10;

        /// <summary>Keys that are element metadata, never content. "entries" holds separately versioned child elements.</summary>
        public static readonly string[] MetaKeys = { "rev", "by", "at", "note", "history" };

        /// <summary>Deep copy of JSON-compatible data (undefined stays undefined).</summary>
        public static JsValue? DeepClone(JsValue? value) => Js.DeepClone(value);

        /// <summary>v with object keys sorted recursively (for order-insensitive comparison).</summary>
        public static JsValue? Canonical(JsValue? v)
        {
            switch (v)
            {
                case JsArray a: return new JsArray(a.Items.Select(x => Canonical(x)!));
                case JsObject o:
                    var output = new JsObject();
                    foreach (string k in o.Keys.OrderBy(k => k, System.StringComparer.Ordinal)) output.Set(k, Canonical(o.Get(k)));
                    return output;
                default: return v;
            }
        }

        /// <summary>Deep equality ignoring object key order: JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)).</summary>
        public static bool ContentEquals(JsValue? a, JsValue? b) =>
            string.Equals(JsonWriter.Stringify(Canonical(a)), JsonWriter.Stringify(Canonical(b)), System.StringComparison.Ordinal);

        /// <summary>A new element at rev 1: {rev:1, by, at, note, history:[]} with the content's keys assigned over it.</summary>
        public static JsObject NewElement(JsValue? content, Actor actor, string now, JsValue? note = null)
        {
            var el = Js.Obj(("rev", 1), ("by", actor.ToBy()), ("at", now), ("note", Js.Or(note, "")), ("history", new JsArray()));
            Js.AssignInto(el, DeepClone(content));
            return el;
        }

        /// <summary>The element's own content: everything but metadata and entries.</summary>
        public static JsObject ContentOf(JsValue? el)
        {
            var output = new JsObject();
            foreach (string k in Js.OwnKeys(el))
            {
                if (!MetaKeys.Contains(k) && k != "entries") output.Set(k, DeepClone(Js.Get(el, k)));
            }
            return output;
        }

        /// <summary>A new element with content applied: rev+1, new by/at/note, previous content pushed to history (max 10); child entries carried over. The input is not mutated.</summary>
        public static JsObject ApplyChange(JsValue el, JsValue? content, Actor actor, string now, JsValue? note = null)
        {
            var prev = Js.Obj(("rev", Js.Get(el, "rev")), ("value", ContentOf(el)), ("by", Js.Get(el, "by")), ("at", Js.Get(el, "at")), ("note", Js.Or(Js.Get(el, "note"), "")));
            var history = new JsArray();
            history.Add(prev);
            JsValue? old = Js.Or(Js.Get(el, "history"), () => new JsArray());
            if (old is JsArray oldItems) foreach (JsValue h in oldItems.Items) history.Add(h);
            else history.Add(old);
            var limited = new JsArray(history.Items.Take(HistoryLimit));
            var next = Js.Obj(("rev", Js.PlusOne(Js.Get(el, "rev"))), ("by", actor.ToBy()), ("at", now), ("note", Js.Or(note, "")), ("history", limited));
            Js.AssignInto(next, DeepClone(content));
            JsValue? entries = Js.Get(el, "entries");
            if (entries is not null) next.Set("entries", DeepClone(entries));
            return (JsObject)DeepClone(next)!;
        }

        /// <summary>True if nothing was entered in a value element's content (an NA or "no content" mark counts as entered).</summary>
        public static bool IsEmptyValueContent(JsValue? content)
        {
            JsValue? data = Js.And(content, () => Js.Get(content, "data"));
            bool noData = !Js.Truthy(data) || Js.OwnKeys(data).Count == 0;
            return noData && !Js.Truthy(Js.And(content, () => Js.Get(content, "na"))) && !Js.Truthy(Js.And(content, () => Js.Get(content, "noContent")));
        }
    }
}
