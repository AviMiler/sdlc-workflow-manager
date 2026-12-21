// The component library as the agent reads it (docs/MCP_STAGE6A_PLAN.md, free-form builder round 2): one component the way its builder shows it (blocks in order: field groups with their fields, tables with their columns and statuses; hidden parts marked; the rev of every element the write tools take) and the block types, field types, column kinds and limits. Display only; the server's authorizer decides every write.
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Shapes of the component library for the tools.</summary>
    public static class ComponentView
    {
        private static JsValue Rev(JsValue? element) => (Js.Truthy(element) ? Js.Get(element, "rev") : null) ?? JsNull.Instance;

        private static JsValue Or(JsValue? v, JsValue fallback) => v ?? fallback;

        /// <summary>A field of a field group: id, label, type with its Hebrew name, width, hidden and (select) the options.</summary>
        public static JsObject Field(JsValue f)
        {
            var o = Js.Obj(("id", Js.Get(f, "id")), ("label", Js.Get(f, "label")), ("type", Js.Get(f, "type")), ("typeLabel", ComponentBlocks.FieldLabel(Js.AsString(Js.Get(f, "type")))),
                ("wide", Js.Truthy(Js.Get(f, "wide"))), ("hidden", Js.Truthy(Js.Get(f, "hidden"))));
            if (Js.IsString(Js.Get(f, "type"), "select")) o.Set("options", Or(Js.Get(f, "options"), new JsArray()));
            return o;
        }

        /// <summary>A column of a table: id, label, kind with its Hebrew name, hidden and (select) the options.</summary>
        public static JsObject Column(JsValue c)
        {
            var o = Js.Obj(("id", Js.Get(c, "id")), ("label", Js.Get(c, "label")), ("kind", Js.Get(c, "kind")), ("kindLabel", ComponentBlocks.ColumnLabel(Js.AsString(Js.Get(c, "kind")))), ("hidden", Js.Truthy(Js.Get(c, "hidden"))));
            if (Js.IsString(Js.Get(c, "kind"), "select")) o.Set("options", Or(Js.Get(c, "options"), new JsArray()));
            return o;
        }

        /// <summary>The statuses of a table, with the default (the first visible one) marked.</summary>
        public static JsArray Statuses(JsValue block)
        {
            string? first = ComponentBlocks.VisibleStatuses(block).Select(s => Js.AsString(s.Get("id"))).FirstOrDefault();
            return new JsArray(JsProps.Items(Js.Get(Js.Get(block, "config"), "statuses")).Select(s => (JsValue)Js.Obj(("id", Js.Get(s, "id")), ("label", Js.Get(s, "label")), ("hidden", Js.Truthy(Js.Get(s, "hidden"))),
                ("isDefault", first is not null && Js.IsString(Js.Get(s, "id"), first)))));
        }

        /// <summary>One block as the builder shows it: id, type, title, order, hidden, rev and its config (a field group: layout and fields; a table: columns, numbered and statuses).</summary>
        public static JsObject Block(JsObject b, JsValue? element)
        {
            JsValue? cfg = b.Get("config");
            var o = Js.Obj(("id", b.Get("id")), ("type", b.Get("type")), ("typeLabel", ComponentBlocks.BlockLabel(Js.AsString(b.Get("type")))), ("title", b.Get("title")), ("order", b.Get("order")), ("hidden", b.Get("hidden")), ("rev", Rev(element)));
            if (Js.IsString(b.Get("type"), "fields"))
            {
                o.Set("layout", Or(Js.Get(cfg, "layout"), new JsNumber(1)));
                o.Set("fields", new JsArray(JsProps.Items(Js.Get(cfg, "fields")).Select(f => (JsValue)Field(f))));
            }
            else
            {
                o.Set("numbered", Js.Truthy(Js.Get(cfg, "numbered")));
                o.Set("columns", new JsArray(JsProps.Items(Js.Get(cfg, "columns")).Select(c => (JsValue)Column(c))));
                o.Set("statuses", Statuses(b));
            }
            return o;
        }

        /// <summary>One component: details, the revs, blocks in order (hidden ones included and marked), counts of the visible parts, and the visible templates that list it.</summary>
        public static JsObject Definition(JsObject doc, JsObject def, JsArray usedBy)
        {
            JsObject blockEls = doc.Get("blocks") as JsObject ?? new JsObject();
            var blocks = ((JsArray)def.Get("blocks")!).Items.OfType<JsObject>().ToList();
            var visible = blocks.Where(b => !Js.Truthy(b.Get("hidden"))).ToList();
            return Js.Obj(("id", def.Get("id")), ("file", ComponentLibrary.PathOf(Js.AsString(def.Get("id"))!)), ("name", def.Get("name")), ("description", def.Get("description")), ("hidden", def.Get("hidden")),
                ("fileRev", doc.Get("rev")), ("defRev", Rev(doc.Get("def"))),
                ("counts", Js.Obj(("blocks", visible.Count), ("fields", visible.Where(b => Js.IsString(b.Get("type"), "fields")).Sum(b => ComponentBlocks.VisibleFields(b).Count)), ("tables", visible.Count(b => Js.IsString(b.Get("type"), "table"))))),
                ("blocks", new JsArray(blocks.Select(b => (JsValue)Block(b, blockEls.Get(Js.AsString(b.Get("id"))!))))),
                ("usedByTemplates", usedBy));
        }

        /// <summary>get_component_block_types: block types, field types, column kinds, layouts, the rules and the limits.</summary>
        public static JsObject BlockTypesView() => Js.Obj(
            ("blockTypes", new JsArray(ComponentBlocks.BlockTypes.Select(t => (JsValue)Js.Obj(("id", t.Id), ("label", t.Label), ("description", t.Description),
                ("config", t.Id == "fields" ? "layout 1, 2 or 3 columns; fields (set_component_fields)" : "columns (set_component_columns), numbered rows on/off, statuses (set_component_statuses; none = no status columns)"))))),
            ("fieldTypes", new JsArray(ComponentBlocks.FieldTypes.Select(t => (JsValue)Js.Obj(("id", t.Id), ("label", t.Label), ("value", ValueHelp(t.Id)))))),
            ("columnKinds", new JsArray(ComponentBlocks.ColumnKinds.Select(k => (JsValue)Js.Obj(("id", k.Id), ("label", k.Label))))),
            ("layouts", new JsArray(ComponentBlocks.Layouts.Select(l => (JsValue)new JsNumber(l)))),
            ("rules", Js.StringArray(new[]
            {
                "A component is built from blocks, one under the other: field groups and tables only. A new component starts empty.",
                "A block's type, a saved field's type and a saved column's kind never change; to change one, hide it and add a new one.",
                "Nothing saved is deleted: a block is hidden (set_component_block_hidden); a saved field, column, status or select option left out of a list is kept, hidden.",
                "A table with no visible status has no status columns; with statuses, every visible environment is a status column and the first visible status is the default of a new row.",
                "Every field, column and status needs a name; a visible select needs at least one visible option."
            })),
            ("limits", Js.Obj(("blocks", ComponentParts.MaxBlocks), ("fieldsPerGroup", ComponentParts.MaxFields), ("columnsPerTable", ComponentParts.MaxColumns), ("statusesPerTable", ComponentParts.MaxStatuses),
                ("optionsPerSelect", ComponentParts.MaxOptions), ("nameLength", ComponentParts.MaxLabel), ("descriptionLength", ComponentParts.MaxDescription))));

        /// <summary>The value keys of a field type, as set_version_component_value takes them.</summary>
        public static string ValueHelp(string type) => type switch
        {
            "text" or "textarea" => "{text}",
            "number" => "{number}",
            "date" => "{date: YYYY-MM-DD}",
            "person" => "{userId}",
            "select" => "{selected: option id}",
            "link" => "{url, label}",
            "checkbox" => "{done: true|false}",
            _ => ""
        };
    }
}
