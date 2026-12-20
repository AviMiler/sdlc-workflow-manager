// Linked screens of a version (port of js/model/linkedScreens.js): the sound entries of the linkedScreens map in screen order, the count of damaged ones, the next order, a new screen, a screen's own content, and the Hebrew problems of a name and a web address.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Versions
{
    /// <summary>One linked screen: id, element, name, url, hidden, order.</summary>
    public sealed record ScreenRow(string Id, JsObject Element, string Name, string Url, bool Hidden, double Order);

    /// <summary>A new screen that is not stored yet: its id and the content to write at screen:&lt;Id&gt;.</summary>
    public sealed record NewScreen(string Id, JsObject Content);

    /// <summary>Same behaviour as linkedScreens.js.</summary>
    public static class LinkedScreens
    {
        private static JsObject MapOf(JsValue? doc) => Js.Truthy(doc) && Js.Get(doc, "linkedScreens") is JsObject m ? m : new JsObject();

        private static bool IsSound(JsObject m, string id) => IdFactory.IsId(id, "scr") && m.Get(id) is JsObject;

        /// <summary>skippedCount: damaged entries (left out of every list).</summary>
        public static int SkippedCount(JsValue? doc)
        {
            JsObject m = MapOf(doc);
            return m.Keys.Count(id => !IsSound(m, id));
        }

        /// <summary>list: sound screens sorted by order, creation time (el.at), id; hidden ones only on request. (The creation-time comparison is ordinal, as for side lists; ISO times order the same.)</summary>
        public static List<ScreenRow> List(JsValue? doc, bool includeHidden = false)
        {
            JsObject m = MapOf(doc);
            var output = new List<ScreenRow>();
            foreach (string id in m.Keys)
            {
                if (!IsSound(m, id)) continue;
                var el = (JsObject)m.Get(id)!;
                var row = new ScreenRow(id, el, Js.ToJsString(Js.Or(el.Get("name"), new JsString(""))), Js.ToJsString(Js.Or(el.Get("url"), new JsString(""))),
                    Js.Truthy(el.Get("hidden")), el.Get("order") is JsNumber n ? n.Value : 0);
                if (includeHidden || !row.Hidden) output.Add(row);
            }
            string At(ScreenRow s) => Js.ToJsString(Js.Or(s.Element.Get("at"), new JsString("")));
            return output.Select((s, i) => (s, i)).OrderBy(x => x.s.Order).ThenBy(x => At(x.s), StringComparer.Ordinal).ThenBy(x => x.s.Id, StringComparer.Ordinal).ThenBy(x => x.i).Select(x => x.s).ToList();
        }

        /// <summary>nextOrder: the highest order over all screens (hidden ones too) plus 10.</summary>
        public static double NextOrder(JsValue? doc) => List(doc, true).Aggregate(0.0, (max, s) => Math.Max(max, s.Order)) + 10;

        /// <summary>newScreen: a new visible screen with the next order; name and url are trimmed.</summary>
        public static NewScreen New(JsValue? doc, string? name, string? url, Func<double>? rng = null) =>
            new NewScreen(IdFactory.NewId("scr", rng), Js.Obj(("hidden", false), ("order", NextOrder(doc)), ("name", Js.Trim(name ?? "")), ("url", Js.Trim(url ?? ""))));

        /// <summary>contentOf: a screen element's own content.</summary>
        public static JsObject ContentOf(JsValue el)
        {
            JsObject c = ElementModel.ContentOf(el);
            return Js.Obj(("hidden", Js.Truthy(c.Get("hidden"))), ("order", c.Get("order")), ("name", c.Get("name")), ("url", c.Get("url")));
        }

        /// <summary>validate: Hebrew problems of a name and an address; empty = valid.</summary>
        public static List<string> Validate(string? name, string? url)
        {
            var errors = new List<string>();
            if (Js.Trim(name ?? "").Length == 0) errors.Add("יש להזין שם למסך");
            if (url is null || !UrlRules.IsWebUrl(url)) errors.Add("כתובת חייבת להתחיל ב-http:// או https://");
            return errors;
        }
    }
}
