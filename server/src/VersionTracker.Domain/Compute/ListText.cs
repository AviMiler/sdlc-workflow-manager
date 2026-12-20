// List rows as text (port of columnsFor / cellText / rowText / csvValue / rowTitle / openTasksFor in js/model/listTypes.js): the CSV line of a row, the text of a list field the dashboard search reads, the short title of a row, and the open list_tasks rows assigned to a user ("my tasks").
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Compute
{
    /// <summary>A row column: key (a column id for list_table), label, kind, options (select / enum), main.</summary>
    public sealed record ListColumn(string Key, JsValue? Label, string Kind, JsValue? Options, bool Main, bool Table);

    /// <summary>An open task row: {rowId, title, dueDate}.</summary>
    public sealed record OpenTask(string RowId, string Title, string? DueDate);

    /// <summary>Same behaviour as the listTypes.js text helpers. userName: the person-cell text (null = the id as is, as without a ctx).</summary>
    public static class ListText
    {
        private const int TitleLimit = 40;
        private const string EmptyRowText = "(שורה ריקה)";

        private static JsArray Opts(params (string Id, string Label)[] o) => new JsArray(o.Select(x => (JsValue)Js.Obj(("id", x.Id), ("label", x.Label))));

        private static readonly JsArray TaskStatus = Opts(("open", "פתוחה"), ("in_progress", "בתהליך"), ("done", "בוצעה"));
        private static readonly JsArray Severity = Opts(("low", "נמוכה"), ("medium", "בינונית"), ("high", "גבוהה"));
        private static readonly JsArray RiskStatus = Opts(("open", "פתוח"), ("closed", "סגור"));

        private static ListColumn Col(string key, string label, string kind, bool main = false, JsArray? options = null) => new ListColumn(key, new JsString(label), kind, options, main, false);

        private static bool NonBlank(JsValue? s) => s is JsString str && Js.Trim(str.Value).Length > 0;

        /// <summary>columnsFor: from config.columns for list_table (hidden ones only on request), fixed per type otherwise.</summary>
        public static List<ListColumn> ColumnsFor(string type, JsValue? cfg, bool includeHidden = false)
        {
            switch (type)
            {
                case "list_table":
                    JsValue? cols = Js.Truthy(cfg) ? Js.Get(cfg, "columns") : null;
                    return Js.ArrayOrEmpty(cols, "cfg.columns").Items.Where(c => includeHidden || !Js.Truthy(Js.Get(c, "hidden")))
                        .Select(c => new ListColumn(JsProps.Key(Js.Get(c, "id")), Js.Get(c, "label"), JsProps.Key(Js.Get(c, "kind")),
                            Js.IsString(Js.Get(c, "kind"), "select") ? Js.Or(Js.Get(c, "options"), new JsArray()) : null, false, true)).ToList();
                case "list_checklist": return new List<ListColumn> { Col("checked", "בוצע", "bool"), Col("label", "פריט", "text", true) };
                case "list_links": return new List<ListColumn> { Col("url", "קישור", "url", true), Col("label", "תיאור", "text") };
                case "list_text": return new List<ListColumn> { Col("text", "טקסט", "text", true) };
                case "list_tasks": return new List<ListColumn> { Col("title", "משימה", "text", true), Col("assignee", "אחראי", "person"), Col("dueDate", "יעד", "date"), Col("status", "סטטוס", "enum", false, TaskStatus) };
                case "list_runbook":
                    return new List<ListColumn> { Col("seq", "מס׳", "number"), Col("step", "צעד", "text", true), Col("performer", "מבצע", "person"), Col("plannedTime", "מתוכנן", "datetime"),
                        Col("actualTime", "בפועל", "datetime"), Col("done", "בוצע", "bool"), Col("rollback", "Rollback", "text") };
                case "list_kv": return new List<ListColumn> { Col("key", "מפתח", "text", true), Col("value", "ערך", "text") };
                case "list_risks": return new List<ListColumn> { Col("description", "תיאור", "text", true), Col("severity", "חומרה", "enum", false, Severity), Col("owner", "בעלים", "person"), Col("status", "סטטוס", "enum", false, RiskStatus) };
                default: return new List<ListColumn>();
            }
        }

        /// <summary>Column.get: `(d.cells || {})[id]` for a table column, `d[key]` otherwise.</summary>
        public static JsValue? CellOf(ListColumn c, JsValue data) => c.Table ? JsProps.Get(Js.Or(Js.Get(data, "cells"), new JsObject()), new JsString(c.Key)) : JsProps.Get(data, new JsString(c.Key));

        private static bool IsEmptyCell(JsValue? v) => v switch
        {
            null => true,
            JsNull _ => true,
            JsString s => Js.Trim(s.Value).Length == 0,
            JsNumber n => double.IsNaN(n.Value) || double.IsInfinity(n.Value),
            JsObject _ or JsArray _ => !NonBlank(Js.Get(v, "url")) && !NonBlank(Js.Get(v, "label")),
            _ => false
        };

        private static string DateTimeText(JsValue? s)
        {
            string t = Js.ToJsString(s);
            int at = t.IndexOf('T');
            return at < 0 ? t : t.Substring(0, at) + " " + t.Substring(at + 1);
        }

        private static string OptionLabel(JsValue? options, JsValue? id)
        {
            JsValue? o = Js.ArrayOrEmpty(options, "options").Items.FirstOrDefault(x => Js.StrictEquals(Js.Get(x, "id"), id));
            return Js.ToJsString(o is not null ? Js.Get(o, "label") : id);
        }

        /// <summary>cellText: the cell as display text ('' when empty).</summary>
        public static string CellText(ListColumn c, JsValue? v, Func<JsValue?, string>? userName)
        {
            if (c.Kind == "bool") return Js.StrictEquals(v, JsBoolean.True) ? "☑" : "☐";
            if (IsEmptyCell(v)) return "";
            switch (c.Kind)
            {
                case "person": return userName is not null ? userName(v) : Js.ToJsString(v);
                case "select":
                case "enum": return OptionLabel(c.Options, v);
                case "datetime": return DateTimeText(v);
                case "link":
                    JsValue? label = Js.Get(v, "label"), url = Js.Get(v, "url");
                    return NonBlank(label) ? (NonBlank(url) ? Js.ToJsString(label) + " — " + Js.ToJsString(url) : Js.ToJsString(label)) : Js.ToJsString(url);
                default: return Js.Trim(Js.ToJsString(v));
            }
        }

        private static string Str(JsValue data, string key) => Js.Trim(Js.ToJsString(Js.Or(Js.Get(data, key), new JsString(""))));

        private static string Paren(IEnumerable<string> list)
        {
            string s = string.Join(", ", list.Where(x => x != ""));
            return s.Length > 0 ? " (" + s + ")" : "";
        }

        /// <summary>rowText: the row as one CSV line.</summary>
        public static string RowText(string type, JsValue? cfg, JsValue data, Func<JsValue?, string>? userName)
        {
            List<ListColumn> cols = ColumnsFor(type, cfg);
            string Text(string key)
            {
                ListColumn? c = cols.FirstOrDefault(x => x.Key == key);
                return c is null ? "" : CellText(c, Js.Get(data, key), userName);
            }
            switch (type)
            {
                case "list_table":
                    return string.Join("; ", cols.Select(c => (Label: Js.ToJsString(c.Label), Text: CellText(c, CellOf(c, data), userName))).Where(x => x.Text != "").Select(x => x.Label + "=" + x.Text));
                case "list_checklist": return (Js.StrictEquals(Js.Get(data, "checked"), JsBoolean.True) ? "[x] " : "[ ] ") + Str(data, "label");
                case "list_links": return NonBlank(Js.Get(data, "label")) ? Js.Trim(((JsString)Js.Get(data, "label")!).Value) + " — " + Str(data, "url") : Str(data, "url");
                case "list_text": return Str(data, "text");
                case "list_tasks":
                {
                    JsValue? st = Js.Get(data, "status");
                    return (Js.IsString(st, "done") ? "[x] " : Js.IsString(st, "in_progress") ? "[ב] " : "[ ] ") + Str(data, "title") + Paren(new[] { Text("assignee"), Text("dueDate") });
                }
                case "list_runbook":
                {
                    JsValue? seq = Js.Get(data, "seq");
                    JsValue? a = Js.Get(data, "plannedTime"), b = Js.Get(data, "actualTime");
                    string when = Js.Truthy(a) || Js.Truthy(b) ? (Js.Truthy(a) ? DateTimeText(a) : "") + "→" + (Js.Truthy(b) ? DateTimeText(b) : "") : "";
                    return (seq is JsNumber ? Js.ToJsString(seq) + ". " : "") + Str(data, "step") + Paren(new[] { Text("performer"), when }) +
                        (Js.StrictEquals(Js.Get(data, "done"), JsBoolean.True) ? " [x]" : " [ ]") + (NonBlank(Js.Get(data, "rollback")) ? " rollback: " + Js.Trim(((JsString)Js.Get(data, "rollback")!).Value) : "");
                }
                case "list_kv": return Str(data, "key") + ": " + Str(data, "value");
                case "list_risks": return "[" + Text("status") + "] " + Text("severity") + " — " + Str(data, "description") + Paren(new[] { Text("owner") });
                default: return "";
            }
        }

        private static (string Type, JsValue Cfg) Parts(JsValue item)
        {
            JsValue? def = Js.Get(item, "def");
            return (JsProps.Key(Js.Get(def, "type")), Js.Or(Js.Get(def, "config"), new JsObject())!);
        }

        /// <summary>csvValue: the counted rows, one text line each, joined with "\n".</summary>
        public static string CsvValue(JsValue item, Func<JsValue?, string>? userName)
        {
            var (type, cfg) = Parts(item);
            return string.Join("\n", ListRows.CountedRows(item).Select(r => RowText(type, cfg, r.Data, userName)));
        }

        /// <summary>rowTitle: the short name of a row (the first non-empty table cell, else the main column), "(שורה ריקה)" when empty, cut at 40 characters with "…".</summary>
        public static string RowTitle(JsValue item, string rowId, Func<JsValue?, string>? userName)
        {
            var (type, cfg) = Parts(item);
            JsValue? value = Js.Get(item, "value");
            JsValue entries = Js.Or(Js.And(value, () => Js.Get(value, "entries")), new JsObject())!;
            JsValue? el = JsProps.Get(entries, new JsString(rowId));
            if (!Js.Truthy(el)) return rowId;
            JsValue data = Js.Or(Js.Get(el, "data"), new JsObject())!;
            List<ListColumn> cols = ColumnsFor(type, cfg, true);
            ListColumn? c = type == "list_table" ? cols.FirstOrDefault(x => !IsEmptyCell(CellOf(x, data))) : cols.FirstOrDefault(x => x.Main);
            string s = c is not null ? CellText(c, CellOf(c, data), userName) : "";
            if (s.Length == 0) return EmptyRowText;
            return s.Length > TitleLimit ? s.Substring(0, TitleLimit) + "…" : s;
        }

        /// <summary>openTasksFor: counted, not-done rows of a list_tasks field assigned to the user, in display order.</summary>
        public static List<OpenTask> OpenTasksFor(JsValue item, string? userId, Func<JsValue?, string>? userName = null)
        {
            if (!Js.IsString(Js.Get(Js.Get(item, "def"), "type"), "list_tasks") || string.IsNullOrEmpty(userId)) return new List<OpenTask>();
            return ListRows.CountedRows(item)
                .Where(r => Js.IsString(Js.Get(r.Data, "assignee"), userId!) && !Js.IsString(Js.Get(r.Data, "status"), "done"))
                .Select(r => new OpenTask(r.Id, RowTitle(item, r.Id, userName), NonBlank(Js.Get(r.Data, "dueDate")) ? ((JsString)Js.Get(r.Data, "dueDate")!).Value : null)).ToList();
        }
    }
}
