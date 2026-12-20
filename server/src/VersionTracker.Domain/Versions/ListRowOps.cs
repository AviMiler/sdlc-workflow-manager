// Writing the rows of a dynamic list field (port of newRow, editRow, rowContent, nextOrder and localNow in js/model/listTypes.js, with the column setters of columnsFor): a blank row at the end, one cell edited at a time (a table cell by column id; a runbook step ticked done gets the local time as its actual time), a row's editable content, and the local clock text.
using System;
using System.Globalization;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Versions
{
    /// <summary>A blank row to write to item:&lt;id&gt;.value.entries.&lt;Id&gt;.</summary>
    public sealed record NewRowResult(string Id, JsObject Content);

    /// <summary>Row writing.</summary>
    public static class ListRowOps
    {
        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        private static bool IsEmptyCell(JsValue? v) => v switch
        {
            null => true,
            JsNull _ => true,
            JsString s => Js.Trim(s.Value).Length == 0,
            JsNumber n => double.IsNaN(n.Value) || double.IsInfinity(n.Value),
            JsObject _ or JsArray _ => !NonBlank(Js.Get(v, "url")) && !NonBlank(Js.Get(v, "label")),
            _ => false
        };

        /// <summary>nextOrder: the largest order over all rows (hidden included) plus 10; 10 for the first row.</summary>
        public static double NextOrder(JsValue? entries)
        {
            double max = 0;
            JsValue source = Js.Or(entries, new JsObject())!;
            foreach (string k in Js.OwnKeys(source))
            {
                JsValue? e = Js.Get(source, k);
                if (Js.Truthy(e) && Js.Get(e, "order") is JsNumber n && n.Value > max) max = n.Value;
            }
            return max + 10;
        }

        private static double MaxSeq(JsValue? entries)
        {
            double max = 0;
            JsValue source = Js.Or(entries, new JsObject())!;
            foreach (string k in Js.OwnKeys(source))
            {
                JsValue? e = Js.Get(source, k);
                JsValue? data = Js.Truthy(e) ? Js.Get(e, "data") : null;
                if (Js.Truthy(data) && Js.Get(data, "seq") is JsNumber s && !double.IsNaN(s.Value) && !double.IsInfinity(s.Value) && s.Value > max) max = s.Value;
            }
            return max;
        }

        private static JsObject BlankData(string type, JsValue? entries) => type switch
        {
            "list_table" => Js.Obj(("cells", new JsObject())),
            "list_checklist" => Js.Obj(("label", ""), ("checked", false)),
            "list_links" => Js.Obj(("url", ""), ("label", "")),
            "list_text" => Js.Obj(("text", "")),
            "list_tasks" => Js.Obj(("title", ""), ("assignee", JsNull.Instance), ("dueDate", JsNull.Instance), ("status", "open")),
            "list_runbook" => Js.Obj(("seq", MaxSeq(entries) + 1), ("step", ""), ("performer", JsNull.Instance), ("plannedTime", JsNull.Instance), ("actualTime", JsNull.Instance), ("done", false), ("rollback", "")),
            "list_kv" => Js.Obj(("key", ""), ("value", "")),
            "list_risks" => Js.Obj(("description", ""), ("severity", "medium"), ("owner", JsNull.Instance), ("status", "open")),
            _ => throw new JsTypeError("Cannot read properties of undefined (reading 'newData')")
        };

        /// <summary>newRow: a fresh row id and its blank content (not hidden, order after every row, blank data).</summary>
        public static NewRowResult NewRow(string type, JsValue? cfg, JsValue? entries, Func<double>? rng = null) =>
            new NewRowResult(IdFactory.NewId("row", rng), Js.Obj(("hidden", false), ("order", NextOrder(entries)), ("data", BlankData(type, entries))));

        /// <summary>rowContent: the editable content of a row element (what a whole-row write sends).</summary>
        public static JsObject RowContent(JsValue el)
        {
            JsValue? data = Js.Get(el, "data");
            return Js.Obj(("hidden", Js.StrictEquals(Js.Get(el, "hidden"), JsBoolean.True)), ("order", Js.Get(el, "order") is JsNumber n ? n : new JsNumber(0)), ("data", Js.DeepClone(Js.Or(data, new JsObject()))));
        }

        /// <summary>The column's setter: a fixed column writes data[key]; a table column writes data.cells[id] (an empty cell is removed).</summary>
        private static JsObject SetCell(ListColumn c, JsValue data, JsValue? value)
        {
            var next = new JsObject();
            Js.AssignInto(next, data);
            if (!c.Table)
            {
                next.Set(c.Key, value ?? JsNull.Instance);
                return next;
            }
            var cells = new JsObject();
            Js.AssignInto(cells, Js.Get(data, "cells"));
            if (IsEmptyCell(value)) cells.Remove(c.Key); else cells.Set(c.Key, value);
            next.Set("cells", cells);
            return next;
        }

        /// <summary>editRow: the row data after one cell is edited (key = a column id for a table). A runbook step set done without an actual time gets nowLocal.</summary>
        public static JsObject EditRow(string type, JsValue? cfg, JsValue data, string key, JsValue? value, string nowLocal)
        {
            ListColumn? c = ListText.ColumnsFor(type, cfg, true).FirstOrDefault(x => x.Key == key);
            JsObject next;
            if (c is not null) next = SetCell(c, data, value);
            else
            {
                next = new JsObject();
                Js.AssignInto(next, data);
                next.Set(key, value ?? JsNull.Instance);
            }
            if (type == "list_runbook" && key == "done" && Js.StrictEquals(value, JsBoolean.True) && !NonBlank(next.Get("actualTime")))
                next.Set("actualTime", nowLocal);
            return next;
        }

        /// <summary>localNow: the local "YYYY-MM-DDTHH:mm" of an ISO instant (the value format of a datetime-local input), in the given zone (default: this machine's).</summary>
        public static string LocalNow(string iso, TimeZoneInfo? zone = null)
        {
            DateTime utc = DateTime.Parse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);
            DateTime local = TimeZoneInfo.ConvertTimeFromUtc(utc, zone ?? TimeZoneInfo.Local);
            return local.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture);
        }
    }
}
