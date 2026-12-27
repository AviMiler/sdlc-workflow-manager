// The Hebrew catalog of the MCP tools (SPEC §5.16): for every tool its category, Hebrew name and whether it writes. The one source of the Hebrew names and categories the MCP dashboard shows and a request copies; a test keeps it equal to the MCP server's tool list.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Mcp
{
    /// <summary>One MCP tool as the dashboard shows it: English code name, category, Hebrew name, and whether it writes.</summary>
    public sealed record McpToolEntry(string Name, string Category, string Label, bool Write)
    {
        /// <summary>{name, category, label, write}.</summary>
        public JsObject ToJs() => Js.Obj(("name", Name), ("category", Category), ("label", Label), ("write", Write));
    }

    /// <summary>The catalog, in dashboard order (by category).</summary>
    public static class McpToolCatalog
    {
        /// <summary>The categories in display order.</summary>
        public static readonly string[] Categories =
        {
            "כללי", "גירסאות: קריאה", "תבניות", "פתיחת גירסה וצוות", "מילוי שדות", "מחזור חיים ופרטי גירסה", "מבנה גירסה",
            "מחברת צוות", "ארכיון", "הגדרות", "ספריית רכיבים", "רכיבי גירסה"
        };

        private static McpToolEntry R(int category, string name, string label) => new McpToolEntry(name, Categories[category], label, false);

        private static McpToolEntry W(int category, string name, string label) => new McpToolEntry(name, Categories[category], label, true);

        /// <summary>Every tool, grouped by category.</summary>
        public static readonly IReadOnlyList<McpToolEntry> All = new[]
        {
            R(0, "whoami", "מי אני (משתמש והרשאות)"),
            R(0, "get_field_types", "סוגי שדות"),
            R(0, "get_settings", "קריאת הגדרות"),
            R(0, "list_users", "רשימת משתמשים"),

            R(1, "list_versions", "רשימת גירסאות"),
            R(1, "get_version", "קריאת גירסה"),
            R(1, "get_my_tasks", "המשימות שלי"),

            R(2, "list_templates", "רשימת תבניות"),
            R(2, "get_template", "קריאת תבנית"),
            W(2, "create_template", "יצירת תבנית"),
            W(2, "clone_template", "שכפול תבנית"),
            W(2, "update_template", "עדכון פרטי תבנית"),
            W(2, "set_template_hidden", "הסתרה או שחזור של תבנית"),
            W(2, "set_template_rules", "כללי אכיפה של תבנית"),
            W(2, "set_template_risk_rule", "כלל סיכון של תבנית"),
            W(2, "set_template_components", "רכיבי תבנית"),
            W(2, "add_stage", "הוספת שלב לתבנית"),
            W(2, "update_stage", "עדכון שלב בתבנית"),
            W(2, "set_stage_hidden", "הסתרה או שחזור של שלב בתבנית"),
            W(2, "move_stage", "הזזת שלב בתבנית"),
            W(2, "duplicate_stage", "שכפול שלב בתבנית"),
            W(2, "add_field", "הוספת שדה לתבנית"),
            W(2, "update_field", "עדכון שדה בתבנית"),
            W(2, "set_field_hidden", "הסתרה או שחזור של שדה בתבנית"),
            W(2, "move_field", "הזזת שדה בתבנית"),
            W(2, "duplicate_field", "שכפול שדה בתבנית"),
            W(2, "delete_template_stage", "מחיקת שלב מתבנית"),
            W(2, "delete_template_field", "מחיקת שדה מתבנית"),
            W(2, "delete_template", "מחיקת תבנית"),
            W(2, "delete_template_component", "מחיקת רכיב מתבנית"),
            W(2, "delete_template_field_part", "מחיקת אפשרות או עמודה בשדה בתבנית"),

            R(3, "get_version_create_options", "אפשרויות לפתיחת גירסה"),
            W(3, "create_version", "פתיחת גירסה"),
            W(3, "assign_team", "שיבוץ בצוות הגירסה"),
            W(3, "unassign_team", "הסרה מצוות הגירסה"),
            W(3, "add_version_manager", "הוספת מנהל גירסה"),
            W(3, "remove_version_manager", "הסרת מנהל גירסה"),
            R(3, "get_pull_diff", "שדות חדשים בתבנית"),
            W(3, "pull_from_template", "משיכת שדות מהתבנית"),
            W(3, "delete_team_assignment", "מחיקת שיבוץ בצוות"),
            W(3, "delete_version_manager", "מחיקת מנהל גירסה"),

            R(4, "get_field", "קריאת שדה"),
            W(4, "set_field_value", "מילוי ערך שדה"),
            W(4, "set_checklist_item", "סימון פריט בצ'קליסט"),
            W(4, "set_not_relevant", "סימון \"לא רלוונטי\""),
            W(4, "set_no_content", "סימון \"אין תוכן\" ברשימה"),
            W(4, "add_list_row", "הוספת שורה לרשימה"),
            W(4, "update_list_row", "עריכת שורה ברשימה"),
            W(4, "set_list_row_hidden", "הסרה או שחזור של שורה ברשימה"),
            W(4, "set_approval", "אישור או דחייה בשדה אישור"),
            W(4, "set_vote", "הצבעת Go / No-Go"),
            W(4, "delete_list_row", "מחיקת שורה מרשימה"),

            R(5, "get_release_gate", "שער השחרור"),
            W(5, "release_version", "שחרור גירסה"),
            W(5, "hold_version", "השהיית גירסה"),
            W(5, "reactivate_version", "החזרת גירסה לפעילות"),
            W(5, "cancel_version", "ביטול גירסה"),
            W(5, "update_version_details", "עדכון פרטי גירסה"),
            W(5, "set_stage_target_date", "תאריך יעד לשלב"),
            W(5, "set_version_rules", "כללי אכיפה של גירסה"),

            R(6, "get_version_structure", "קריאת מבנה גירסה"),
            W(6, "add_version_stage", "הוספת שלב לגירסה"),
            W(6, "update_version_stage", "עדכון שלב בגירסה"),
            W(6, "set_version_stage_hidden", "הסתרה או שחזור של שלב בגירסה"),
            W(6, "move_version_stage", "הזזת שלב בגירסה"),
            W(6, "duplicate_version_stage", "שכפול שלב בגירסה"),
            W(6, "add_version_field", "הוספת שדה לגירסה"),
            W(6, "update_version_field", "עדכון שדה בגירסה"),
            W(6, "set_version_field_hidden", "הסתרה או שחזור של שדה בגירסה"),
            W(6, "move_version_field", "הזזת שדה בגירסה"),
            W(6, "duplicate_version_field", "שכפול שדה בגירסה"),
            W(6, "delete_version_stage", "מחיקת שלב מגירסה"),
            W(6, "delete_version_field", "מחיקת שדה מגירסה"),
            W(6, "delete_version_field_part", "מחיקת אפשרות או עמודה בשדה בגירסה"),

            R(7, "get_side_lists", "קריאת רשימות צד"),
            R(7, "get_linked_screens", "קריאת מסכים מקושרים"),
            W(7, "add_side_list", "הוספת רשימת צד"),
            W(7, "update_side_list", "עדכון רשימת צד"),
            W(7, "set_side_list_hidden", "הסתרה או שחזור של רשימת צד"),
            W(7, "add_side_list_row", "הוספת שורה לרשימת צד"),
            W(7, "update_side_list_row", "עריכת שורה ברשימת צד"),
            W(7, "set_side_list_row_hidden", "הסרה או שחזור של שורה ברשימת צד"),
            W(7, "add_linked_screen", "הוספת מסך מקושר"),
            W(7, "update_linked_screen", "עדכון מסך מקושר"),
            W(7, "set_linked_screen_hidden", "הסתרה או שחזור של מסך מקושר"),
            W(7, "delete_side_list", "מחיקת רשימת צד"),
            W(7, "delete_side_list_row", "מחיקת שורה מרשימת צד"),
            W(7, "delete_side_list_part", "מחיקת עמודה מרשימת צד"),
            W(7, "delete_linked_screen", "מחיקת מסך מקושר"),

            R(8, "list_archive", "רשימת הארכיון"),
            R(8, "get_archived_version", "קריאת גירסה מהארכיון"),
            W(8, "restore_archived_version", "שחזור גירסה מהארכיון"),

            W(9, "add_system", "הוספת מערכת"),
            W(9, "rename_system", "שינוי שם מערכת"),
            W(9, "set_system_hidden", "הסתרה או שחזור של מערכת"),
            W(9, "add_system_owner", "הוספת אחראי מערכת"),
            W(9, "remove_system_owner", "הסרת אחראי מערכת"),
            W(9, "add_system_team_lead", "הוספת ראש צוות"),
            W(9, "remove_system_team_lead", "הסרת ראש צוות"),
            W(9, "add_tag", "הוספת תגית"),
            W(9, "rename_tag", "שינוי שם תגית"),
            W(9, "delete_tag", "מחיקת תגית"),
            R(9, "get_position_usage", "שימוש בתפקיד"),
            W(9, "add_position", "הוספת תפקיד"),
            W(9, "rename_position", "שינוי שם תפקיד"),
            W(9, "set_position_hidden", "הסתרה או שחזור של תפקיד"),
            W(9, "delete_position", "מחיקת תפקיד"),
            W(9, "set_settings_parameters", "פרמטרים כלליים"),
            W(9, "delete_system", "מחיקת מערכת"),
            W(9, "delete_system_owner", "מחיקת אחראי מערכת"),
            W(9, "delete_system_team_lead", "מחיקת ראש צוות"),

            R(10, "list_components", "רשימת רכיבים"),
            R(10, "get_component", "קריאת רכיב"),
            R(10, "get_component_definition", "הגדרת רכיב"),
            R(10, "get_component_block_types", "סוגי בלוקים"),
            W(10, "create_component", "יצירת רכיב"),
            W(10, "clone_component", "שכפול רכיב"),
            W(10, "update_component", "עדכון פרטי רכיב"),
            W(10, "set_component_hidden", "הסתרה או שחזור של רכיב"),
            W(10, "add_component_block", "הוספת בלוק לרכיב"),
            W(10, "update_component_block", "עדכון בלוק ברכיב"),
            W(10, "set_component_block_hidden", "הסתרה או שחזור של בלוק"),
            W(10, "move_component_block", "הזזת בלוק"),
            W(10, "set_component_fields", "שדות של קבוצת שדות"),
            W(10, "set_component_columns", "עמודות של טבלה"),
            W(10, "delete_component", "מחיקת רכיב"),
            W(10, "delete_component_block", "מחיקת בלוק"),
            W(10, "delete_component_part", "מחיקת שדה או עמודה מרכיב"),

            R(11, "get_version_components", "רכיבי הגירסה"),
            R(11, "get_version_component", "קריאת רכיב בגירסה"),
            W(11, "add_version_component", "הוספת רכיב לגירסה"),
            W(11, "remove_version_component", "הסרת רכיב מגירסה"),
            W(11, "set_version_component_value", "מילוי ערך ברכיב"),
            W(11, "add_version_component_row", "הוספת שורה לטבלת רכיב"),
            W(11, "update_version_component_row", "עריכת שורה בטבלת רכיב"),
            W(11, "set_version_component_row_hidden", "הסרה או שחזור של שורה בטבלת רכיב"),
            W(11, "delete_version_component", "מחיקת רכיב מגירסה"),
            W(11, "delete_version_component_row", "מחיקת שורה מטבלת רכיב")
        };

        private static readonly Dictionary<string, McpToolEntry> ByNameMap = All.ToDictionary(e => e.Name, System.StringComparer.Ordinal);

        /// <summary>The entry of a tool, or null for an unknown name.</summary>
        public static McpToolEntry? ByName(string name) => ByNameMap.TryGetValue(name, out McpToolEntry? e) ? e : null;

        /// <summary>{categories, tools:[{name, category, label, write}]} (the API method mcpToolCatalog).</summary>
        public static JsObject ToJs() => Js.Obj(("categories", Js.StringArray(Categories)), ("tools", new JsArray(All.Select(e => (JsValue)e.ToJs()))));
    }
}
