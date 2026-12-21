// add_side_list, update_side_list, set_side_list_hidden (docs/MCP_STAGE5_PLAN.md §2): the side lists of the team notebook, written as the notebook's panel writes them (js/ui/sideListsPanel.js over js/model/sideLists.js): a new list goes last with its type fixed for good and, when personal, the calling user as its owner (set once, never changed); a rename and a table's column edit keep what is saved (a saved column that is left out stays, hidden, and keeps its kind); "removing" a list hides it. Each edit of an existing list needs the list's rev; a different rev in the file is a conflict, never an overwrite. Who may write (a team member, a manager, the system owner) is the server's authorizer.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The side list tools.</summary>
    public static class SideListTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ListArg = ("listId", Schema.Str("Side list id (lst_xxxxxxxx) from get_side_lists"));
        private static readonly (string, JsObject) RevArg = ("rev", Schema.Int("The list's rev from get_side_lists; a different current value returns 'conflict'", 1));

        private static JsObject OptionSchema() => Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
            ("id", Schema.Str("Existing option id opt_xxxxxxxx; omit for a new option")), ("label", Schema.Str("Option text")), ("hidden", Schema.Bool("true = hidden option")))));

        private static JsObject ColumnsSchema() => Schema.Array("The columns of a list_table, in order. A column: {label, kind: text|number|date|select|person|link, id?, hidden?, options?} where a select column's options are [{label, id?, hidden?}]. Give the id of an existing column (from get_side_lists config) to keep it; a column without an id is new. When updating, a saved column or option you leave out is kept, hidden (delete_side_list_part deletes one), and a saved column's kind cannot change.",
            Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                ("id", Schema.Str("Existing column id col_xxxxxxxx; omit for a new column")), ("label", Schema.Str("Column name")),
                ("kind", Schema.Enum("Cell kind", "text", "number", "date", "select", "person", "link")), ("hidden", Schema.Bool("true = hidden column")),
                ("options", Schema.Array("Select columns only", OptionSchema()))))));

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_side_list", "Add side list",
                "Add a side list (an informational list of the version, \"+ הוספת רשימה\") at the end. type is one of list_text, list_tasks, list_links, list_risks, list_table, list_checklist, list_kv, list_runbook and can never change. A list_table needs columns (at least one visible, each with a name and a kind). scope: shared (default, everyone on the team sees it) or personal (only you see it in the notebook; this is privacy of the screen, not secrecy: the file is readable by anyone) and it cannot change afterwards. Returns listId; fill it with add_side_list_row.",
                Schema.Object(Schema.Props(new[] { FileArg, ("name", Schema.Str("List name")), ("type", Schema.Enum("List type (fixed for good)", "list_text", "list_tasks", "list_links", "list_risks", "list_table", "list_checklist", "list_kv", "list_runbook")),
                    ("columns", ColumnsSchema()), ("scope", Schema.Enum("shared (default) or personal (yours alone)", "shared", "personal")) }, Schema.WriteCommon()), "file", "name", "type"), false, false, AddAsync),
            new ToolSpec("update_side_list", "Update side list",
                "Rename a side list and/or change a list_table's columns (\"שינוי שם\", \"עריכת עמודות\"). columns replaces the column list: a saved column or select option you leave out stays, hidden (reported as keptHidden), and a saved column's kind cannot change. Not for hiding a list (set_side_list_hidden) and not for rows (the side list row tools).",
                Schema.Object(Schema.Props(new[] { FileArg, ListArg, RevArg, ("name", Schema.Str("New name")), ("columns", ColumnsSchema()) }, Schema.WriteCommon()), "file", "listId", "rev"), false, false, UpdateAsync),
            new ToolSpec("set_side_list_hidden", "Hide or restore side list",
                "Hide a side list (\"הסתרה\": it and its rows stay in the file) or restore it. Nothing is deleted. A hidden list takes no row changes until it is restored.",
                Schema.Object(Schema.Props(new[] { FileArg, ListArg, RevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "file", "listId", "rev", "hidden"), false, false, HiddenAsync)
        };

        private static JsObject Summary(string id, JsValue content) => Js.Obj(("id", id), ("name", Js.Get(content, "name")), ("type", Js.Get(content, "type")), ("scope", Js.Truthy(Js.Get(content, "owner")) ? "personal" : "shared"),
            ("hidden", Js.StrictEquals(Js.Get(content, "hidden"), JsBoolean.True)), ("order", Js.Get(content, "order")), ("config", Js.Get(content, "config")));

        private static Task<JsObject> AddAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string name = c.Args.String("name").Trim();
            string type = NotebookAccess.ListType(c.Args.OptionalString("type"));
            string scope = c.Args.OptionalString("scope") ?? "shared";
            if (scope != "shared" && scope != "personal") throw ToolFailure.Invalid("'scope' must be shared or personal");
            JsArray? columns = c.Args.OptionalArray("columns");
            if (columns is not null && type != "list_table") throw ToolFailure.Invalid("columns apply to a list_table only");
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                JsValue config = type == "list_table" ? Js.Obj(("columns", NotebookAccess.Columns(columns ?? new JsArray(), c.Rng))) : new JsObject();
                NotebookAccess.RequireValid(SideListOps.Validate(name, new JsString(type), config), "side list");
                NewSideList created = SideListOps.NewList(session.Working, name, type, config, scope == "personal" ? c.Actor.Id : null, c.Rng);
                string path = NotebookAccess.ListPath(created.Id);
                session.Set(path, created.Content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("listId", created.Id);
                extras.Set("list", Summary(created.Id, created.Content));
                extras.Set("warnings", new JsArray());
            });
        }

        private static Task<JsObject> UpdateAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            int rev = c.Args.Int("rev", 1);
            string? name = c.Args.OptionalString("name")?.Trim();
            JsArray? columns = c.Args.OptionalArray("columns");
            if (name is null && columns is null) throw ToolFailure.Invalid("give name and/or columns");
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindList(session.Base, listId, c.Actor.Id);
                string path = NotebookAccess.ListPath(listId);
                FieldAccess.CheckRev(session.Base, path, rev, "The side list");
                JsObject content = SideListOps.ContentOf(list.Element);
                var warnings = new JsArray();
                var kept = new JsArray();
                if (columns is not null)
                {
                    if (list.Type != "list_table") throw ToolFailure.Invalid("Only a list_table has columns; " + listId + " is a " + list.Type);
                    JsObject cleaned = SideListOps.ConfigFor("list_table", Js.Obj(("columns", NotebookAccess.Columns(columns, c.Rng))));
                    ConfigKeepResult keep = ConfigKeep.Apply("list_table", list.Config, cleaned);
                    NotebookAccess.RequireValid(keep.Problems, "side list columns");
                    foreach (KeptEntry k in keep.Kept) kept.Add(Js.Obj(("list", k.List), ("id", k.Id), ("label", k.Label)));
                    if (kept.Count > 0) warnings.Add(kept.Count + " saved column(s) or option(s) you left out were kept, hidden (see keptHidden); delete_side_list_part deletes one for good.");
                    content.Set("config", Js.Obj(("columns", keep.Config.Get("columns"))));
                }
                if (name is not null) content.Set("name", name);
                NotebookAccess.RequireValid(SideListOps.Validate(Js.AsString(content.Get("name")), content.Get("type"), content.Get("config")), "side list");
                if (JsonWriter.Stringify(content) == JsonWriter.Stringify(SideListOps.ContentOf(list.Element)))
                {
                    extras.Set("message", "The list already has this name and these columns.");
                }
                else session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("listId", listId);
                extras.Set("list", Summary(listId, content));
                if (kept.Count > 0) extras.Set("keptHidden", kept);
                extras.Set("warnings", warnings);
            });
        }

        private static Task<JsObject> HiddenAsync(ToolContext c)
        {
            string file = VersionTools.VersionFile(c);
            string listId = c.Args.Id("listId", "lst");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            return FieldAccess.EditAsync(c, file, (session, extras) =>
            {
                SideList list = NotebookAccess.FindList(session.Base, listId, c.Actor.Id);
                string path = NotebookAccess.ListPath(listId);
                FieldAccess.CheckRev(session.Base, path, rev, "The side list");
                JsObject content = SideListOps.ContentOf(list.Element);
                if (list.Hidden == hidden) extras.Set("message", "The list is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set(path, content, c.Args.Note);
                }
                extras.Set("path", path);
                extras.Set("listId", listId);
                extras.Set("list", Summary(listId, content));
                extras.Set("warnings", new JsArray());
            });
        }
    }
}
