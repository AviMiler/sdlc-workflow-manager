// Component blocks (port of js/model/componentBlocks.js): what a free-form component is built from. A block is a field group (1, 2 or 3 columns; a field takes one column or the full row) or a simple table (user-defined columns, optional row numbers, optional simple statuses with a status column per visible environment). Block and field types with their Hebrew labels, a new block / field / status, the problems that block saving, and a field as a field item for the field-type engine.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Components
{
    /// <summary>A block type: id, Hebrew label and what it is for.</summary>
    public sealed record BlockType(string Id, string Label, string Description);

    /// <summary>A field type of a field group: id, Hebrew label and the field-type engine's type that edits it.</summary>
    public sealed record ComponentFieldType(string Id, string Label, string RenderAs);

    /// <summary>A column kind of a table: id and Hebrew label.</summary>
    public sealed record ColumnKind(string Id, string Label);

    /// <summary>Same behaviour as js/model/componentBlocks.js.</summary>
    public static class ComponentBlocks
    {
        /// <summary>The block types, in picker order.</summary>
        public static readonly BlockType[] BlockTypes =
        {
            new BlockType("fields", "קבוצת שדות", "שדות למילוי בגירסה: טקסט, מספר, תאריך, משתמש, בחירה, קישור ותיבת סימון."),
            new BlockType("table", "טבלה", "טבלה עם עמודות שאתם מגדירים, ושורות שמוסיפים בגירסה. אפשר להוסיף סטטוס לכל סביבה.")
        };

        /// <summary>The field types of a field group (RenderAs = the field-type engine's type).</summary>
        public static readonly ComponentFieldType[] FieldTypes =
        {
            new ComponentFieldType("text", "טקסט", "text"), new ComponentFieldType("textarea", "טקסט ארוך", "textarea"), new ComponentFieldType("number", "מספר", "number"),
            new ComponentFieldType("date", "תאריך", "date"), new ComponentFieldType("person", "משתמש", "person"), new ComponentFieldType("select", "בחירה", "select"),
            new ComponentFieldType("link", "קישור", "link"), new ComponentFieldType("checkbox", "תיבת סימון", "task")
        };

        /// <summary>The column kinds of a table: the list_table kinds and a checkbox ("bool").</summary>
        public static readonly ColumnKind[] ColumnKinds =
        {
            new ColumnKind("text", "טקסט"), new ColumnKind("number", "מספר"), new ColumnKind("date", "תאריך"), new ColumnKind("select", "בחירה"),
            new ColumnKind("person", "משתמש"), new ColumnKind("link", "קישור"), new ColumnKind("bool", "תיבת סימון")
        };

        /// <summary>The layouts of a field group (columns per row).</summary>
        public static readonly int[] Layouts = { 1, 2, 3 };

        private static bool NonBlank(JsValue? s) => s is JsString t && Js.Trim(t.Value).Length > 0;

        /// <summary>isBlockType: a known block type.</summary>
        public static bool IsBlockType(JsValue? type) => type is JsString s && BlockTypes.Any(t => t.Id == s.Value);

        /// <summary>blockLabel: the Hebrew label of a block type (the raw type when unknown).</summary>
        public static string BlockLabel(string? type) => BlockTypes.FirstOrDefault(t => t.Id == type)?.Label ?? (type ?? "");

        /// <summary>isFieldType: a known field type.</summary>
        public static bool IsFieldType(JsValue? type) => type is JsString s && FieldTypes.Any(t => t.Id == s.Value);

        /// <summary>fieldLabel: the Hebrew label of a field type (the raw type when unknown).</summary>
        public static string FieldLabel(string? type) => FieldTypes.FirstOrDefault(t => t.Id == type)?.Label ?? (type ?? "");

        /// <summary>isColumnKind: a known column kind.</summary>
        public static bool IsColumnKind(JsValue? kind) => kind is JsString s && ColumnKinds.Any(t => t.Id == s.Value);

        /// <summary>columnLabel: the Hebrew label of a column kind (the raw kind when unknown).</summary>
        public static string ColumnLabel(string? kind) => ColumnKinds.FirstOrDefault(t => t.Id == kind)?.Label ?? (kind ?? "");

        /// <summary>The field-type engine's type of a field type ('text' for an unknown one).</summary>
        public static string RenderAs(string? type) => FieldTypes.FirstOrDefault(t => t.Id == type)?.RenderAs ?? "text";

        /// <summary>newBlockContent: the content of a new, empty block.</summary>
        /// <exception cref="Exception">'Unknown block type: x' for an unknown type.</exception>
        public static JsObject NewBlockContent(string? type, double order)
        {
            if (!IsBlockType(type is null ? null : new JsString(type))) throw new Exception("Unknown block type: " + (type ?? "undefined"));
            JsObject config = type == "fields" ? Js.Obj(("layout", 1), ("fields", new JsArray())) : Js.Obj(("columns", new JsArray()), ("numbered", false), ("statuses", new JsArray()));
            return Js.Obj(("type", type!), ("title", ""), ("order", order), ("hidden", false), ("config", config));
        }

        /// <summary>newField: a new field {id, label (trimmed), type, wide (a long text takes the full row), options:[] for a select}.</summary>
        public static JsObject NewField(string type, string? label, Func<double>? rng = null)
        {
            var f = Js.Obj(("id", IdFactory.NewId("fld", rng)), ("label", Js.Trim(label ?? "")), ("type", type), ("wide", type == "textarea"));
            if (type == "select") f.Set("options", new JsArray());
            return f;
        }

        /// <summary>newStatus: a new table status {id, label (trimmed)}.</summary>
        public static JsObject NewStatus(string? label, Func<double>? rng = null) => Js.Obj(("id", IdFactory.NewId("sts", rng)), ("label", Js.Trim(label ?? "")));

        private static IEnumerable<JsValue> Visible(JsValue? list) => (list as JsArray)?.Items.Where(x => !Js.Truthy(Js.Get(x, "hidden"))) ?? Enumerable.Empty<JsValue>();

        private static JsValue? ConfigList(JsValue? block, string key) => Js.Get(block, "config") is JsValue cfg && Js.Truthy(cfg) ? Js.Get(cfg, key) : null;

        /// <summary>visibleFields: the visible fields of a field group.</summary>
        public static List<JsObject> VisibleFields(JsValue? block) => Visible(ConfigList(block, "fields")).OfType<JsObject>().ToList();

        /// <summary>visibleColumns: the visible columns of a table.</summary>
        public static List<JsObject> VisibleColumns(JsValue? block) => Visible(ConfigList(block, "columns")).OfType<JsObject>().ToList();

        /// <summary>visibleStatuses: the visible statuses of a table (none = the table has no status columns).</summary>
        public static List<JsObject> VisibleStatuses(JsValue? block) => Visible(ConfigList(block, "statuses")).OfType<JsObject>().ToList();

        /// <summary>hasStatus: the table has status columns (at least one visible status).</summary>
        public static bool HasStatus(JsValue? block) => VisibleStatuses(block).Count > 0;

        private static bool OptionsMissing(JsValue? options) => !Visible(options).Any(o => NonBlank(Js.Get(o, "label")));

        /// <summary>blockProblems: Hebrew problems of a block being edited that block saving (empty = valid).</summary>
        public static List<string> BlockProblems(JsValue? block)
        {
            var output = new List<string>();
            JsValue? type = Js.Get(block, "type");
            if (Js.IsString(type, "fields"))
            {
                foreach (JsValue f in Visible(ConfigList(block, "fields")))
                {
                    if (!NonBlank(Js.Get(f, "label"))) output.Add("לכל שדה חייב להיות שם");
                    else if (Js.IsString(Js.Get(f, "type"), "select") && OptionsMissing(Js.Get(f, "options"))) output.Add("בשדה הבחירה \"" + Js.Trim(Js.AsString(Js.Get(f, "label"))!) + "\" יש להגדיר לפחות אפשרות אחת");
                }
            }
            else if (Js.IsString(type, "table"))
            {
                foreach (JsValue c in Visible(ConfigList(block, "columns")))
                {
                    if (!NonBlank(Js.Get(c, "label"))) output.Add("לכל עמודה חייב להיות שם");
                    else if (Js.IsString(Js.Get(c, "kind"), "select") && OptionsMissing(Js.Get(c, "options"))) output.Add("בעמודת הבחירה \"" + Js.Trim(Js.AsString(Js.Get(c, "label"))!) + "\" יש להגדיר לפחות אפשרות אחת");
                }
                if (Visible(ConfigList(block, "statuses")).Any(s => !NonBlank(Js.Get(s, "label")))) output.Add("לכל סטטוס חייב להיות שם");
            }
            else output.Add("סוג בלוק לא מוכר");
            return output.Distinct().ToList();
        }

        /// <summary>fieldItem: a field of a field group as a field item {id, def:{type, label, config}, value:{data, entries:{}, na:null}}, so the field-type engine reads and checks it unchanged.</summary>
        public static JsObject FieldItem(JsValue field, JsObject? data)
        {
            string? fieldType = Js.AsString(Js.Get(field, "type"));
            string type = RenderAs(fieldType);
            JsObject config = FieldTypeCatalog.DefaultConfig(type);
            if (fieldType == "select")
            {
                config.Set("options", Js.DeepClone(Js.Or(Js.Get(field, "options"), new JsArray())));
                config.Set("doneOptions", new JsArray());
            }
            return Js.Obj(("id", Js.Get(field, "id")), ("def", Js.Obj(("type", type), ("label", Js.Get(field, "label")), ("config", config))),
                ("value", Js.Obj(("data", data ?? new JsObject()), ("entries", new JsObject()), ("na", JsNull.Instance))));
        }
    }
}
