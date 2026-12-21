// The field-type catalog (port of the registry data of js/model/fieldTypes.js, the editor schemas of js/model/fieldConfig.js and listTypes.defaultConfig): 25 type ids with label, group, description, display-only / per-key-entries flags, default config and the config controls the agent sees.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Templates
{
    /// <summary>One config control of a type (fieldConfig.js SCHEMAS entry).</summary>
    public sealed record ConfigControl(string Key, string Kind, string Label, bool Int = false, double? Min = null, IReadOnlyList<(string Id, string Label)>? Options = null, string? IdPrefix = null)
    {
        /// <summary>{key, kind, label, int?, min?, options?, idPrefix?}.</summary>
        public JsObject ToJs() => Js.Obj(("key", Key), ("kind", Kind), ("label", Label), ("int", Int ? JsBoolean.True : null), ("min", Min is null ? null : new JsNumber(Min.Value)),
            ("options", Options is null ? null : new JsArray(Options.Select(o => (JsValue)Js.Obj(("id", o.Id), ("label", o.Label))))), ("idPrefix", IdPrefix is null ? null : new JsString(IdPrefix)));
    }

    /// <summary>One field type of the registry.</summary>
    public sealed record FieldType(string Id, string Label, string Group, string Description, bool DisplayOnly, bool HasEntries, Func<JsObject> DefaultConfig, IReadOnlyList<ConfigControl> Controls);

    /// <summary>The registry, in the JS key order.</summary>
    public static class FieldTypeCatalog
    {
        /// <summary>fieldTypes.REQUIREMENTS.</summary>
        public static readonly string[] Requirements = { "block", "warn", "optional" };

        /// <summary>listTypes.LIST_TYPES.</summary>
        public static readonly string[] ListTypes = { "list_table", "list_checklist", "list_links", "list_text", "list_tasks", "list_runbook", "list_kv", "list_risks" };

        /// <summary>listTypes.TABLE_KINDS.</summary>
        public static readonly string[] TableKinds = { "text", "number", "date", "select", "person", "link" };

        private static ConfigControl Bool(string key, string label) => new ConfigControl(key, "bool", label);
        private static ConfigControl Num(string key, string label, bool integer = false, double? min = null) => new ConfigControl(key, "number", label, integer, min);
        private static IReadOnlyList<ConfigControl> ListControls() => new[] { Num("minRows", "מספר שורות מינימלי", true, 1), Bool("allowNoContent", "מותר לסמן \"אין תוכן\" (עם סיבה)") };

        /// <summary>listTypes.defaultConfig: {minRows:1, allowNoContent:false} (+ columns:[] for list_table).</summary>
        public static JsObject ListDefaultConfig(string type)
        {
            JsObject cfg = Js.Obj(("minRows", 1), ("allowNoContent", false));
            if (type == "list_table") cfg.Set("columns", new JsArray());
            return cfg;
        }

        private static FieldType ListType(string id, string label, string description) =>
            new FieldType(id, label, "lists", description, false, true, () => ListDefaultConfig(id),
                id == "list_table" ? new[] { new ConfigControl("columns", "columns", "עמודות") }.Concat(ListControls()).ToList() : ListControls());

        private static readonly FieldType[] All =
        {
            new FieldType("task", "משימה", "tracking", "משימה אחת שמסמנים כשהיא בוצעה", false, false, () => new JsObject(), Array.Empty<ConfigControl>()),
            new FieldType("status", "סטטוס", "tracking", "מצב עבודה: לא התחיל, בתהליך, חסום או הושלם", false, false, () => Js.Obj(("requireNoteOnBlocked", true)),
                new[] { Bool("requireNoteOnBlocked", "הערה חובה בסימון \"חסום\"") }),
            new FieldType("checklist", "צ׳קליסט", "tracking", "רשימת פריטים שמסמנים אחד אחד", false, true, () => Js.Obj(("entries", new JsArray())),
                new[] { new ConfigControl("entries", "entries", "פריטי הצ׳קליסט", IdPrefix: "ent") }),
            new FieldType("approval", "אישור", "approval", "אישור של מבצע אחד, או של כל התפקידים", false, true, () => Js.Obj(("requireCommentOnReject", true)),
                new[] { Bool("requireCommentOnReject", "הערה חובה בדחייה") }),
            new FieldType("gonogo", "Go / No-Go", "approval", "החלטת Go / No-Go: קול אחד לכל תפקיד בשדה", false, true, () => Js.Obj(("rule", "all")),
                new[] { new ConfigControl("rule", "select", "כלל", Options: new[] { ("all", "כולם חייבים להצביע Go") }) }),
            new FieldType("text", "טקסט", "data", "שורת טקסט קצרה, כמו שם ענף או מספר build", false, false, () => Js.Obj(("placeholder", ""), ("pattern", "")),
                new[] { new ConfigControl("placeholder", "text", "טקסט רמז"), new ConfigControl("pattern", "text", "תבנית תקינות (ביטוי רגולרי)") }),
            new FieldType("textarea", "טקסט ארוך", "data", "טקסט חופשי ארוך והערות", false, false, () => Js.Obj(("rows", 4)), new[] { Num("rows", "מספר שורות", true, 1) }),
            new FieldType("number", "מספר", "data", "מספר עם טווח, יחידה וערך נדרש", false, false, () => Js.Obj(("min", JsNull.Instance), ("max", JsNull.Instance), ("unit", ""), ("mustEqual", JsNull.Instance)),
                new[] { Num("min", "מינימום"), Num("max", "מקסימום"), new ConfigControl("unit", "text", "יחידה"), Num("mustEqual", "חייב להיות שווה ל") }),
            new FieldType("date", "תאריך", "data", "תאריך אחד", false, false, () => new JsObject(), Array.Empty<ConfigControl>()),
            new FieldType("datetime", "תאריך ושעה", "data", "תאריך ושעה", false, false, () => new JsObject(), Array.Empty<ConfigControl>()),
            new FieldType("select", "בחירה", "data", "בחירה של אפשרות אחת מרשימה", false, false, () => Js.Obj(("options", new JsArray()), ("doneOptions", new JsArray())),
                new[] { new ConfigControl("options", "options", "אפשרויות", IdPrefix: "opt"), new ConfigControl("doneOptions", "optionSubset", "אפשרויות שנחשבות \"הושלם\" (ריק = כל בחירה)") }),
            new FieldType("multiselect", "בחירה מרובה", "data", "בחירה של כמה אפשרויות מרשימה", false, false, () => Js.Obj(("options", new JsArray()), ("min", 1)),
                new[] { new ConfigControl("options", "options", "אפשרויות", IdPrefix: "opt"), Num("min", "מינימום בחירות", true, 1) }),
            new FieldType("person", "אחראי", "data", "משתמש אחראי, אפשר להגביל לתפקיד", false, false, () => Js.Obj(("role", JsNull.Instance)),
                new[] { new ConfigControl("role", "role", "הגבלה לתפקיד (אופציונלי)") }),
            new FieldType("link", "קישור", "data", "קישור לאתר או נתיב בכונן", false, false, () => new JsObject(), Array.Empty<ConfigControl>()),
            new FieldType("testResults", "תוצאות בדיקות", "data", "תוצאות בדיקות: עברו, נכשלו וחסומים", false, false, () => Js.Obj(("maxFailed", 0)),
                new[] { Num("maxFailed", "מקסימום כשלונות מותר", true, 0) }),
            ListType("list_table", "טבלה דינמית", "טבלה עם עמודות שהבונה מגדיר, והממלא מוסיף שורות"),
            ListType("list_checklist", "צ׳קליסט דינמי", "צ׳קליסט שהממלא מוסיף לו פריטים בזמן העבודה"),
            ListType("list_links", "רשימת קישורים", "קישורים וטיקטים שהממלא מוסיף"),
            ListType("list_text", "רשימת טקסט", "רשימה חופשית של שורות טקסט"),
            ListType("list_tasks", "רשימת משימות", "משימות עם אחראי ותאריך, שמופיעות ב\"המשימות שלי\""),
            ListType("list_runbook", "שלבי פריסה", "צעדי פריסה לפי סדר, עם מבצע, זמנים ו־rollback"),
            ListType("list_kv", "מפתח וערך", "זוגות של מפתח וערך, כמו הגדרות או גרסאות"),
            ListType("list_risks", "סיכונים ובעיות", "סיכונים עם חומרה; סיכון פתוח בחומרה גבוהה חוסם"),
            new FieldType("heading", "כותרת", "display", "כותרת משנה שמחלקת את השלב לקבוצות", true, false, () => Js.Obj(("text", "")),
                new[] { new ConfigControl("text", "text", "טקסט הכותרת") }),
            new FieldType("info", "הנחיה", "display", "הנחיה או אזהרה למי שממלא את הטופס", true, false, () => Js.Obj(("text", ""), ("tone", "info")),
                new[] { new ConfigControl("text", "textarea", "טקסט ההנחיה"), new ConfigControl("tone", "select", "סוג", Options: new[] { ("info", "מידע"), ("warning", "אזהרה") }) })
        };

        private static readonly Dictionary<string, FieldType> ById = All.ToDictionary(t => t.Id, StringComparer.Ordinal);

        /// <summary>Every type, in registry order.</summary>
        public static IReadOnlyList<FieldType> Types => All;

        /// <summary>isKnown.</summary>
        public static bool IsKnown(JsValue? type) => type is JsString s && ById.ContainsKey(s.Value);

        /// <summary>isKnown for a C# string.</summary>
        public static bool IsKnown(string? type) => type is not null && ById.ContainsKey(type);

        /// <summary>The type, or null.</summary>
        public static FieldType? Get(string? type) => type is not null && ById.TryGetValue(type, out FieldType? t) ? t : null;

        /// <summary>isDisplayOnly (heading, info).</summary>
        public static bool IsDisplayOnly(JsValue? type) => type is JsString s && ById.TryGetValue(s.Value, out FieldType? t) && t.DisplayOnly;

        /// <summary>listTypes.isList.</summary>
        public static bool IsList(JsValue? type) => type is JsString s && ListTypes.Contains(s.Value);

        /// <summary>defaultConfig: a fresh default config ({} for an unknown type).</summary>
        public static JsObject DefaultConfig(string? type) => Get(type)?.DefaultConfig() ?? new JsObject();
    }
}
