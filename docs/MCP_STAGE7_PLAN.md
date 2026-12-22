# שלב 7 ב-MCP: הגדרות (מערכות, תפקידי צוות, תגיות, פרמטרים)

נכתב ונבנה ברצף אחד (אישור תוכנית נוותר עליו הבעלים; החלטות לפי MCP_PLAN §14). מקור: MCP_STAGE5_PLAN §6 שורה 7.

## 1. היקף

- מערכות (products) ובעלי מערכת (owners).
- תפקידי צוות (`settings.roles` / `positions`, לא תפקידי הרשאות).
- תגיות.
- `archiveAfterDays`, `refreshSeconds`.

מחוץ להיקף, גם לא דרך הסוכן: ניהול הרשאות (תפקידי הרשאה, מתג `enforcement`, אישור משתמשים, `versionManagerGrants`) והחלפת תיקיית הנתונים. שום כלי לא כותב ל-`users.json` או ל-`permissions.json`.

## 2. מקור המסך

js/model/settings.js (addProduct, addTag, rename*, setProductHidden, setRoleHidden, deleteTag, deleteRole, validateParams, ownerPath, ownerContent, roleUsage...) ו-js/ui/settings. הלוגיקה הועתקה ל-C# ב-`VersionTracker.Domain/Settings/SettingsOps.cs`, עם בדיקות זהות מול JS.

## 3. הכלים (14 חדשים, 81 עד 95)

| כלי | פעולה | rev | הערות |
|---|---|---|---|
| get_settings (מורחב) | קריאה | | מערכות עם בעלים, תפקידים, תגיות, פרמטרים, effective, limits, revs |
| add_system | הוספה | | שם ייחודי (ללא רגישות לאותיות) |
| rename_system | שינוי שם | כן | שם תפוס נדחה (`duplicate`) |
| set_system_hidden | הסתרה/שחזור | כן | |
| add_system_owner / remove_system_owner | בעלים | | מערכת גלויה, משתמש פעיל וגלוי; הסרה היא הסתרה, אזהרה על הבעלים האחרון |
| add_tag | הוספה | | |
| rename_tag | שינוי שם | כן | |
| delete_tag | מחיקה | כן | confirm, destructive; מחזיר כמה גרסאות פעילות מחזיקות בתגית |
| get_position_usage | קריאה | | משתמשים, תבניות, גרסאות |
| add_position | הוספה | | שם בלבד; מזהה `pos_` + 8 נוצר בשרת (2026-12-22); שם כפול נדחה |
| rename_position / set_position_hidden | | כן | שינוי לשם של תפקיד אחר נדחה (2026-12-22); הסתרה מחזירה שימוש |
| delete_position | מחיקה | כן | confirm, destructive; חסומה כשבשימוש (`in_use`) גם ב-dry_run |
| set_settings_parameters | פרמטרים | | archiveAfterDays שלם >= 1, refreshSeconds >= 5 |

כללי יסוד כבשלבים הקודמים: פועל בשם המשתמש, ה-authorizer הוא האכיפה היחידה (products.manage למערכות, בעלים ותגיות; settings.manage לתפקידי צוות ופרמטרים), dry_run בכל כתיבה, שמות ותיאורים באנגלית.

## 4. החלטות

- הוספות ובעלים מבוססי מצב (בלי rev), שינוי שם/הסתרה/מחיקה עם rev של הרשימה: עיקרון "לא דורסים".
- קובץ schema 2 נכתב ל-`positions`; מראה `roles` הקפוא לא נוגע.
- בעלים: הסרה מסתירה, לא מוחקת; אין שינוי בעלים במערכת מוסתרת.
- מחיקת תפקיד צוות נחסמת בשימוש, ספירת קבצים לא קריאים מדווחת.
- מחיקת תגית לא נוגעת בגרסאות (המזהה נשאר שם, כמו במסך).
- קובץ ללא `tags`/`owners`/פרמטרים נתמך; ערך שווה לברירת המחדל הוא `unchanged`.

## 5. בדיקות ותוצאות

- זהות JS/C#: tools/parity/settingsCases.js מייצר server/tests/parity/settings.json, 4241 מקרים (SettingsParityTests).
- SettingsTests (13): revs, מערכות, בעלים, תגיות, תפקידים, schema 2, פרמטרים, authorizer, מירוץ, כתיבה לקובץ אחד בלבד.
- Golden: server/tests/parity/mcp-golden/settings/ (GoldenSettingsTests) ו-tests/mcpSettings.test.js (5 בדיקות, כולל מסך ההגדרות).
- mcpSmoke: בדיקה חדשה, 95 כלים.
- תוצאות: dotnet test (net6.0 בלבד מותקן) 0 כשלים (Domain 11935, Mcp 126); `node tests/run.js` 1888 עברו; mcpSmoke 16 בדיקות.
