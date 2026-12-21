# שרת MCP, שלב 6ב: רכיבי הגירסה

סטטוס: **הוחלף 2026-12-20: הכלים נבנו מחדש לבונה הרכיבים החופשי (MCP_PLAN §26); המסמך מתעד את הכלים הקודמים בלבד.** סטטוס: נבנה. אישור תכנית ויתר הבעלים; ההחלטות להלן בחירת הבנאי לפי MCP_PLAN §14 ("בחירת בנאי"). הרכיבים בספרייה (שלב 6א) נערכים בכלים של 6א; כאן הצד של הגירסה: הרכיבים שבמחברת, התוכנית והרשומות שלה, "מידע כללי", והעתקת תוכנית מגירסה אחרת (SPEC §5.13).

## 1. מה נבנה

15 כלים (115 ל-130). הפעולות בשם המשתמש הפעיל; ההרשאה (חבר צוות או מנהל, נעילת גירסה ששוחררה או בוטלה) נאכפת רק במאשר של ה-API, גם ב-`dry_run`. כתיבה: `dry_run`, `note`, `rev` לכל אלמנט קיים, בלי `resolutions`, בלי `confirm` ובלי מחיקה (הסרה = `hidden`).

| כלי | מה הוא עושה |
|---|---|
| `get_version_components` | רשימת הרכיבים של הגירסה כמו הטאבים (גם שהוסרו), `rev` לכל רשומה ברשימה, מה כל טאב (shown, removed, hidden-in-library, unavailable עם הסיבה), מה ש"+" מציע, ההצעה "חדש בתבנית", נעילה |
| `get_version_plan` | תוכנית אחת כמו הטאב: סטטוסים, סביבות, התקדמות לכל סביבה, חלקים עם עמודות ורשומות ממוספרות (`rev`, תאים, אחראי, סטטוס בכל סביבה), הסינונים של המסך, `recordRevs` |
| `get_version_form` | "מידע כללי": שלושת שדות הבסיס הנערכים בגירסה ושדות נוספים, עם ערך (`rev`) או שורות |
| `list_plan_copy_sources` | הגירסאות (חיות וארכיון) שאפשר להעתיק מהן, כמו חלון ההעתקה |
| `add_version_component` / `remove_version_component` | "+" ו"הסרת רכיב": `components.<cmp>` = {order, hidden} |
| `add_plan_record` / `update_plan_record` / `set_plan_record_hidden` / `move_plan_record` | שורות התוכנית: `cmp:<cmp>.rec:<rec>` |
| `copy_version_plan` | "העתקת תוכנית מגירסה אחרת" (הוספה או החלפה) |
| `set_form_field_value` | ערך יחיד: `cmp:<cmp>.field:<fld>` = {data} |
| `add_form_row` / `update_form_row` / `set_form_row_hidden` | שורות רשימה (קישורים, סיכונים): `….entries.<row>` |

## 2. החלטות (בחירת בנאי)

1. **רשימת הרכיבים:** שני כלים (הוספה, הסרה) ולא כלי אחד של הסתרה, כדי שלכל אחד תיאור, בדיקות והרשאה משלו. `rev` = ה-`rev` של רשומת הרשימה (`null` לרכיב שמעולם לא היה ברשימה). הסרה בלי `confirm`: הנתונים נשמרים והחזרה דרך `add_version_component` (כמו כל הסתרה בשלבים קודמים). רכיב מוסר שמוחזר שומר את מקומו.
2. **מה מותר להוסיף:** רק מה שה"+" מציע (רכיב גלוי וקריא בספרייה שהגירסה לא מציגה). רכיב "מידע כללי" שני, רכיב מוסתר בספרייה או לא קריא = `invalid`; מזהה שאינו בספרייה = `not-found`; כבר ברשימה = `unchanged`. רכיב שאינו בתבנית של הגירסה מותר (המסך מציע אותו).
3. **טאב בלבד:** כלי תוכנית וטופס עובדים רק ברכיב שיש לו טאב (ברשימה, לא הוסר, קריא וגלוי בספרייה, מהסוג של הכלי); אחרת `not-found` (לא ברשימה) או `invalid` עם הסיבה. הסרה אפשרית גם לרכיב לא קריא (המסך מציע "הסרת הרכיב").
4. **רשומות תוכנית:** הוספה בלי `rev` (שני סוכנים לא מתנגשים), בסוף החלק (`order` = הגדול + 10), רשומה ריקה מותרת כמו במסך. עדכון ממזג רק את המפתחות שנשלחו (תאים לפי מזהה עמודה, `null` מנקה; סביבות לפי מזהה, `null` מאפס לברירת המחדל = המפתח נמחק). חייב לפחות מפתח אחד מ-`cells` / `responsible` / `status`.
5. **תאים:** אותה בדיקה כמו עורכי התאים של רשימת טבלה (`RowPayload` עם עמודות החלק): טקסט, מספר, תאריך אמיתי, אפשרות גלויה, משתמש קיים, קישור `{url,label}`; עמודה מוסתרת או לא קיימת = `invalid` עם `problems`.
6. **אחראי וסטטוס:** אחראי = משתמש רשום ופעיל (הנוכחי נשאר תקף); סטטוס רק בסביבה גלויה ובסטטוס של התוכנית (מוסתר רק אם כבר שמור ברשומה).
7. **רשומה שהוסרה:** אי אפשר לערוך או להזיז אותה (המסך מציג אותה לשחזור בלבד); `set_plan_record_hidden` מחזיר. רשומה בחלק מוסתר או שלא בתוכנית לא נערכת.
8. **סידור:** `toIndex` בין הרשומות הגלויות של החלק (0 = ראשון); מחוץ לטווח = `invalid`; אותו מקום = `unchanged`; נכתב רק `order` של הרשומה שהוזזה (`moveOrder` של המסך). רשומה לא עוברת בין חלקים.
9. **קריאה:** כמו המסך: מספור מתחיל מ-1 בכל חלק (שהוסרה בלי מספר), ההתקדמות על הרשומות הגלויות בחלקים גלויים, סינון (`responsible` כולל `me`, `env`, `status`). `recordRevs` = {רשומה: rev} לכל הרשומות הגלויות בתוכנית, בלי קשר לסינון.
10. **"מידע כללי":** `set_form_field_value` לשדות עם ערך יחיד (טקסט המטרה `fld_basepurp` והשדות הנוספים text, textarea, date, person, link, select), עם בדיקות המטען של שלב 3 (`ValuePayload`); רשימות (קישורים `fld_baselnks`, סיכונים `fld_baserisk`, ושדות `list_links` / `list_risks`) בכלי השורות, כמו `add_list_row` של שלב 3. שדה נוסף מוסתר = `not-found`. תאריכים, אחראים, צוות, Jira והערות הבסיס אינם שדות כאן אלא פרטי הגירסה (`get_version`, כלי הפרטים). אין נעילת תלות ואין "לא רלוונטי" או "אין תוכן" (אין כאלה במסך).
11. **העתקה:** כלי אחד במקום שני שלבי החלון: `list_plan_copy_sources` ואז `copy_version_plan` (ה-`dry_run` מחזיר את התצוגה המקדימה: סך, חלקים, דולג, תאים שדולגו, אחראים שנוקו, פגומים, הוסרו במקור). מקור: `sourceFile` (חי) או `sourceArchive` (`archive/<שנה>/<קובץ>`), בדיוק אחד; הגירסה עצמה נדחית. `mode`: `append` (ברירת מחדל) או `replace`. אין מה להעתיק = `invalid` עם התצוגה. בגירסת המקור לא נכתב דבר.
12. **`replace` דורש `recordRevs`:** לגירסה אין `rev` ברמת הקובץ (`fileRev` ב-`get_version` תמיד `null`), ו"החלפה" מסתירה את כל הרשומות הגלויות. לכן הסוכן מוסר את `plan.recordRevs` שקרא, והכלי מחזיר `stale` (עם `notSeen`, `changed`, `noLongerVisible`) אם משהו נוסף, השתנה או הוסר מאז. בלי `recordRevs` = `invalid`. (חלופות: `confirm` בלבד; דרישת קובץ חדש כמו `fileRev` שאינו קיים.) תוכנית ריקה: `replace` מתנהג כ-`append` עם הערה.
13. **סדר מקורות:** יש תוכנית קודם, אחר כך אותה מערכת, חי לפני ארכיון, ואז לפי שם (כמו `compareRows` של החלון); `onlyWithPlan` (ברירת מחדל true) מסנן גירסאות בלי תוכנית.
14. **נעילה:** גירסה ששוחררה או בוטלה: המאשר דוחה כל כתיבת רכיב (`forbidden`), גם ללא אכיפה וגם ב-`dry_run`; כלי הקריאה מחזירים `locked`. אין בדיקה מקומית נוספת.
15. **שם מרחב:** `VersionTracker.Mcp.Tools.VersionComponentTools` (לא `…VersionComponents`, שמסתיר את המחלקה `Domain.Components.VersionComponents` בכל הקוד שקורא `VersionComponents.IsLocked`).
16. **קבצים:** תיקיית הקוד `Tools/VersionComponents` (לפי הבקשה), הרישום ב-`Program.AllTools` דרך `VersionComponentSet`.

## 3. קוד

- Domain `Components/`: `LibraryIndex.cs` (`fromEntries`, `definitions`, סעיפים, סטטוסים, סביבות), `VersionComponentList.cs` (`entries`, `nextOrder`, `tabs`, `hasForm`, `addable`, `suggestion`, `idsOf`), `PlanRecords.cs` (קריאה, מספור, `newRecord`, `moveOrder`, סטטוס, סינון, התקדמות), `PlanCopy.cs` (`plan`, `apply`), `FormData.cs` (`itemOf`, `holderOf`, שדות הבסיס והנוספים). `VersionComponents.cs` קיים (isListed, isLocked, visibleContent).
- Mcp: `Presentation/VersionComponentView.cs`; `Tools/VersionComponents/` (`VersionComponentAccess`, `VersionComponentWriter`, `VersionComponentReadTools`, `VersionComponentListTools`, `PlanRecordTools`, `PlanCopyTools`, `FormFieldTools`, `VersionComponentSet`).
- משותפים שנגעו בהם: `Program.cs` (שורת רישום), `FieldAccess.CheckRev` (פרמטר `reread` להודעת ההתנגשות).

## 4. בדיקות

- **זהות מול ה-JS:** `tools/parity/versionComponentCases.js` מייצר `server/tests/parity/version-components.json` (1023 מקרים: אינדקס הספרייה, רשימת הרכיבים, הרשומות, מספור, סדר, סטטוס, סינון, התקדמות, `moveOrder`, העתקה, ערכי הטופס); `VersionComponentParityTests` משחזר ב-C#. רץ ב-`TZ=Asia/Jerusalem`.
- **כלים מול ה-API האמיתי:** `VersionComponentTests` (5): הרשימה (הוספה, הסרה, שחזור, טופס שני), רשומות (הוספה, עדכון, סידור, הסתרה, סינון, סירובים), "מידע כללי" (ערכים ושורות), העתקה (חיה וארכיון, הוספה והחלפה עם `recordRevs`), נעילת גירסה מבוטלת.
- **Golden:** `GoldenVersionComponentTests` כותב ל-`server/tests/parity/mcp-golden/version-components/` (גירסה, קבצי הספרייה, ופלט שלושת כלי הקריאה); `tests/mcpVersionComponents.test.js` פותח אותם בקוד המודל של הדף ובודק גם את בדיקות התוכן של המאשר.
- **עשן:** `tests/smoke/mcpSmoke.js` בדיקה חדשה (תוכנית, רשומות, טופס, העתקה והחלפה, נעילה) וספירת הכלים 130.

## 5. תוצאות

ראו MCP_PLAN §25.
