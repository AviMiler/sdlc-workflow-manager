# שרת MCP, שלב 6א: הגדרות ספריית הרכיבים

סטטוס: **הוחלף 2026-12-20: הכלים נבנו מחדש לבונה הרכיבים החופשי (MCP_PLAN §26); המסמך מתעד את הכלים הקודמים בלבד.** סטטוס: נבנה. אישור תכנית ויתר הבעלים; ההחלטות להלן בחירת הבנאי לפי MCP_PLAN §14 ("בחירת בנאי").

## 1. מה נבנה

19 כלים (81 ל-100). הפעולות מבוצעות בשם המשתמש הפעיל; ההרשאה `components.manage` נאכפת רק במאשר (authorizer) של ה-API. כתיבה: `dry_run`, `rev` לכל רכיב ערוך, `fileRev` לסידור מחדש, בלי `resolutions`.

| כלי | מה הוא עושה |
|---|---|
| `get_component_definition` | הגדרה מלאה של רכיב: סטטוסים, חלקים ועמודות, שדות נוספים, תבניות שמשתמשות בו, revs |
| `get_component_kinds` | סוגי הרכיבים, סוגי השדות הנוספים המותרים, מגבלות |
| `create_component` / `clone_component` | רכיב חדש (plan או form) או עותק עם מזהים חדשים |
| `update_component` | שם ותיאור (הסוג קבוע) |
| `set_component_hidden` | הסתרה ושחזור, עם אזהרה על תבניות שמפרטות אותו |
| `set_component_statuses` | רשימת הסטטוסים של plan (נשמרים מוסתרים, לא נמחקים) |
| `add/update/set_..._hidden/move_component_section` | חלקי plan ועמודותיהם |
| `add/update/set_..._hidden/move_component_field` | שדות נוספים של רכיב "מידע כללי" (form), `field:<fld>` |
| `add/update/set_..._hidden/move_environment` | סביבות; הקובץ נוצר בהוספה הראשונה |

`list_environments` מחזיר כעת גם `fileRev` (null כשאין קובץ).

## 2. החלטות (בחירת בנאי)

1. שינוי סוג רכיב: לא ניתן. SPEC §5.13 והמאשר קובעים שה-kind קבוע, ולכן אין ארגומנט `kind` ב-`update_component`.
2. סטטוס, עמודה או אפשרות שנשמרו אינם נמחקים לעולם: השמטה בקלט מסתירה אותם ומדווחת ב-`keptHidden` (כמו שלב 5).
3. סידור מחדש רק בין הנראים, מספור 10, 20, ...; `toIndex` מחוץ לטווח נדחה כ-`invalid`; `fileRev` ישן נותן `stale`.
4. שדה נוסף: רק הסוגים שהמאשר מתיר ל-form; `select` דורש אפשרות גלויה אחת; `options` על סוג אחר נדחה.
5. נימוקי שגיאה בעברית מועתקים מהעורך בדף (`FieldProblems`, `ColumnProblems`), הכלים והתיאורים באנגלית.
6. שני כלי קריאה נוספים (`get_component_definition`, `get_component_kinds`) כי `get_component` לא מחזיר revs ולא את הרכיבים המוסתרים.

## 3. קוד

- Domain: `Components/ComponentLibrary.cs`, `ComponentForm.cs`, `ComponentParts.cs` (העתק מ-JS).
- Mcp: `Presentation/ComponentView.cs`, `Tools/Components/*` (LibraryWriter, LibraryAccess, ComponentReadTools, ComponentTools, ComponentPlanTools, ComponentFieldTools, EnvironmentTools, ComponentLibraryTools).
- משותפים שנגעו בהם: `Program.cs` (שורת רישום אחת), `ReadTools.cs` (`fileRev`), `NotebookAccess.cs` (`Options` הפך internal).

## 4. בדיקות

- פריטי parity: `tools/parity/componentCases.js` מייצר `server/tests/parity/components.json` (125 מקרים); `ComponentParityTests` משחזר ב-C#.
- `ComponentPartsTests` (5), `ComponentLibraryTests` (10, מול ה-API האמיתי עם אכיפה ו-`components.manage`: יצירה, שינוי שם, הסתרה, סטטוסים, חלקים, שדות, סביבות, שיבוט, forbidden גם ב-dry_run, מרוץ ל-conflict, קובץ פגום).
- Golden: `GoldenComponentTests` מול `server/tests/parity/mcp-golden/components/`; `tests/mcpComponents.test.js` בודק שהדף קורא את הקבצים ושהם עוברים את בדיקות התוכן של המאשר.
- smoke: `tests/smoke/mcpSmoke.js`, בדיקה חדשה וספירת הכלים 100.

## 5. תוצאות

`dotnet test` כל הפתרון: 0 כשלים (Domain 7824, Mcp 123, Web 97, Application 79, Infrastructure 72, Api 19). `node tests/run.js`: 1888 עברו, 0 נכשלו. `node tests/smoke/mcpSmoke.js`: 16 בדיקות עברו. לא נבדק: לקוח MCP אמיתי, זמני ריצה 8-10 במחשב זה.
