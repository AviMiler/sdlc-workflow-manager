// Dynamic list fields (port of parts of js/model/listTypes.js): the list types and table column kinds the side-list and component rules check, which rows count (visible, main content filled) and their display order, when a list field is complete (minRows, every counted row closed for status types), blocked (an open high risk) or filled, and when its "no content" mark is valid.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Rules
{
    /// <summary>One counted row: its id in value.entries, the row element and its data (`el.data || {}`).</summary>
    public sealed record ListRow(string Id, JsValue Element, JsValue Data);

    /// <summary>listTypes.complete / noContentValid / countedRows (in key order for counting; CountedRows in display order) / blocked / filled / isClosed.</summary>
    public static class ListRows
    {
        private sealed record RowType(string? Main, string? ClosedKey, JsValue? ClosedValue);

        private static readonly Dictionary<string, RowType> Types = new Dictionary<string, RowType>
        {
            ["list_table"] = new RowType(null, null, null),
            ["list_checklist"] = new RowType("label", "checked", JsBoolean.True),
            ["list_links"] = new RowType("url", null, null),
            ["list_text"] = new RowType("text", null, null),
            ["list_tasks"] = new RowType("title", "status", new JsString("done")),
            ["list_runbook"] = new RowType("step", "done", JsBoolean.True),
            ["list_kv"] = new RowType("key", null, null),
            ["list_risks"] = new RowType("description", "status", new JsString("closed"))
        };

        /// <summary>Members every JS object inherits; reading one of them as a table cell gives a function (a non-empty cell).</summary>
        private static readonly string[] ObjectPrototypeMembers =
        {
            "constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty", "__lookupGetter__", "__lookupSetter__", "isPrototypeOf", "propertyIsEnumerable",
            "toString", "valueOf", "__proto__", "toLocaleString"
        };

        /// <summary>TABLE_KINDS: the column kinds of a list_table.</summary>
        public static readonly string[] TableKinds = { "text", "number", "date", "select", "person", "link" };

        /// <summary>isList: one of the eight dynamic list types (own key of the registry, with JS key coercion).</summary>
        public static bool IsList(JsValue? type) => Types.ContainsKey(JsProps.Key(type));

        private static bool HasStatus(string type) => Types[type].ClosedKey is not null;

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        /// <summary>isEmptyCell (js/model/listTypes.js): an empty cell (null, blank text, a non-finite number, a link with neither url nor label); a boolean is never empty.</summary>
        public static bool IsEmptyCell(JsValue? v) => v switch
        {
            null => true,
            JsNull _ => true,
            JsString s => Js.Trim(s.Value).Length == 0,
            JsNumber n => double.IsNaN(n.Value) || double.IsInfinity(n.Value),
            JsObject _ or JsArray _ => !NonBlank(Js.Get(v, "url")) && !NonBlank(Js.Get(v, "label")),
            _ => false
        };

        private static JsValue? Cell(JsValue d, JsValue? columnId)
        {
            JsValue cells = Js.Or(Js.Get(d, "cells"), new JsObject())!;
            string key = JsProps.Key(columnId);
            if (cells is not JsObject o) throw new UncertainRuleException("table cells are not an object");
            if (o.Has(key)) return o.Get(key);
            if (ObjectPrototypeMembers.Contains(key)) throw new UncertainRuleException("column id names an inherited member");
            return null;
        }

        private static bool HasMain(string type, JsValue? cfg, JsValue? data)
        {
            JsValue d = Js.Or(data, new JsObject())!;
            RowType t = Types[type];
            if (t.Main is null)
            {
                JsValue? columnsValue = Js.Truthy(cfg) ? Js.Get(cfg, "columns") : null;
                IEnumerable<JsValue> columns = Js.ArrayOrEmpty(columnsValue, "cfg.columns").Items.Where(c => !Js.Truthy(Js.Get(c, "hidden"))).ToList();
                return columns.Any(c => !IsEmptyCell(Cell(d, Js.Get(c, "id"))));
            }
            return NonBlank(Js.Get(d, t.Main));
        }

        /// <summary>hasMain(type, cfg, data): the row's main content is non-empty, so the row counts (false for an unknown type).</summary>
        public static bool IsCounted(string type, JsValue? cfg, JsValue? data) => Types.ContainsKey(type) && HasMain(type, cfg, data);

        private static (string Type, JsValue Cfg, JsValue Entries) Parts(JsValue item)
        {
            JsValue? def = Js.Get(item, "def");
            JsValue? value = Js.Get(item, "value");
            JsValue? entries = Js.Truthy(value) ? Js.Get(value, "entries") : null;
            return (JsProps.Key(Js.Get(def, "type")), Js.Or(Js.Get(def, "config"), new JsObject())!, Js.Or(entries, new JsObject())!);
        }

        /// <summary>countedRows: the data of visible rows with main content (in key order).</summary>
        public static List<JsValue> CountedRowData(JsValue item)
        {
            var (type, cfg, entries) = Parts(item);
            var rows = new List<JsValue>();
            foreach (string id in Js.OwnKeys(entries))
            {
                JsValue? el = Js.Get(entries, id);
                if (!(el is JsObject || el is JsArray)) continue;
                if (Js.StrictEquals(Js.Get(el, "hidden"), JsBoolean.True)) continue;
                rows.Add(Js.Or(Js.Get(el, "data"), new JsObject())!);
            }
            if (!Types.ContainsKey(type)) return new List<JsValue>();
            return rows.Where(r => HasMain(type, cfg, r)).ToList();
        }

        /// <summary>countedRows with ids, in display order (rowsOf: a runbook by seq first, then order, then the element's `at`, then id).</summary>
        public static List<ListRow> CountedRows(JsValue item)
        {
            var (type, cfg, entries) = Parts(item);
            if (!Types.ContainsKey(type)) return new List<ListRow>();
            var rows = new List<ListRow>();
            foreach (string id in Js.OwnKeys(entries))
            {
                JsValue? el = Js.Get(entries, id);
                if (!(el is JsObject || el is JsArray)) continue;
                if (Js.StrictEquals(Js.Get(el, "hidden"), JsBoolean.True)) continue;
                JsValue data = Js.Or(Js.Get(el, "data"), new JsObject())!;
                if (HasMain(type, cfg, data)) rows.Add(new ListRow(id, el!, data));
            }
            double Seq(ListRow r) => Js.Get(r.Data, "seq") is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : double.PositiveInfinity;
            double Order(ListRow r) => Js.Get(r.Element, "order") is JsNumber n ? n.Value : 0;
            JsValue At(ListRow r) => Js.Or(Js.Get(r.Element, "at"), new JsString(""))!;
            int Compare(ListRow a, ListRow b)
            {
                int c = type == "list_runbook" ? JsCompare.Cmp(new JsNumber(Seq(a)), new JsNumber(Seq(b))) : 0;
                if (c == 0) c = JsCompare.Cmp(new JsNumber(Order(a)), new JsNumber(Order(b)));
                if (c == 0) c = JsCompare.Cmp(At(a), At(b));
                if (c == 0) c = string.CompareOrdinal(a.Id, b.Id) < 0 ? -1 : string.CompareOrdinal(a.Id, b.Id) > 0 ? 1 : 0;
                return c;
            }
            return rows.Select((r, i) => (r, i)).OrderBy(x => x.r, Comparer<ListRow>.Create(Compare)).ThenBy(x => x.i).Select(x => x.r).ToList();
        }

        /// <summary>blocked: a counted row blocks the field (list_risks: open and high).</summary>
        public static bool Blocked(JsValue item)
        {
            if (Parts(item).Type != "list_risks") return false;
            return CountedRowData(item).Any(d => Js.IsString(Js.Get(d, "status"), "open") && Js.IsString(Js.Get(d, "severity"), "high"));
        }

        /// <summary>filled: any row is counted.</summary>
        public static bool Filled(JsValue item) => CountedRowData(item).Count > 0;

        /// <summary>isClosed: the row is closed (checked / done / closed); false for types without a row status.</summary>
        public static bool IsClosedRow(JsValue? type, JsValue? data)
        {
            string t = JsProps.Key(type);
            return Types.ContainsKey(t) && HasStatus(t) && IsClosed(t, Js.Or(data, new JsObject())!);
        }

        private static bool IsClosed(string type, JsValue data)
        {
            RowType t = Types[type];
            return t.ClosedKey is not null && Js.StrictEquals(Js.Get(Js.Or(data, new JsObject()), t.ClosedKey), t.ClosedValue);
        }

        /// <summary>noContentValid: allowed by the config, a reason given, and no counted row.</summary>
        public static bool NoContentValid(JsValue item)
        {
            JsValue? value = Js.Get(item, "value");
            JsValue? nc = Js.Truthy(value) ? Js.Get(value, "noContent") : value;
            if (!Js.StrictEquals(Js.Get(Parts(item).Cfg, "allowNoContent"), JsBoolean.True) || !Js.Truthy(nc) || !NonBlank(Js.Get(nc, "reason"))) return false;
            return CountedRowData(item).Count == 0;
        }

        /// <summary>complete: counted rows &gt;= minRows (an integer &gt;= 1, else 1) and, for status types, every counted row closed.</summary>
        public static bool Complete(JsValue item)
        {
            var (type, cfg, _) = Parts(item);
            List<JsValue> rows = CountedRowData(item);
            JsValue? minRows = Js.Get(cfg, "minRows");
            double min = minRows is JsNumber n && n.Value >= 1 && System.Math.Floor(n.Value) == n.Value && !double.IsInfinity(n.Value) ? n.Value : 1;
            return rows.Count >= min && (!HasStatus(type) || rows.All(r => IsClosed(type, r)));
        }
    }
}
