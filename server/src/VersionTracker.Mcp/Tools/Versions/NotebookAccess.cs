// What the notebook tools (side lists, their rows, linked screens; docs/MCP_STAGE5_PLAN.md) do before a change: find a list or screen the way the notebook shows it (a personal list of another user does not exist for the caller; a damaged entry does not exist), refuse rows on a hidden list as the page does (its card is disabled), turn the agent's column input into list_table columns with ids, and report problems the page would refuse (its Hebrew texts) as 'invalid'.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>Shared steps of the notebook tools.</summary>
    public static class NotebookAccess
    {
        /// <summary>The dirty path of a side list.</summary>
        public static string ListPath(string listId) => "sidelist:" + listId;

        /// <summary>The dirty path of a row of a side list.</summary>
        public static string RowPath(string listId, string rowId) => "sidelist:" + listId + ".entries." + rowId;

        /// <summary>The list as the caller's notebook shows it (hidden ones included); not-found for an unknown, damaged or another user's personal list.</summary>
        public static SideList FindList(JsObject doc, string listId, string viewer) =>
            SideLists.List(doc, includeHidden: true, viewer: viewer).FirstOrDefault(s => s.Id == listId)
            ?? throw ToolFailure.NotFound("No side list " + listId + " in this version that you can use (get_side_lists lists them; another user's personal list is not available to you)");

        /// <summary>FindList, and the list must not be hidden: the page disables a hidden list, so rows are neither added nor changed until it is restored.</summary>
        public static SideList FindActiveList(JsObject doc, string listId, string viewer)
        {
            SideList list = FindList(doc, listId, viewer);
            if (list.Hidden) throw ToolFailure.Invalid("The side list " + listId + " is hidden; restore it first with set_side_list_hidden (the page does not let you change a hidden list's rows).");
            return list;
        }

        /// <summary>The screen (hidden ones included); not-found for an unknown or damaged one.</summary>
        public static ScreenRow FindScreen(JsObject doc, string screenId) =>
            LinkedScreens.List(doc, true).FirstOrDefault(s => s.Id == screenId)
            ?? throw ToolFailure.NotFound("No linked screen " + screenId + " in this version (get_linked_screens lists them)");

        /// <summary>The page's problems of a list as an 'invalid' failure (nothing is written).</summary>
        public static void RequireValid(IReadOnlyList<string> problems, string what)
        {
            if (problems.Count == 0) return;
            throw ToolFailure.Invalid("The " + what + " is not valid; nothing was written: " + string.Join(" · ", problems),
                Js.Obj(("problems", new JsArray(problems.Select(p => (JsValue)Js.Obj(("code", "notebook"), ("message", p)))))));
        }

        private static readonly string[] ColumnKeys = { "id", "label", "kind", "hidden", "options" };
        private static readonly string[] OptionKeys = { "id", "label", "hidden" };

        private static void OnlyKeys(JsObject o, string[] allowed, string what)
        {
            foreach (string k in o.Keys) if (!allowed.Contains(k)) throw ToolFailure.Invalid(what + " has an unknown key '" + k + "' (allowed: " + string.Join(", ", allowed) + ")");
        }

        private static string? OptionalId(JsObject o, string prefix, string what)
        {
            if (!o.Has("id") || o.Get("id") is JsNull) return null;
            return o.Get("id") is JsString s && IdFactory.IsId(s.Value, prefix) ? s.Value : throw ToolFailure.Invalid(what + ": 'id' must be an id like " + prefix + "_xxxxxxxx");
        }

        /// <summary>
        /// The columns of a list_table from agent input: [{id?, label, kind, hidden?, options?: [{id?, label, hidden?}]}]. A column or option without an id gets a new one; a given id must have the right shape and appear once.
        /// The result is raw (not yet cleaned): pass it through SideListOps.ConfigFor.
        /// </summary>
        public static JsArray Columns(JsArray input, Func<double> rng)
        {
            var output = new JsArray();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsValue x in input.Items)
            {
                if (x is not JsObject c) throw ToolFailure.Invalid("each column must be an object {label, kind, id?, hidden?, options?}");
                OnlyKeys(c, ColumnKeys, "a column");
                string id = OptionalId(c, "col", "a column") ?? IdFactory.NewId("col", rng);
                if (!seen.Add(id)) throw ToolFailure.Invalid("the column id " + id + " appears twice");
                string? kind = Js.AsString(c.Get("kind"));
                var column = Js.Obj(("id", id), ("label", Js.ToJsString(Js.Or(c.Get("label"), new JsString("")))), ("kind", kind is null ? null : new JsString(kind)));
                if (c.Get("hidden") is JsBoolean { Value: true }) column.Set("hidden", true);
                else if (c.Has("hidden") && c.Get("hidden") is not JsBoolean && c.Get("hidden") is not JsNull) throw ToolFailure.Invalid("a column's 'hidden' must be true or false");
                if (c.Get("options") is JsValue options && options is not JsNull)
                {
                    if (kind != "select") throw ToolFailure.Invalid("only a select column has options (column " + id + " is " + (kind ?? "without a kind") + ")");
                    column.Set("options", Options(options, rng));
                }
                else if (kind == "select") column.Set("options", new JsArray());
                output.Add(column);
            }
            return output;
        }

        internal static JsArray Options(JsValue input, Func<double> rng)
        {
            if (input is not JsArray list) throw ToolFailure.Invalid("'options' must be an array of {label, id?, hidden?}");
            var output = new JsArray();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (JsValue x in list.Items)
            {
                if (x is not JsObject o) throw ToolFailure.Invalid("each option must be an object {label, id?, hidden?}");
                OnlyKeys(o, OptionKeys, "an option");
                string id = OptionalId(o, "opt", "an option") ?? IdFactory.NewId("opt", rng);
                if (!seen.Add(id)) throw ToolFailure.Invalid("the option id " + id + " appears twice in one column");
                var option = Js.Obj(("id", id), ("label", Js.ToJsString(Js.Or(o.Get("label"), new JsString("")))));
                if (o.Get("hidden") is JsBoolean { Value: true }) option.Set("hidden", true);
                output.Add(option);
            }
            return output;
        }

        /// <summary>The list type argument: one of the eight list types.</summary>
        public static string ListType(string? type) =>
            type is not null && ListRows.IsList(new JsString(type)) ? type : throw ToolFailure.Invalid("'type' must be one of list_text, list_tasks, list_links, list_risks, list_table, list_checklist, list_kv, list_runbook");
    }
}
