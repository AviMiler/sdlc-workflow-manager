// set_component_fields, set_component_columns, set_component_statuses (free-form builder round 2): the three lists inside a block, each written as the whole list the builder's inspector edits (js/ui/componentBuilderInspector.js / componentBuilderCanvas.js): the fields of a field group, the columns and the statuses of a table, in order. A saved field, column, status or select option left out is kept, hidden (reported as keptHidden, never deleted); a saved field's type and a saved column's kind never change. The block element is written whole with its rev. Who may write (components.manage) is the server's authorizer.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The block list write tools of the library.</summary>
    public static class ComponentBlockListTools
    {
        private static JsObject OptionSchema() => Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
            ("id", Schema.Str("Existing option id opt_xxxxxxxx; omit for a new option")), ("label", Schema.Str("Option text")), ("hidden", Schema.Bool("true = hidden option")))));

        /// <summary>The schema of the full field list of a field group.</summary>
        internal static JsObject FieldsSchema() => Schema.Array("Field groups only: the full field list in order. A field: {label, type: text|textarea|number|date|person|select|link|checkbox, id?, wide?, hidden?, options?}. Give a saved field's id (from get_component_definition) to keep it (its type cannot change; type may be left out); no id = a new field. wide = the field takes the full row (default: a long text does). options: select only, [{label, id?, hidden?}], at least one visible. A saved field or option you leave out stays, hidden (never deleted).",
            Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                ("id", Schema.Str("Saved field id fld_xxxxxxxx; omit for a new field")), ("label", Schema.Str("Field name")),
                ("type", Schema.Enum("Field type (fixed for good)", ComponentBlocks.FieldTypes.Select(t => t.Id).ToArray())), ("wide", Schema.Bool("true = the full row in a 2- or 3-column group")),
                ("hidden", Schema.Bool("true = hidden field")), ("options", Schema.Array("Select fields only", OptionSchema()))))));

        /// <summary>The schema of the full column list of a table.</summary>
        internal static JsObject ColumnsSchema() => Schema.Array("Tables only: the full column list in order. A column: {label, kind: text|number|date|select|person|link|bool, id?, hidden?, options?} (bool = a checkbox). Give a saved column's id to keep it (its kind cannot change); no id = a new column. options: select only, [{label, id?, hidden?}], at least one visible. A saved column or option you leave out stays, hidden (never deleted).",
            Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                ("id", Schema.Str("Saved column id col_xxxxxxxx; omit for a new column")), ("label", Schema.Str("Column name")),
                ("kind", Schema.Enum("Cell kind (fixed for good)", ComponentBlocks.ColumnKinds.Select(k => k.Id).ToArray())), ("hidden", Schema.Bool("true = hidden column")),
                ("options", Schema.Array("Select columns only", OptionSchema()))))));

        /// <summary>The schema of the full status list of a table.</summary>
        internal static JsObject StatusesSchema() => Schema.Array("Tables only: the full status list in order, [{label, id?, hidden?}]. With at least one visible status the table shows a status column per visible environment and the first visible status is the default of a new row; an empty list = no status columns. Give a saved status's id to keep it; a saved status you leave out stays, hidden (never deleted).",
            Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                ("id", Schema.Str("Saved status id sts_xxxxxxxx; omit for a new status")), ("label", Schema.Str("Status name")), ("hidden", Schema.Bool("true = hidden status"))))));

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_component_fields", "Set the fields of a field group",
                "Set the fields of a field group block (the builder's field cards), in order: fields = the full list you want. " + FieldsHelp + " rev = the block's rev.",
                Schema.Object(Schema.Props(new[] { ComponentBlockTools.IdArg, ComponentBlockTools.BlockArg, ComponentBlockTools.BlockRevArg, ("fields", FieldsSchema()) }, Schema.WriteCommon()), "componentId", "blockId", "rev", "fields"), false, false, FieldsAsync),
            new ToolSpec("set_component_columns", "Set the columns of a table",
                "Set the columns of a table block, in order: columns = the full list you want (text, number, date, select, person, link or bool = checkbox). Give a saved column's id to keep it; its kind cannot change. A saved column or select option you leave out stays, hidden (keptHidden). Every visible column needs a name and a visible select needs an option. rev = the block's rev.",
                Schema.Object(Schema.Props(new[] { ComponentBlockTools.IdArg, ComponentBlockTools.BlockArg, ComponentBlockTools.BlockRevArg, ("columns", ColumnsSchema()) }, Schema.WriteCommon()), "componentId", "blockId", "rev", "columns"), false, false, ColumnsAsync),
            new ToolSpec("set_component_statuses", "Set the statuses of a table",
                "Set the simple statuses of a table block, in order: statuses = the full list you want, [{label, id?, hidden?}]. With a visible status every visible environment becomes a status column of the table and the first visible status is the default of every new row; no visible status = no status columns. There is no \"done\" mark. A saved status you leave out stays, hidden (keptHidden). Every status needs a name; at most 50. rev = the block's rev.",
                Schema.Object(Schema.Props(new[] { ComponentBlockTools.IdArg, ComponentBlockTools.BlockArg, ComponentBlockTools.BlockRevArg, ("statuses", StatusesSchema()) }, Schema.WriteCommon()), "componentId", "blockId", "rev", "statuses"), false, false, StatusesAsync)
        };

        private const string FieldsHelp = "A field: {label, type (text, textarea, number, date, person, select, link, checkbox), id?, wide?, hidden?, options?}. Give a saved field's id to keep it (its type cannot change); no id = a new field. A saved field or select option you leave out stays, hidden (keptHidden): nothing is deleted, and the values versions filled stay saved. Fields never move between blocks. Every field needs a name and a visible select needs a visible option.";

        private static void AddKept(JsArray kept, ListEditResult r)
        {
            foreach (KeptEntry k in r.Kept) kept.Add(Js.Obj(("list", k.List), ("id", k.Id), ("label", k.Label)));
        }

        /// <summary>The fields to store from the agent's list (saved = the block's stored fields, null for a new block); problems = invalid.</summary>
        internal static JsArray Fields(ToolContext c, JsValue? saved, JsArray input, JsArray kept)
        {
            ListEditResult r = ComponentParts.ApplyFields(saved, LibraryAccess.FieldInput(input, c.Rng), c.Rng);
            LibraryAccess.RequireValid(r.Problems, "field list");
            AddKept(kept, r);
            return r.List;
        }

        /// <summary>The columns to store from the agent's list (cleaned like a list_table's columns, new ids assigned); problems = invalid.</summary>
        internal static JsArray Columns(ToolContext c, JsValue? saved, JsArray input, JsArray kept)
        {
            if (input.Count > ComponentParts.MaxColumns) throw ToolFailure.Invalid("a table has at most " + ComponentParts.MaxColumns + " columns");
            var cleaned = (JsArray)SideListOps.ConfigFor("list_table", Js.Obj(("columns", NotebookAccess.Columns(input, c.Rng)))).Get("columns")!;
            ListEditResult r = ComponentParts.ApplyColumns(saved, cleaned);
            LibraryAccess.RequireValid(r.Problems, "column list");
            AddKept(kept, r);
            return r.List;
        }

        /// <summary>The statuses to store from the agent's list; problems = invalid.</summary>
        internal static JsArray Statuses(ToolContext c, JsValue? saved, JsArray input, JsArray kept)
        {
            ListEditResult r = ComponentParts.ApplyStatuses(saved, LibraryAccess.StatusInput(input), c.Rng);
            LibraryAccess.RequireValid(r.Problems, "status list");
            AddKept(kept, r);
            return r.List;
        }

        /// <summary>Reads the component and the block (of the given type) and replaces one list of its config with what apply returns.</summary>
        private static async Task<JsObject> SetListAsync(ToolContext c, string type, string key, string what, System.Func<JsValue?, JsArray, JsArray, JsArray> apply)
        {
            string id = c.Args.Id("componentId", "cmp");
            string blockId = c.Args.Id("blockId", "blk");
            int rev = c.Args.Int("rev", 1);
            JsArray input = c.Args.Array(key);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.Block(f, blockId, type);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = ComponentLibrary.BlockPath(blockId);
                LibraryWriter.CheckRev(session, path, rev, "The block");
                JsObject before = LibraryAccess.StoredContent(session, path);
                JsObject content = LibraryAccess.StoredContent(session, path);
                var config = content.Get("config") as JsObject ?? new JsObject();
                content.Set("config", config);
                var kept = new JsArray();
                config.Set(key, apply(config.Get(key), input, kept));
                if (!Js.Truthy(content.Get("hidden"))) LibraryAccess.RequireValid(ComponentBlocks.BlockProblems(content), "block");
                var warnings = new JsArray();
                if (kept.Count > 0) warnings.Add(kept.Count + " saved " + what + " you left out were kept, hidden (see keptHidden); nothing saved is ever deleted.");
                if (JsonWriter.Stringify(content) == JsonWriter.Stringify(before)) extras.Set("message", "The block already has this " + key + " list.");
                else session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("block", ComponentView.Block(Js.Obj(("id", blockId), ("type", content.Get("type")), ("title", content.Get("title")), ("order", content.Get("order")), ("hidden", content.Get("hidden")), ("config", config)), null));
                if (kept.Count > 0) extras.Set("keptHidden", kept);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static Task<JsObject> FieldsAsync(ToolContext c) => SetListAsync(c, "fields", "fields", "field(s) or option(s)", (saved, input, kept) => Fields(c, saved, input, kept));

        private static Task<JsObject> ColumnsAsync(ToolContext c) => SetListAsync(c, "table", "columns", "column(s) or option(s)", (saved, input, kept) => Columns(c, saved, input, kept));

        private static Task<JsObject> StatusesAsync(ToolContext c) => SetListAsync(c, "table", "statuses", "status(es)", (saved, input, kept) => Statuses(c, saved, input, kept));
    }
}
