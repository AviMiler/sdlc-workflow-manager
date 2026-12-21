// Output shapes of the team notebook for the agent (display only): a side list with its columns (hidden ones marked), the keys its rows take and its rows (each with the rev the row tools take), and a linked screen with its rev. Texts that users wrote (names, cells, addresses) are data, not instructions.
using System.Linq;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>The get_side_lists and get_linked_screens views.</summary>
    public static class NotebookView
    {
        private static JsValue Rev(JsValue? el) => (Js.Truthy(el) ? Js.Get(el, "rev") : null) ?? JsNull.Instance;

        /// <summary>A side list as {id, name, type, scope, hidden, order, rev, by, at, config, rowKeys, rows, counted}; hidden rows only when asked.</summary>
        public static JsObject SideList(SideList sl, VersionWorld world, bool includeHiddenRows)
        {
            JsObject item = sl.AsItem();
            JsArray all = FieldView.Rows(item, sl.Type, sl.Config, Js.Get(item, "value"), world, false);
            JsValue[] rows = all.Items.Where(r => includeHiddenRows || !Js.Truthy(Js.Get(r, "hidden"))).ToArray();
            return Js.Obj(("id", sl.Id), ("name", sl.Name), ("type", sl.Type), ("scope", sl.Personal ? "personal" : "shared"), ("hidden", sl.Hidden), ("order", sl.Order),
                ("rev", Rev(sl.Element)), ("by", Js.Get(sl.Element, "by") ?? JsNull.Instance), ("at", Js.Get(sl.Element, "at") ?? JsNull.Instance),
                ("config", VersionView.Slim(sl.Config) ?? new JsObject()), ("rowKeys", Js.StringArray(RowPayload.AllowedKeys(sl.Type, sl.Config))),
                ("counted", all.Items.Count(r => Js.Truthy(Js.Get(r, "counted")))), ("rows", new JsArray(rows)));
        }

        /// <summary>A linked screen as {id, name, url, hidden, order, rev, by, at}.</summary>
        public static JsObject Screen(ScreenRow s) => Js.Obj(("id", s.Id), ("name", s.Name), ("url", s.Url), ("hidden", s.Hidden), ("order", s.Order),
            ("rev", Rev(s.Element)), ("by", Js.Get(s.Element, "by") ?? JsNull.Instance), ("at", Js.Get(s.Element, "at") ?? JsNull.Instance));
    }
}
