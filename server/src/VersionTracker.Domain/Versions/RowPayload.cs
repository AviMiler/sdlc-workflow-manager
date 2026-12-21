// The payload of a list row (what an agent sends instead of the row's cell widgets): the keys of the list type's columns (a table: `cells` by column id), checked the way the cell widgets constrain them (a real date, an active and visible user, an option that exists and is not hidden, a whole `seq`). The result is the list of single-cell edits ListRowOps.EditRow applies one by one, like the page does.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Versions
{
    /// <summary>One cell edit (Key = a column key; for a table, the column id).</summary>
    public sealed record RowEdit(string Key, JsValue? Value);

    /// <summary>The edits of a row payload, its problems and non-blocking warnings.</summary>
    public sealed record RowEdits(IReadOnlyList<RowEdit> Edits, IReadOnlyList<PayloadProblem> Problems, IReadOnlyList<string> Warnings);

    /// <summary>Row payload rules.</summary>
    public static class RowPayload
    {
        /// <summary>The keys a row payload may hold: the type's column keys, or "cells" for a table.</summary>
        public static List<string> AllowedKeys(string type, JsValue? cfg) =>
            type == "list_table" ? new List<string> { "cells" } : ListText.ColumnsFor(type, cfg).Select(c => c.Key).ToList();

        /// <summary>
        /// Checks the payload of a row of the given list type. current = the row's data now (an option or person already there stays acceptable; null for a new row).
        /// A null value clears a cell. An unknown or hidden column, or a hidden option nobody chose, is a problem.
        /// </summary>
        public static RowEdits EditsFor(string type, JsValue? cfg, JsObject input, JsValue? current, UserDirectory users)
        {
            var edits = new List<RowEdit>();
            var problems = new List<PayloadProblem>();
            var warnings = new List<string>();
            if (!ListRowTypes.Contains(type)) return new RowEdits(edits, new[] { new PayloadProblem("", "type " + type + " is not a list") }, warnings);
            if (input.Count == 0) problems.Add(new PayloadProblem("", "data needs at least one key: " + string.Join(", ", AllowedKeys(type, cfg))));
            List<ListColumn> columns = ListText.ColumnsFor(type, cfg);
            if (type == "list_table")
            {
                foreach (string key in input.Keys)
                {
                    if (key != "cells") { problems.Add(new PayloadProblem(key, "a table row takes only `cells` (an object of column id -> value)")); continue; }
                    if (input.Get(key) is not JsObject cells) { problems.Add(new PayloadProblem("cells", "must be an object of column id -> value")); continue; }
                    foreach (string id in cells.Keys) CheckCell(columns.FirstOrDefault(c => c.Key == id), id, cells.Get(id)!, CellNow(current, id), users, "cells." + id, edits, problems, warnings, columns.Select(c => c.Key));
                }
            }
            else
            {
                foreach (string key in input.Keys) CheckCell(columns.FirstOrDefault(c => c.Key == key), key, input.Get(key)!, current is null ? null : Js.Get(current, key), users, key, edits, problems, warnings, columns.Select(c => c.Key));
            }
            return new RowEdits(edits, problems, warnings);
        }

        private static JsValue? CellNow(JsValue? current, string id) => current is JsObject o && o.Get("cells") is JsObject cells ? cells.Get(id) : null;

        private static readonly string[] ListRowTypes = { "list_table", "list_checklist", "list_links", "list_text", "list_tasks", "list_runbook", "list_kv", "list_risks" };

        private static List<string> OfferedIds(ListColumn c, JsValue? chosen)
        {
            if (c.Kind == "enum") return JsProps.Items(c.Options).Select(o => Js.ToJsString(Js.Get(o, "id"))).ToList();
            return ValuePayload.OfferedOptionIds(c.Options, chosen is JsString s ? new[] { s.Value } : new string[0]);
        }

        private static void CheckCell(ListColumn? c, string key, JsValue v, JsValue? chosen, UserDirectory users, string at, List<RowEdit> edits, List<PayloadProblem> problems, List<string> warnings, IEnumerable<string> known)
        {
            if (c is null) { problems.Add(new PayloadProblem(at, "no such column (columns: " + string.Join(", ", known) + "; a hidden column cannot be written)")); return; }
            if (v is JsNull)
            {
                if (c.Kind == "bool" || c.Kind == "enum") problems.Add(new PayloadProblem(at, "cannot be cleared"));
                else edits.Add(new RowEdit(key, c.Kind == "text" || c.Kind == "url" ? new JsString("") : JsNull.Instance));
                return;
            }
            string? problem = null;
            switch (c.Kind)
            {
                case "text":
                case "url":
                    if (v is not JsString) problem = "must be a string";
                    else if (c.Kind == "url" && Js.Trim(((JsString)v).Value).Length > 0 && !UrlRules.IsWebUrl(((JsString)v).Value)) warnings.Add(at + ": not an http/https web address, so the page shows it as plain text, not a link");
                    break;
                case "number":
                    if (v is not JsNumber n || double.IsNaN(n.Value) || double.IsInfinity(n.Value)) problem = "must be a finite number";
                    else if (key == "seq" && System.Math.Floor(n.Value) != n.Value) problem = "must be a whole number";
                    break;
                case "date": problem = v is JsString d && ValuePayload.IsDate(d.Value) ? null : "must be a real date written YYYY-MM-DD"; break;
                case "datetime": problem = v is JsString dt && ValuePayload.IsLocalDateTime(dt.Value) ? null : "must be a local date and time written YYYY-MM-DDTHH:mm (no time zone)"; break;
                case "bool": problem = v is JsBoolean ? null : "must be true or false"; break;
                case "person":
                    if (v is not JsString uid) problem = "must be a user id";
                    else if (users.Find(uid.Value) is not UserFact u) problem = "no such user '" + uid.Value + "'";
                    else if (!Js.IsString(chosen, uid.Value) && (u.Hidden || !u.Active)) problem = "user '" + uid.Value + "' is not an active, visible user";
                    break;
                case "enum":
                case "select":
                {
                    List<string> ok = OfferedIds(c, chosen);
                    problem = v is JsString id && ok.Contains(id.Value) ? null : "must be one of the option ids: " + string.Join(", ", ok);
                    break;
                }
                case "link":
                    if (v is not JsObject link || link.Keys.Any(k => k != "url" && k != "label") || link.Keys.Any(k => link.Get(k) is not JsString)) problem = "must be an object {url, label} of strings";
                    else if (link.Get("url") is JsString lu && Js.Trim(lu.Value).Length > 0 && !UrlRules.IsWebUrl(lu.Value)) warnings.Add(at + ": the url is not an http/https web address, so the page shows it as plain text, not a link");
                    break;
                default: problem = "unsupported column kind " + c.Kind; break;
            }
            if (problem is not null) problems.Add(new PayloadProblem(at, problem)); else edits.Add(new RowEdit(key, v));
        }
    }
}
