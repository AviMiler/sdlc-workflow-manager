# תוכנית: שרת ‎.NET (C#) מעל תיקיית הנתונים, בדרך ל־Mongo

סטטוס: **מאושר על ידי בעל המוצר (2026-12-17).** שלב א נבנה ונבדק (2026-12-17, §10). שלב ב1 נבנה ונבדק (2026-12-18, §11). שלב ב2 נבנה ונבדק (2026-12-18, §12). שלב ג נבנה ונבדק (2026-12-18, §13). הבא: שלב ד.

## 1. החלטות בעל המוצר (2026-12-17)

- השרת נכתב **כולו ב־C#**, עם הפרדה נקייה בין שכבות, "כאילו כותבים הכול מחדש, יעלה כמה שיעלה". לא מריצים את קובצי ה־JS בתוך ‎.NET.
- **‎.NET 6 עד החדשה ביותר:** הפרויקטים מכוונים ל־`net6.0` (רק API שקיים ב־6) עם `RollForward=LatestMajor`, והבדיקות רצות על כל runtime מותקן (6, 8, 9, 10). runtime של ‎.NET 6 יותקן במחשב הפיתוח לצורך הבדיקות.
- בשלב הזה השרת עובד מול **אותה תיקייה ואותם קובצי JSON**. Mongo בהמשך, כמימוש נוסף של שכבת האחסון.
- **מצב התיקייה (בלי שרת) נשאר** במקביל, עד שהשרת ירוץ במכונה מרכזית וכולם יעברו אליו.

## 2. התמונה

```
מצב תיקייה (היום, נשאר):  דפדפן: UI → storage.js + authorize.js (JS) → תיקייה
מצב שרת:                   דפדפן: UI → httpStore.js ─HTTP─→ שרת C#: Api → Application → Domain
                                                                     ↓
                                                              Infrastructure: תיקייה (היום) / Mongo (בהמשך)
```

## 3. שכבות

```
server/
  VersionTracker.sln
  src/
    VersionTracker.Domain          כללים טהורים, בלי IO ובלי תלויות: אלמנטים ו־rev, נתיבים, מזהים, סכמה,
                                   מיזוג והתנגשויות, צוות, הרשאות (קטלוג, דרישות, הערכה, מניעת נעילה),
                                   נעילת רכיבים בגירסה משוחררת, ברירות מחדל של settings/users
    VersionTracker.Application     תהליכים: StorageService (קריאה מסווגת, אלגוריתם השמירה, יצירה, מחיקה,
                                   migrate, loadDir), Authorizer, אתחול תיקייה, זיהוי משתמש.
                                   מגדיר את IDocumentStore ולא יודע אם מתחתיו תיקייה או Mongo
    VersionTracker.Infrastructure  FileDocumentStore (תיקייה), PathGuard, נעילה לכל נתיב. בהמשך: MongoDocumentStore
    VersionTracker.Api             ASP.NET Core minimal API: endpoints, זיהוי משתמש מכותרת, מיפוי שגיאות,
                                   CORS לפי רשימה, הגדרות (תיקיית נתונים, פורט, כתובת האזנה, מקורות מותרים).
                                   השרת מחזיר נתונים בלבד: לא מגיש tracker.html/js/css (בעל המוצר)
    VersionTracker.Web             אתר מקומי שמגיש את הדף (tracker.html, js/, css/, assets/) למצב שרת. לא תלוי בשום שכבה,
                                   לא קורא נתונים ולא מעביר בקשות ל־API (שלב ג, §13)
  tests/                           בדיקות לכל שכבה + בדיקות זהות מול ה־JS (§6)
```

כיוון התלויות: Api → Application → Domain, ו־Infrastructure → Application. ה־Domain לא תלוי בשום דבר. ‏Web לא תלוי באף פרויקט.

**ממשק האחסון (`IDocumentStore`) ברמת מסמך, לא ברמת קובץ**, כדי ש־Mongo ייכנס בלי לשנות את ה־Application: קריאה (טקסט + אסימון גרסה), רשימת תיקייה (שם, אסימון שינוי, גודל), כתיבה, יצירה רק אם לא קיים (אטומית), מחיקה, קיום. בתיקייה האימות אחרי כתיבה נשאר כמו היום. ב־Mongo אפשר יהיה להחליף אותו בכתיבה מותנית בגרסה.

## 4. כללים שלא משתנים

- **פורמט הקבצים זהה לחלוטין.** הדפדפן במצב תיקייה ממשיך לקרוא ולכתוב את אותם קבצים. JSON עם הזחה של 2 רווחים, עברית כתווים רגילים (לא `\uXXXX`), שדות לא מוכרים נשמרים כמו שהם, סדר המפתחות נשמר.
- **תשובות ה־API זהות למה שה־store של ה־JS מחזיר** (אותם `status`/`state`/`reason`), כדי שה־UI לא יצטרך לטפל במקרים חדשים.
- **אין כישלון שקט.** כל שגיאה מגיעה ללקוח עם הודעה, והשינויים נשארים בטופס.
- תור כתיבה לכל נתיב: שמירות לאותו קובץ רצות בזו אחר זו. זה סוגר את הסיכון המוכר של שתי שמירות בתוך שנייה, לכל מי שעובד דרך השרת.
- בדיקת נתיבים בשרת: רק `config/`, `versions/`, `templates/`, `archive/`, `components/`, רק `.json`, בלי `..`.

## 5. ה־API

`POST /api/<method>` עם JSON, תשובה JSON. `GET /api/health` מחזיר `{ok, mode:'server', version}` והדפדפן משתמש בו כדי לזהות שהוא רץ מול שרת.

מתודות: `readJson`, `save`, `createDocument`, `writeVerified`, `remove`, `loadDir`, `list`, `exists`, `migrate`, `initializePermissions`.
- `loadDir` מקבל `{dir, known:{file:[token,size]}}` ומחזיר רק מה שהשתנה.
- `remove` שנדחה מחזיר `{error:{name:'ForbiddenError', message, verdict}}`.
- זהות: כותרת `X-VT-User` עם מזהה המשתמש, והשרת בונה את ה־actor מ־`config/users.json`. זה אותו מודל אמון של היום. אימות אמיתי הוא שלב נפרד.
  - קריאה לא דורשת כותרת. כתיבה בלי כותרת, עם מזהה לא חוקי (`^[a-z0-9_]{1,64}$`) או עם משתמש שאין לו רשומה: `401 UnauthenticatedError`.
  - רשומה קיימת, בכל סטטוס (ממתין, נדחה, מוקצה, מוסתר): ה־actor הוא המזהה והשם מהרשומה. `actor` שנשלח בגוף הבקשה מתעלמים ממנו.
  - אין רשומה: מותר רק רישום עצמי, כלומר `save` של `config/users.json` שה־dirty שלו מוסיף את `user:<id>` של אותו משתמש, עם `actorName` לא ריק.
- תשובות: מה שה־JS מחזיר יוצא `200` כמו שהוא. מה שה־JS זורק יוצא `{error:{name, message[, verdict]}}`: `400 BadRequestError` (גוף או נתיב לא חוקיים), `401 UnauthenticatedError`, `403 ForbiddenError` עם `verdict`, `404 NotFoundError` (וגם `UnknownMethodError` למתודה לא מוכרת), `500 TypeError`/`Error`. `remove` מצליח מחזיר `{}`. `initializePermissions` (גוף ריק, משתמש מזוהה) מחזיר `{permissions, settings, users}` כמו `authorize.initialize`.
- `loadDir` מחזיר `{entries, unchanged}`: `entries` = קבצים חדשים או שהשתנו (`{file, path, state, doc?, error?, lastModified, size}`), `unchanged` = שמות. האסימון הוא זמן השינוי באלפיות שנייה, והגודל בבתים.
- **השרת לא מגיש את הדף** (בעל המוצר: "השרת צריך רק לשלוח נתונים"). דפדפן שפותח את הדף ממקור אחר צריך להופיע ב־`AllowedOrigins` (ברירת מחדל ריקה = אין גישה ממקור אחר). **הוחלט (בעל המוצר, 2026-12-18):** במצב שרת הדף מוגש מאתר מקומי נפרד (`VersionTracker.Web`, ‏§13) על localhost, ולא נפתח מ־`file://`. לכן המקור `null` לעולם לא מותר. סקריפט ההפעלה רושם ב־`AllowedOrigins` את שתי הכתובות של האתר המקומי (`localhost` ו־`127.0.0.1`).

## 6. שני מימושים של אותם כללים: בדיקות זהות

הדפדפן ממשיך להשתמש בכללי ה־JS כדי להסתיר ולנעול במסך, והשרת אוכף בכללי ה־C#. כדי ששניהם לא ייפרדו:
- סקריפט Node (`tools/parity/generate.js`) מריץ את קוד ה־JS על סט תרחישים ושומר קלט ותוצאה ב־`server/tests/parity/*.json`.
- בדיקות C# קוראות את אותם קבצים ומוודאות שהמימוש ב־C# מחזיר אותה תוצאה.
- כל שינוי בכללי ה־JS מחייב לייצר מחדש את הקבצים. בדיקת C# שנכשלת = הכללים נפרדו.

## 7. שלבים

| שלב | תוכן | סיום = |
|---|---|---|
| **א. יסוד** | פתרון ושכבות; Domain: אלמנטים, נתיבים, מזהים, סכמה, מיזוג; StorageService מלא עם Authorizer שמתיר הכול; FileDocumentStore, PathGuard, נעילה לכל נתיב; כל ה־API; בדיקות זהות למיזוג, לסכמה ולנתיבים | בדיקות עוברות על כל runtime מותקן; השרת עולה מול תיקייה זמנית ושומר גירסה |
| **ב1. הרשאות: הליבה** | Domain: משתמשים, צוות, קטלוג ההרשאות, הרשאות מנהל, גישה לגירסה, דרישות לשמירה של גירסה, תבנית, settings, users ו־permissions, דרישות ליצירת תבנית וקובץ הגדרות, שער השחרור, מניעת נעילה; Authorizer אמיתי ב־DI; דחייה של כל מה ששייך ל־ב2 ושל נתיב שהאותיות שלו לא תואמות (§11) | בדיקות הזהות של ההרשאות עוברות (§11) |
| **ב2. הרשאות: השאר** | רשימות צד, ספריית רכיבים (כולל נעילת רכיבים בגירסה משוחררת או מבוטלת), יצירת גירסה, העברה לארכיון ושחזור (העובדות מהעותק השני בדיסק); migrate ו־initializePermissions; בדיקות זהות לכל אלה. **נבנה 2026-12-18 (§12).** | תרחישי ההרשאות של בדיקות ה־JS עוברים גם ב־C#, בלי דחיות `not-implemented` |
| **ג. הדפדפן** | `js/ui/httpStore.js` (אותו ממשק כמו createStorage), זיהוי מצב ב־`app.js`, דילוג על בחירת תיקייה, הסתרת "החלפת תיקייה", ציון המצב במסך; האתר המקומי `VersionTracker.Web` וסקריפט ההפעלה. **נבנה 2026-12-18 (§13).** | בדיקות ה־UI הקיימות עוברות במצב תיקייה; בדיקת עשן מול שרת |
| **ד. בדיקה ידנית ותיעוד** | בעל המוצר מריץ מול עותק של הנתונים ב־Chrome; SPEC, PROJECT_MAP, הוראות הפעלה | אישור בעל המוצר |

**עד הבדיקה של בעל המוצר בשלב ד השרת לא רץ מול נתונים אמיתיים.** מאז שלב ב2 הוא אוכף את כל כללי ההרשאות (§12), והאזהרה בהפעלה אומרת שאסור להריץ אותו מול נתונים אמיתיים עד הבדיקה הזאת.

## 8. מחוץ לתוכנית

Mongo, אימות משתמשים, הרצה על מכונה מרכזית, HTTPS, MCP, שינוי מבנה הנתונים.

## 9. סיכונים

1. **‎.NET 6 לא מקבל עדכוני אבטחה מנובמבר 2024.** הקוד ירוץ עליו, אבל בשרת אמיתי עדיף runtime נתמך.
2. **שני מימושים של הכללים.** בדיקות הזהות (§6) הן ההגנה. בלעדיהן ההבדלים יתגלו רק בשימוש.
3. **שני מצבים במקביל.** תור הכתיבה לא מגן מפני מי שכותב ישירות לתיקייה.
4. **האם מותר להריץ שרת ‎.NET בסביבת העבודה, והיכן?** נדרש לפני הרצה אמיתית, לא לפני הבנייה.
5. **נתיבים בלי הבחנה בין אותיות גדולות וקטנות (Windows).** `versions/A.json` ו־`versions/a.json` הם אותו קובץ. הנעילה לכל נתיב כבר משווה בלי הבחנה, ו־PathGuard דורש שם תיקייה עליונה מדויק. אבל כללי ההרשאות של שלב ב משווים נתיבים כמחרוזות. בשלב ב צריך לנרמל את הנתיב לפני ההרשאה, או לדחות נתיב שהאותיות שלו לא תואמות לקובץ הקיים, אחרת אפשר לעקוף כלל שנכתב לנתיב מסוים. **טופל בשלב ב1 (§11):** נתיב שמזוהה כקובץ של הכלי רק אחרי השוואה בלי הבחנה באותיות נדחה.

## 10. שלב א: מה נבנה (2026-12-17)

- **פתרון:** `server/VersionTracker.sln`. ‏`net6.0`, ‏`RollForward=LatestMajor`, ‏C# 10, אזהרות = שגיאות (`server/Directory.Build.props`). אין חבילות NuGet בקוד, רק בבדיקות (xUnit 2.5.3, ‏runner 2.5.3, ‏Test.Sdk 17.8.0).
- **Domain:** מודל JSON משלו (`Json/`) שמתנהג כמו `JSON.parse` ו־`JSON.stringify(doc, null, 2)`: סדר מפתחות כמו ב־JS (מפתחות שהם אינדקס מספרי קודם), עברית ואימוג'י כתווים רגילים, ‏`NaN` הופך ל־`null`, מספרים בפורמט של JS. ‏`Js.cs` מכיל את הסמנטיקה של JS שהקוד המקורי נשען עליה (truthy, `||`, ‏`+1`, ‏TypeError על `undefined`). העתקה של `elements`, `ids`, `paths`, `schema`, `merge` וברירות המחדל של settings ו־users.
- **Application:** ‏`StorageService` הוא העתקה של `storage.js`: קריאה מסווגת, שמירה עם 3 ניסיונות ואימות אחרי כתיבה, `createDocument`, `writeVerified`, `remove`, `migrate`, ‏`loadDir` עם 8 קריאות במקביל. ה־authorizer הוא ממשק (`IAuthorizer.CheckAsync`/`FinalizeAsync`) שנקרא באותן נקודות כמו ב־JS. בשלב א `AllowAllAuthorizer`, ושלב ב מחליף אותו ברישום DI בלי לגעת ב־StorageService (הוחלף בשלב ב1, §11). גם `FolderBootstrap` (‏ensureFolders/ensureConfig) ו־`ActorResolver` (§5).
- **Infrastructure:** ‏`FileDocumentStore` (כתיבה לקובץ זמני ואז החלפה, ‏UTF-8 בלי BOM, יצירה רק אם לא קיים), ‏`PathGuard` (רק 5 התיקיות, רק `.json`, בלי `..`, בלי שמות ש־Windows לא מקבל), ‏`PathLocks` (נעילה אחת לכל נתיב, בלי הבחנה בין אותיות; עוטפת את כל הפעולה, כולל כל הניסיונות של שמירה).
- **Api:** ‏`GET /api/health`, ‏`POST /api/<method>` לכל המתודות של §5. הגדרות ב־`appsettings.json` (סעיף `VersionTracker`: ‏`DataFolder`, ‏`Port`=5080, ‏`BindAddress`=127.0.0.1, ‏`AllowedOrigins`=[]). אפשר לדרוס משורת הפקודה (`--DataFolder=...`) או ממשתני `VT_` (`VT_DataFolder`). השרת לא עולה בלי תיקיית נתונים קיימת, עם פורט או כתובת לא חוקיים, או כשאתחול התיקייה נכשל. בהפעלה נוצרים התיקיות ו־settings/users החסרים (רק מה שחסר, בשם "מערכת"). אחר כך נרשמת אזהרה: **PERMISSIONS ARE NOT ENFORCED** (בשלב ב1 הוחלפה, §11).
- **הפעלה:** `dotnet run --project server/src/VersionTracker.Api -- --DataFolder=<תיקייה>`.
- **בדיקות:** `dotnet test server/VersionTracker.sln` (על ה־runtime החדש ביותר). לכל runtime: `powershell -ExecutionPolicy Bypass -File server/test-runtimes.ps1 -Runtime 6|8|9|10|all`. הסקריפט מצמיד את ה־runtimeconfig של הבדיקות לגרסה הראשית שנבחרה, ובדיקה מוודאת שזו אכן הגרסה שרצה. ‏2026-12-17: עברו על 8, 9 ו־10. בדיקות ה־Api לא רצו על 10, כי ASP.NET Core 10 לא מותקן. ‏‎.NET 6 לא מותקן ועוד לא נבדק.
- **בדיקות זהות:** `node tools/parity/generate.js` מייצר את `server/tests/parity/*.json` (json, elements, ids, paths, schema, merge, config, storage). ה־storage מכיל 34 תרחישים מעל fakeFs: תוצאות, טקסט הקבצים בסוף ומה שה־authorizer קיבל. אותם תרחישים רצים ב־C# מעל זיכרון, ו־13 מהם גם מעל קבצים אמיתיים, בהשוואת בתים. הנוסח של שגיאת `JSON.parse` לא חלק מהחוזה, ומושווה רק לפי הקידומת `JSON parse failed: `.
- **סטיות מכוונות מה־JS:** גישה לשדות מחזירה רק שדות של האובייקט עצמו (ב־JS `meta.toString` יחזיר את הפונקציה המובנית); כתיבת שדה לא־מספרי למערך או לערך פשוט זורקת שגיאה; `stages` שאינו מערך זורק TypeError; עומק JSON מוגבל ל־512. ‏`remove` תמיד קורא את הקובץ לפני המחיקה (ה־JS קורא רק כשיש authorizer; התוצאה זהה). יצירה היא יצירה אטומית אם הקובץ לא קיים, ואחריה אותו סיווג קריאה.

## 11. שלב ב1: מה נבנה (2026-12-18)

הגבול של ב2 שמתואר כאן (דחיות `not-implemented`, ‏501 ל־`initializePermissions`, האזהרה של ב1) הוסר בשלב ב2 (§12). כלל האותיות בנתיב נשאר.

- **Domain:** העתקה של `users.js` (`Users/`), ‏`team.js` (`Team/`), ‏`managerGrants.js`, ‏`permissions.js` (קטלוג, IMPLIED, ‏enforcementOf, ‏userRecord, ‏scopeOfVersion, ‏can, ‏checkInvariants, ‏seedPermissions) ו־`versionAccess.js` (`Permissions/`). ‏`permissionsRequired.js` ו־`permissionsRequiredAccess.js` ב־`Permissions/Requirements/`: ‏fileKind, ‏requiredObjects (גירסה, תבנית, settings, users, permissions), ‏requiredForDocument (יצירת תבנית וקובץ הגדרות), ‏evaluate. מ־`rules.js` ו־`compute.js` רק מה שהם קוראים (`Rules/`): שער השחרור עם ההשלמה של כל סוג שדה ורשימה, וצורת כלל הסיכון.
- **Application:** ‏`PermissionAuthorizer` במקום `AllowAllAuthorizer` ב־DI (‏`AllowAllAuthorizer` נשאר רק לבדיקות). קורא את `config/permissions.json`, ‏`users.json` ו־`settings.json` מחדש בכל בקשה, כמו `authorize.js`. ‏resolveRefs, הסיבה `settings-unreadable` ו־describe זהים ל־JS. ל־`DeniedItem` נוסף `cause` אופציונלי. האזהרה בהפעלה: ההרשאות נאכפות, אזורי ב2 נדחים, ואסור להריץ מול נתונים אמיתיים לפני ב2. ‏`initializePermissions` מחזיר 501 עד ב2.
- **סדר הבדיקה ב־check:** (1) אותיות בנתיב, (2) נעילת הרכיבים של ב2, (3) הקריאה של permissions.json ומצב האכיפה (כבוי = מותר), (4) שאר אזורי ב2, (5) הלוגיקה של `authorize.js`. ‏finalize (מניעת נעילה) זהה ל־JS.
- **הגבול של ב2 (נכשל סגור):** נדחה עם `reason: 'not-implemented'`, ‏`denied: [{path, objects: [], reason: 'not-implemented', cause: <אזור>}]`, והשגיאה `Not available until server phase B2: <path> (<אזור>); ...`. האזורים: `side-lists`, ‏`components`, ‏`archive`.
  - בכל מצב אכיפה, גם כבוי או בלי קובץ הרשאות: שמירה של גירסה שיש בה נתיב שמתחיל ב־`component:` או `cmp:`. ב־JS זו נעילת הרכיבים, שחלה גם כשהאכיפה כבויה. ב1 דוחה אותה בכל סטטוס של הגירסה, כי הנעילה עצמה שייכת ל־ב2.
  - כשהאכיפה פועלת או נעולה: שמירה של גירסה עם `sidelist:` (רשימה או שורה); שמירה של תבנית עם `component:`; כל שמירה ויצירה של `components/cmp_*.json` ו־`components/environments.json`; יצירת גירסה; יצירת תבנית שיש בה מפתח `components`; כתיבה או מחיקה של קובץ ב־`versions/` או ב־`archive/`.
  - כשהאכיפה כבויה, ה־JS לא מגיע לשאר הלוגיקה של ב2, ולכן גם ב1 מתיר (למשל יצירת גירסה בלי קובץ הרשאות).
- **אותיות בנתיב (§9 סיכון 5):** אם נתיב מזוהה כקובץ של הכלי רק אחרי המרה לאותיות גדולות (למשל `config/Users.json`, ‏`versions/a.JSON`, ‏`components/CMP_ABCDEFGH.json`), הוא נדחה בכל מצב אכיפה, לפני כל כלל, עם `reason: 'path-case'`. שם חופשי של קובץ (`versions/Release-A.json`) נשאר כמו שהוא. זה הכלל שנבחר: לדחות, לא לנרמל.
- **בדיקות זהות:** `tools/parity/permissionCases.js` עוטף את פונקציות ההרשאות של ה־JS ומריץ 20 קובצי בדיקה של ה־JS (379 בדיקות): 15 של ב1, ועוד 5 של רשימות צד, רכיבים, כלל סיכון ומחיקת תבנית, כדי לבדוק את הגבול. כל קריאה שונה נשמרת עם הקלט שלה, התוצאה מחושבת מחדש מהקלט ב־JSON, ומסומן `b2` אם הגיעה ללוגיקה של ב2. ‏`generate.js` כותב את `perm-model.json` (2482 מקרים), ‏`perm-required.json` (1339) ו־`perm-authorizer.json` (676; כל hook עם הקבצים שקרא, ומושמע מחדש ב־C#). אובייקטים גדולים נשמרים פעם אחת תחת `docs` ומוזכרים כ־`{"$doc": key}`. הכלל: מקרה `b2` חייב להידחות ב־C#; מקרה ש־C# דוחה כ־`not-implemented` ולא מסומן `b2` נספר כמחמיר; כל השאר חייב להיות זהה. תוצאות 2026-12-18:
  - מודל: 2482 זהים.
  - דרישות: 1039 זהים, 240 של ב2 נדחו, 60 נדחו רק ב־C# (יצירה, כתיבה ומחיקה של גירסה בלי עובדות, ונתיבי רכיב ורשימת צד בגירסה).
  - authorizer: ‏502 זהים, 172 של ב2 נדחו, 2 נדחו רק ב־C#.
  - 5 תרחישי storage חדשים עם ה־authorizer האמיתי (`authorizer: 'real'`): אותן תוצאות ואותם בתים בקבצים.
  - אין מקרה שדולג.
- **סטיות מכוונות מה־JS:** (1) שער השחרור: בדיקת `pattern` של שדה טקסט רצה ב־.NET רק בתת־קבוצה של תחביר שזהה ב־JS. תבנית אחרת, טקסט עם ירידת שורה או רווח לא־ASCII, או תא טבלה שה־JS קורא מאב־הטיפוס, נחשבים "לא בטוח" והשדה נחשב לא מושלם. זה מחמיר: אזהרה או חסימה במקום שחרור. (2) הדחיות של ב2 ושל אותיות בנתיב (למעלה). (3) `createVersion` לא הועתק (ב2). (4) ל־resolveRefs אין היום מי שמייצר `{ref:'version'}`, והוא הועתק בכל זאת.
- **בדיקות 2026-12-18:** ‏`node tests/run.js`: ‏1832 עברו. ‏`dotnet test server/VersionTracker.sln`: ‏1530 עברו (Domain 1380, ‏Application 71, ‏Infrastructure 66, ‏Api 13). ‏`server/test-runtimes.ps1 -Runtime all`: כולן עברו על 8, 9 ו־10. בדיקות ה־Api לא רצו על 10, כי ASP.NET Core 10 לא מותקן. ‏‎.NET 6 לא מותקן ועוד לא נבדק.

## 12. שלב ב2: מה נבנה (2026-12-18)

- **Domain:** העתקה של `permissionsRequiredSideLists.js` (`Permissions/Requirements/SideListRules.cs`: תוכן רשימה ושורה, `owner` שנקבע פעם אחת, עמודות ואפשרויות של list_table, דרגת member-or-manager, רשימות ריקות בגירסה חדשה), של `permissionsRequiredComponents.js` (`ComponentShapes.cs`: צורות התוכן, `ComponentRules.cs`: הדרישות ונעילת הרכיבים), של `createVersion` (`CreateVersionRule.cs`, כולל templatePerformers של `authorize.js`), ושל החלקים ש־`versionComponents.js`, ‏`componentKinds.js`, ‏`componentForm.js` (`EXTRA_TYPES`), ‏`componentLibrary.js` (`withoutSnapshot`) ו־`listTypes.js` (`TABLE_KINDS`) נותנים לכללים (`Components/`, ‏`Rules/ListRows.cs`). `archivePathFor` ו־sameVersion/equalExceptStatus ב־`Archiving/ArchiveCopies.cs`. ‏`requiredForDocument` מקבל עכשיו actor ו־`DocumentFacts` (העובדות של ה־JS: דגל הוא true או false רק כשהערך ב־JS הוא בדיוק הבוליאני הזה).
- **Application:** ‏`FactGatherer` הוא gatherFacts: קורא את העותק השני של הגירסה (ארכיון או חי), את התבנית שגירסה חדשה מציינת ואת תיקיות הארכיון. כישלון קריאה או רשימה משאיר את העובדה false, והפעולה נדחית. ‏`PermissionsSetup` הוא `initialize`: יוצר את `config/permissions.json` (seed, אכיפה כבויה) דרך היצירה המאושרת, ואחר כך migrate ל־settings ול־users. ‏migrate עצמו לא השתנה (כמו ב־JS, בלי authorizer).
- **סדר הבדיקה ב־check (כמו `authorize.js`, ועוד כלל אחד של השרת):** (1) אותיות בנתיב (§11, נשאר), (2) נעילת הרכיבים: שמירה של גירסה שהסטטוס השמור שלה `released` או `cancelled` ויש בה נתיב `component:` או `cmp:` נדחית עם `locked-version` בכל מצב אכיפה, גם בלי קובץ הרשאות, (3) קובץ ההרשאות ומצב האכיפה (כבוי או חסר = מותר), (4) הדרישות: שמירה לפי requiredObjects, ופעולה על קובץ שלם לפי requiredForDocument עם העובדות. ‏`PhaseB2Boundary` נמחק, ואין יותר `not-implemented`.
- **API:** ‏`initializePermissions` מחזיר `200 {permissions, settings, users}`. ‏501 כבר לא קיים. האזהרה בהפעלה: ההרשאות נאכפות, ואסור להריץ מול נתונים אמיתיים עד הבדיקה של בעל המוצר בשלב ד.
- **בדיקות זהות:** ‏`permissionCases.js` מריץ עכשיו 27 קובצי בדיקה של ה־JS (484 בדיקות): נוספו `archive`, ‏`componentModel`, ‏`componentFormModel`, ‏`componentPlanCopy`, ‏`sideListsScope`, ‏`sideListsCore`, ‏`acceptance`. נרשמות גם הפונקציות הטהורות של רשימות צד ורכיבים (`entryOk` ... `snapshotOk`, ‏`lockedPaths`, ‏`configOk`), ‏`isListed`/`isLocked`/`visibleContent`, ‏`withoutSnapshot` ו־`archivePathFor`. ה־replay של ה־authorizer ב־C# משמיע גם את רשימות התיקיות. הכלל עכשיו: כל מקרה חייב להיות זהה, כולל מקרי ב2. תוצאות 2026-12-18:
  - מודל: 3569 מקרים, כולם זהים (106 מהם בלוגיקה של ב2). 0 מחמירים, 0 שדולגו.
  - דרישות: 1339 מקרים, כולם זהים (239 מהם בלוגיקה של ב2; ‏60 המקרים שב־ב1 נדחו רק ב־C# זהים עכשיו).
  - authorizer: ‏676 מקרים, כולם זהים (172 מהם בלוגיקה של ב2).
  - storage: ‏6 תרחישים חדשים עם ה־authorizer האמיתי (רשימות צד ונתיבי רכיב, נעילת רכיבים כשהאכיפה כבויה ובלי קובץ הרשאות, קובצי ספרייה ותבנית עם רכיבים, יצירת גירסה מתבנית, העברה לארכיון ושחזור, `initializePermissions`): אותן תוצאות ואותם קבצים בזיכרון, ו־6 התרחישים רצים גם מול קבצים אמיתיים בהשוואת בתים (19 תרחישי דיסק בסך הכול).
- **סטיות מכוונות מה־JS (כולן מחמירות):** (1) שער השחרור של ב1 (§11) נשאר. (2) נתיב עותק הארכיון: ‏`new Date(meta.status.at).getFullYear()` מחושב ב־C# רק למחרוזת ISO בצורה המדויקת (תאריך, או תאריך ושעה עם או בלי `Z`/היסט), למספר, ל־`null` ולבוליאני. ערך אחר (הפענוח המקל של V8, יום שגולש כמו `2026-02-30`, ‏`24:00`, שנה מחוץ ל־1 עד 9999) נחשב "לא בטוח": אין נתיב, העותק נחשב לא קיים, והמחיקה של הקובץ החי נדחית (`forbidden-document`). השנה לפי אזור הזמן של מחשב השרת, כמו שה־JS משתמש באזור הזמן של הדפדפן: אם השרת והמשתמשים באזורי זמן שונים, ליד ראש השנה העותק עלול להיחפש בתיקיית שנה אחרת, והתוצאה דחייה, לא היתר. (3) שחזור (`write` של גירסה חיה) שמשנה סטטוס, כשהמסמך אינו אובייקט: נדחה (`forbidden-document`). (4) כלל האותיות בנתיב (§11).
- **בדיקות 2026-12-18:** ‏`node tests/run.js`: ‏1832 עברו. ‏`dotnet test server/VersionTracker.sln`: ‏1559 עברו (Domain 1394, ‏Application 79, ‏Infrastructure 72, ‏Api 14). ‏`server/test-runtimes.ps1 -Runtime all`: כולן עברו על 8, 9 ו־10. בדיקות ה־Api לא רצו על 10, כי ASP.NET Core 10 לא מותקן. ‏‎.NET 6 לא מותקן ועוד לא נבדק.

## 13. שלב ג: מה נבנה (2026-12-18)

- **האתר המקומי (`server/src/VersionTracker.Web`):** פרויקט נפרד בפתרון, בלי הפניה ל־Domain, ל־Application או ל־Infrastructure. מגיש רק את קובצי הדף לפי רשימה סגורה (`AppFiles/AppFileRules.cs`): ‏`tracker.html` בשורש, ‏`js/**/*.js`, ‏`css/**/*.css`, ‏`assets/*.png|*.ico`. שמות מדויקים (כולל אותיות גדולות וקטנות), בלי `.`/`..`, בלי שמות שמתחילים בנקודה, בלי `:` ו־`\`, בלי רשימת תיקייה. ‏`/` מפנה ל־`/tracker.html`. ‏`/vt-server.json` מחזיר `{"api":"<ApiUrl>"}`. כל השאר 404, כולל תיקיות הנתונים, `server/`, ‏`docs/` ו־`/api/*`. קבצי טקסט יוצאים עם `charset=utf-8`, כולם עם `Cache-Control: no-cache` ו־`X-Content-Type-Options: nosniff`. הגדרות (`appsettings.json`, סעיף `VersionTrackerWeb`, ‏`VTWEB_<Key>`, ‏`--<Key>=`): ‏`AppFolder` (חובה, התיקייה שבה `tracker.html`), ‏`Port`=5081, ‏`BindAddress`=127.0.0.1, ‏`ApiUrl`=`http://127.0.0.1:5080`. בלי `tracker.html` בתיקייה, עם פורט, כתובת או `ApiUrl` לא חוקיים, האתר לא עולה.
- **הפעלה:** `powershell -ExecutionPolicy Bypass -File server/start-local.ps1 -DataFolder <תיקייה> [-ApiPort 5080] [-WebPort 5081] [-NoBrowser]`. תיקיית הנתונים חובה, בלי ברירת מחדל. הסקריפט בונה את שני הפרויקטים ומעלה את שניהם באותו חלון. ל־API הוא מעביר `AllowedOrigins` = `http://localhost:<WebPort>` ו־`http://127.0.0.1:<WebPort>`, ולאתר `ApiUrl` = `http://127.0.0.1:<ApiPort>`. כששניהם עונים הוא פותח את `http://localhost:<WebPort>/` ב־Chrome (בלי `-NoBrowser`; אם Chrome לא נמצא, נכתבת הכתובת). ‏Ctrl+C עוצר את שניהם, ואם אחד נופל השני נעצר. האזהרה של ה־API על נתונים אמיתיים נשארה.
- **זיהוי המצב (`js/ui/serverMode.js`):** דף מ־`file://` (או בלי `fetch`) נשאר במצב תיקייה ולא שולח שום בקשה. דף שהוגש ב־http(s) קורא את `vt-server.json` מהאתר שלו. אין קובץ כזה (לא האתר של הכלי) = מצב תיקייה. יש קובץ: בדיקת `<api>/api/health` עם הגבלת זמן של 5 שניות. תשובה `{ok:true, mode:'server'}` = מצב שרת. כל דבר אחר = מסך "השרת לא זמין" עם כתובת ה־API וכפתור "נסו שוב" (טעינה מחדש), ולעולם לא בוחר תיקייה (בעל המוצר).
- **מצב שרת ב־`app.js`:** ה־store הוא `VT.ui.httpStore`. אין בורר תיקייה, ואין `ensureFolders`/`ensureConfig` מהדף, כי ה־API עושה אותם בהפעלה שלו. בסרגל הצד מופיע תג "מצב שרת" (כמו "לקריאה בלבד"), ובתיאור שלו כתובת ה־API. בתפריט המשתמש אין "החלף תיקייה". במסך של קובצי הגדרות פגומים מופיע "טעינה מחדש" במקום "בחירת תיקייה אחרת". מצב התיקייה לא השתנה. הגדרת ההרשאות בפעם הראשונה עוברת באותה דרך כמו היום (`authorize.initialize` דרך ה־store), והשרת אוכף.
- **`js/ui/httpStore.js`:** אותו ממשק כמו `createStorage`. כל קריאה היא `POST <api>/api/<method>` עם JSON. ‏`X-VT-User` לוקח את מזהה ה־actor של הקריאה (גם ברישום עצמי, לפני שיש משתמש מחובר), ובלעדיו את המשתמש המחובר. ‏`save` שולח `dirty`, ‏`resolutions`, ‏`requireNoteOnOverride` ו־`actorName` (לא `base`). ‏`dirty` ריק מחזיר את ה־base בלי קריאה, כמו ב־JS. מעטפת שגיאה הופכת לשגיאה עם אותו `name`, ‏`message` ו־`verdict`. ‏`loadDir` שולח `known` ומרכיב את התוצאה מהקבצים שהשתנו ומה־cache של `unchanged`. חיבור שאבד, או תשובה שאינה של ה־API, מתנהגים כמו כשל דיסק במצב תיקייה: ‏`readJson` מחזיר `unreadable`; ‏`save`, ‏`createDocument` ו־`migrate` מחזירים `failed`; ‏`writeVerified` מחזיר `ok:false`; ‏`list`, ‏`loadDir`, ‏`exists` ו־`remove` זורקים `NetworkError`. השינויים נשארים בטופס.
- **זהות ו־localStorage לפי כתובת:** הדפדפן שומר את המשתמש המחובר, ערכת הנושא והמסננים לכל כתובת בנפרד. בפעם הראשונה שמשתמש פותח את `http://localhost:5081` אין לו את מה ששמר ב־`file://`, והוא בוחר את השם שלו פעם אחת. גם `localhost` ו־`127.0.0.1` הם שתי כתובות נפרדות לצורך זה.
- **מגבלה ידועה (לתיעוד, לא נפתרה):** אם כל משתמש מריץ שרת מקומי משלו מול אותה תיקייה ב־M:, הנעילה לכל נתיב היא בתוך תהליך אחד בלבד, בדיוק כמו במצב הדפדפן היום. נעילה משותפת דורשת שרת מרכזי אחד (מחוץ לתוכנית, §8).
- **בדיקות 2026-12-18:** ‏`node tests/run.js`: ‏1852 עברו (20 חדשות: `httpStore.test.js` מול fetch מדומה; `serverMode.test.js`: זיהוי, והדף כולו במצב שרת מול תחליף של ה־API בתוך התהליך). כל בדיקות ה־UI הקיימות עוברות במצב תיקייה. ‏`server/test-runtimes.ps1 -Runtime all`: ‏Domain 1394, ‏Application 79, ‏Infrastructure 72, ‏Api 14 ו־Web 97 עברו על 8 ו־9. על 10 עברו Domain, ‏Application ו־Infrastructure. בדיקות ה־Api וה־Web לא רצו על 10, כי ASP.NET Core 10 לא מותקן. ‏‎.NET 6 לא מותקן. ‏`node tests/smoke/serverSmoke.js` (צריך dotnet, לא חלק מ־`run.js`): מריץ את `start-local.ps1 -NoBrowser` על פורטים פנויים מול תיקייה זמנית. בודק מה האתר מגיש ומה הוא דוחה, את ה־CORS לשתי הכתובות (ודחייה של `null` ושל מקור זר), ומעלה את הדף האמיתי במצב שרת ב־HTTP אמיתי: רישום משתמש נשמר בתיקייה, ו־createDocument, ‏loadDir עם cache ודחייה בלי זהות עובדים. 4 בדיקות עברו.
