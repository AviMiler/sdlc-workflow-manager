// The permission catalog (port of the constants of js/model/permissions.js): the 18 objects with their group, Hebrew label, description and scope, the implied objects (components.manage and mcp.manage come with permissions.manage), the seed roles and a fresh config/permissions.json.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Permissions
{
    /// <summary>One catalog object. Scope: G global, V version (inherited from its system), P system, PV system or version.</summary>
    public sealed record CatalogObject(string Id, string Group, string Label, string Description, string Scope);

    /// <summary>A seed role.</summary>
    public sealed record SeedRole(string Id, string Name, IReadOnlyList<string> Objects);

    /// <summary>Catalog constants, same order as PERMISSIONS_DESIGN §6.</summary>
    public static class PermissionCatalog
    {
        /// <summary>The five groups.</summary>
        public static readonly string[] Groups = { "גירסאות", "ארכיון", "תבניות", "הגדרות", "הרשאות" };

        /// <summary>The 18 objects in catalog order.</summary>
        public static readonly IReadOnlyList<CatalogObject> Catalog = new[]
        {
            new CatalogObject("version.meta.edit", Groups[0], "עריכת פרטי גירסה", "שם, מספר, תאריכים והערות, Jira", "V"),
            new CatalogObject("version.status.set", Groups[0], "שינוי סטטוס", "שינוי סטטוס הגירסה, חוץ משחרור", "V"),
            new CatalogObject("version.release", Groups[0], "שחרור גירסה", "מעבר לסטטוס \"שוחרר\"", "V"),
            new CatalogObject("version.gate.override", Groups[0], "עקיפת שער שחרור", "שחרור למרות אזהרת שער השחרור", "V"),
            new CatalogObject("version.structure.edit", Groups[0], "עריכת מבנה גירסה", "שלבים ושדות בטאב \"מבנה\"", "V"),
            new CatalogObject("version.rules.edit", Groups[0], "עריכת כללי אכיפה בגירסה", "כללי האכיפה ברמת הגירסה", "V"),
            new CatalogObject("version.screens.edit", Groups[0], "מסכים מקושרים", "מסכים מקושרים", "V"),
            new CatalogObject("version.archive", Groups[1], "ארכיון ושחזור", "מסך הארכיון ושחזור גירסה לפעילות", "V"),
            new CatalogObject("template.view", Groups[2], "צפייה בתבניות", "צפייה ברשימת התבניות ובתוכנן", "G"),
            new CatalogObject("template.create", Groups[2], "יצירת תבניות", "יצירה ושכפול של תבנית", "G"),
            new CatalogObject("template.edit", Groups[2], "עריכת תבניות", "עריכה, הסתרה ושחזור של תבנית", "G"),
            new CatalogObject("products.manage", Groups[3], "ניהול מערכות ותגיות", "הוספה, שינוי שם והסתרה של מערכת; קביעת כלל הסיכון של מערכת; הוספה, שינוי שם ומחיקה של תגית", "G"),
            new CatalogObject("settings.manage", Groups[3], "ניהול תפקידים והגדרות", "תפקידים (הוספה, שינוי שם, הסתרה, מחיקה) ופרמטרים כלליים", "G"),
            new CatalogObject("components.manage", Groups[3], "ניהול ספריית רכיבים", "יצירה, עריכה והסתרה של רכיבים בספרייה", "G"),
            new CatalogObject("permissions.manage", Groups[4], "ניהול הרשאות", "רולים, אובייקטי רול, תפקיד לרול, משתמשים ואכיפה", "G"),
            new CatalogObject("mcp.manage", Groups[4], "ניהול כלי AI (MCP)", "הדלקה וכיבוי של כלי ה־MCP, סימון כלים שדורשים אישור והסבר לכל אחד", "G"),
            new CatalogObject("members.manage", Groups[4], "ניהול חברות", "שיוך משתמשים למערכת", "PV"),
            new CatalogObject("scope.all", Groups[4], "גישה לכל המערכות והגירסאות", "עוקף חברות: פועל בכל הגירסאות (צפייה פתוחה לכולם)", "G")
        };

        /// <summary>The object ids in catalog order.</summary>
        public static readonly IReadOnlyList<string> ObjectIds = Catalog.Select(o => o.Id).ToList();

        /// <summary>Objects a role holds automatically with another: object -> the object that grants it.</summary>
        public static readonly IReadOnlyList<KeyValuePair<string, string>> Implied = new[] { new KeyValuePair<string, string>("components.manage", "permissions.manage"), new KeyValuePair<string, string>("mcp.manage", "permissions.manage") };

        /// <summary>The four seed roles.</summary>
        public static readonly IReadOnlyList<SeedRole> SeedRoles = new[]
        {
            new SeedRole("role_admin", "מנהל הרשאות", ObjectIds.ToList()),
            new SeedRole("role_lead", "ראש צוות", Catalog.Where(o => o.Id.StartsWith("version.", System.StringComparison.Ordinal) || o.Group == Groups[2] || o.Id == "members.manage").Select(o => o.Id).ToList()),
            new SeedRole("role_contributor", "תורם", new[] { "template.view" }),
            new SeedRole("role_viewer", "צופה", new[] { "template.view" })
        };

        /// <summary>The catalog entry of an id, or null.</summary>
        public static CatalogObject? ById(string id) => Catalog.FirstOrDefault(o => o.Id == id);

        /// <summary>withImplied: a role's stored objects plus the objects they grant automatically.</summary>
        public static List<JsValue> WithImplied(JsArray objects)
        {
            var out_ = objects.Items.ToList();
            foreach (var kv in Implied)
            {
                if (!JsProps.Includes(out_, new JsString(kv.Key)) && JsProps.Includes(objects.Items, new JsString(kv.Value))) out_.Add(new JsString(kv.Key));
            }
            return out_;
        }

        /// <summary>impliedBy: the object that grants objectId automatically to a role holding `objects`, or null. A string `objects` is searched as text (String.indexOf).</summary>
        public static string? ImpliedBy(JsValue? objectId, JsValue? objects)
        {
            string key = JsProps.Key(objectId);
            string? grantor = Implied.Where(kv => kv.Key == key).Select(kv => kv.Value).FirstOrDefault();
            if (grantor is null) return null;
            bool found = objects switch
            {
                JsArray a => JsProps.Includes(a.Items, new JsString(grantor)),
                JsString s => s.Value.Contains(grantor),
                _ when !Js.Truthy(objects) => false,
                _ => throw new JsTypeError("objects.indexOf is not a function")
            };
            return found ? grantor : null;
        }

        /// <summary>seedPermissions: a fresh config/permissions.json (enforcement off, the seed roles assigned to nobody, no mappings or memberships).</summary>
        public static JsObject SeedPermissions(Actor actor, string now)
        {
            var list = new JsArray(SeedRoles.Select(r => (JsValue)Js.Obj(("id", r.Id), ("name", r.Name), ("objects", Js.StringArray(r.Objects)), ("hidden", false))));
            return Js.Obj(
                ("schemaVersion", 1), ("enforcement", "off"), ("roles", ElementModel.NewElement(Js.Obj(("list", list)), actor, now)),
                ("positionRoles", new JsObject()), ("memberships", new JsObject()));
        }
    }
}
