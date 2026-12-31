# מודל נתונים

## 1. מבנה התיקייה (על M:)
```
VersionTracker/
  tracker.html, js/…, css/…      ← הקוד (סקריפטים קלאסיים, בלי ES modules, כי הכלי נפתח מ־file://)
  config/settings.json           ← מערכות, תפקידים (positions), סטטוסים, פרמטרים
  config/users.json              ← משתמשים רשומים
  config/permissions.json        ← רולים, חברויות, בקשות, enforcement (§10; נוצר ב"אתחול")
  templates/<templateId>.json    ← תבנית לכל קובץ
  versions/<versionFile>.json    ← גירסה פעילה לכל קובץ
  archive/<YYYY>/<versionFile>.json
  components/<cmpId>.json        ← רכיב בספריית הרכיבים (§12, SPEC §5.13)
  config/mcp-admin.json          ← כלי ה־MCP: פעיל, דורש אישור, הסבר (§13, SPEC §5.16; נוצר בשמירה הראשונה)
  config/mcp-requests/<userId>.json ← בקשות האישור של הסוכן של כל משתמש (§13)
```
- שם קובץ גירסה: `<productId>__<versionNumber>__<rand4>.json` (תווים לא חוקיים מוחלפים ב־`_`).
  לפני יצירה בודקים שאין גירסה עם אותה מערכת ומספר, ואם יש מציגים אזהרה.
- מזהים: `prefix_` + 8 תווי base36 אקראיים (`stg_`, `itm_`, `tpl_`, `ver_`, `usr_`, `prd_`, `opt_`, `ent_` לפריטי צ'קליסט, `row_` לשורות בשדות רשימה, `col_` לעמודות בטבלה, `scr_` למסכים מקושרים בגירסה: בדיוק `scr_` + 8 תווי base36; לספריית הרכיבים: `cmp_` רכיב, `blk_` בלוק, `fld_` שדה של קבוצת שדות, `rec_` שורת טבלה בגירסה). לא משתנים ולא ממוחזרים אף פעם.
- כל קובץ מתחיל ב־`"schemaVersion"`: 3 לקבצי גירסה, ארכיון ותבניות (צוות הגירסה, §11); 2 ל־`settings.json` ול־`users.json` אחרי "אתחול" ההרשאות (§10.2); 1 לשאר (`permissions.json`, קבצי `components/`). אין מעבר מסכמות ישנות ואין מצב "ישן"; קובץ בסכמה חדשה מהקוד (גירסה ותבנית v4 ומעלה) נפתח לקריאה בלבד.

## 2. האלמנט: יחידת העריכה והקונפליקט
כל דבר שניתן לערוך הוא אלמנט עם מטא־דאטה זהה:
```json
{
  "rev": 3,
  "by": { "id": "usr_k2m9x1a0", "name": "דנה כהן" },
  "at": "2026-11-30T09:14:02.511Z",
  "note": "הסקריפט הורץ בסביבת TEST",
  "history": [
    { "rev": 2, "value": { "...": "..." }, "by": { "...": "..." }, "at": "...", "note": "..." }
  ]
}
```
- `history`: עד 10 רשומות, החדשה ראשונה. ההיסטוריה שומרת את התוכן הקודם של האלמנט.
- אלמנט חדש נוצר עם `rev: 1`.
- **אלמנטים בקובץ גירסה:**
  - `meta.<field>`: כל פרט גירסה בנפרד (status, plannedRelease...).
  - `rules`: כללי אכיפה ברמת הגירסה.
  - `stage.def`: הגדרת שלב (שם, סדר, תלויות, hidden).
  - `stage.access`, `item.access`: רשימות אחריות ומאשרים (§11), אלמנט נפרד מ־`def`.
  - `item.def`: הגדרת שדה (סוג, תווית, דרישה, config, hidden...).
  - `item.value`: ערך השדה.
  - `linkedScreens.<scrId>`: מסך מקושר של גירסה (שם + URL), אלמנט נפרד לכל מסך.
  - `item.value.entries.<key>`: תת־ערכים שנערכים בנפרד (פריטי צ'קליסט, הצבעות Go/No-Go, ושורות בשדות רשימה דינמית `list_*`), כדי ששני אנשים לא יתנגשו בשדה אחד.

## 3. `config/settings.json`
```json
{
  "schemaVersion": 1,
  "products": { "rev": 1, "by": {}, "at": "", "history": [], "list": [
    { "id": "prd_a1b2c3d4", "name": "מערכת גבייה", "hidden": false }
  ]},
  "roles": { "rev": 1, "by": {}, "at": "", "history": [], "list": [
    { "id": "dev", "name": "פיתוח" },
    { "id": "qa", "name": "QA" },
    { "id": "dba", "name": "DBA" },
    { "id": "noc", "name": "NOC" },
    { "id": "security", "name": "אבטחת מידע" },
    { "id": "cab", "name": "CAB" },
    { "id": "docs", "name": "תיעוד" },
    { "id": "support", "name": "תמיכה" }
  ]},
  "owners": { "prd_a1b2c3d4:usr_k2m9x1a0": { "rev": 1, "by": {}, "at": "", "history": [], "hidden": false } },
  "versionManagerGrants": { "rev": 1, "by": {}, "at": "", "history": [], "list": ["version.meta.edit"] },
  "archiveAfterDays": 30,
  "refreshSeconds": 30
}
```
- **קובץ חדש (2026-12-03):** `roles.list` (ובקובץ v2 `positions.list`) מתחיל **ריק**: אין תפקידי ברירת מחדל, והדוגמה למעלה להמחשת המבנה בלבד. כל עוד הרשימה ריקה רישום משתמש ועריכת תפקידים לא דורשים תפקיד.
- **מזהה תפקיד (2026-12-22):** מזהה של תפקיד חדש נוצר אוטומטית (בדף וב־`add_position` של שרת ה־MCP): תמיד `pos_` + 8 תווי base36 אקראיים, ייחודי מול כל התפקידים (גם מוסתרים) ומול מזהים שמשתמשים מחזיקים; מזהים קיימים לא משתנים. שם תפקיד ייחודי: הוספה ושינוי שם נחסמים מול שם של תפקיד אחר, גם מוסתר (בלי הבדל אותיות ורווחים בקצוות).
- `products.list[].riskRule` (**הוסר 2026-12-17**, היה כלל הסיכון לפי מערכת מ־2026-12-13): הכלל עבר לקובץ התבנית (§5). ערך שנשאר ברשומת מערכת **מושמט בלי הגירה**: לא נקרא, לא נבדק במאשר (שמירה של `products` לא נדחית בגללו) ולא נמחק אקטיבית; עריכת מערכת מעבירה את הרשומה כמות שהיא.
- `owners` (אופציונלי, חסר = ריק; **הקובץ נשאר `schemaVersion` 2**, אין העלאה): אחראי מערכת, אלמנט לכל זוג `<productId>:<userId>` (נתיב `dirty`: `owner:<prd>:<usr>`), הסרה = `hidden: true`. מנוהל בידי `products.manage`. ראו §11.
- `leads` (אופציונלי, חסר = ריק; `schemaVersion` 2): ראשי צוות של מערכת, לתצוגה בלבד, באותו מבנה כמו `owners` (נתיב `dirty`: `lead:<prd>:<usr>`, הסרה = `hidden: true`, `products.manage`).
- `versionManagerGrants` (אופציונלי, חסר = ריק; נבנה 2026-12-07): אלמנט `{list:[objectId]}` של אובייקטי `version.*` שמנהל גירסה מקבל בגירסה שהוא מנהל שלה (נתיב רשימה `versionManagerGrants`). מזהים לא מוכרים מתעלמים מהם; כתיבה עם מזהה לא מוכר או כפול נדחית (`forbidden-content`); כתיבה דורשת `permissions.manage`. ראו VERSION_ACCESS_DESIGN §11.
- `release_manager` הוסר מרשימת ברירת המחדל של התפקידים (2026-12-02); נתונים קיימים לא נמחקים.
- תפקיד יכול להיות `hidden: true`, וגם ניתן למחיקה (`deleteRole`). רשימת התפקידים הפעילים (`activeRoles`) לא כוללת מוסתרים; תפקיד מוסתר שכבר משויך נשמר.
- **מחיקת תפקיד** נחסמת כשהתפקיד בשימוש (`roleUsage`): משתמשים לא מוסתרים (`users.json`), ותבניות (גם מוסתרות) וגירסאות פעילות שבשלבים ושדות גלויים משתמשים בו (מזהי תפקיד ב־`performers` של `item.access` ובמפתחות `team`, §11). **לא נסרקים:** גירסאות בארכיון, שלבים ושדות מוסתרים ומשתמשים מוסתרים. קובץ שלא ניתן לקרוא: השרת חוסם את המחיקה (SPEC §5.17); הבדיקה המקדימה של הדף רק מזהירה. דיאלוג האישור מציין זאת ומציע הסתרה כחלופה בטוחה. תפקיד שנמחק ונוסף מחדש מקבל מזהה חדש (אקראי, לעיל). מערכות: הסתרה, או מחיקה לצמיתות (SPEC §5.17; נחסמת כשיש גירסה פעילה של המערכת).
- `archiveAfterDays` ו־`refreshSeconds` הם ערכים סקלריים בקובץ, ללא `rev`: האחרון שכותב גובר (last-writer-wins).
- `exportFolder` ו־`backupFolder` (אופציונליים, נוספו 2026-12-31, SPEC §5.9): סקלרים באותו אופן. מחרוזת: נתיב Windows מלא (`X:\…` או `\\server\share…`), או ריק = לא הוגדרה. כתיבה דורשת `settings.manage`; נתיב לא מלא נדחה.
- **נבנה (§10):** `roles` מקבל את השם `positions`, ו־`schemaVersion` עולה ל־2 (ב"אתחול").

## 4. `config/users.json`
```json
{
  "schemaVersion": 1,
  "users": {
    "usr_k2m9x1a0": {
      "rev": 1, "by": {}, "at": "", "history": [],
      "name": "דנה כהן",
      "nationalId": "123456782",
      "roles": ["qa"],
      "hidden": false
    }
  }
}
```
כל משתמש הוא אלמנט נפרד. שני רישומים בו־זמנית לא מתנגשים.

**נבנה (§10):** `roles` של המשתמש הופך ל־`positions`, ונוספים `directRoles` ו־`status` (`pending` / `rejected` / `provisioned` / `active`); `schemaVersion` 2.

## 5. `templates/<templateId>.json`
> **מבנה v3 (נוכחי):** `schemaVersion: 3`; אין `ownerRole` ואין `stage.access`; לכל שדה שאינו לתצוגה בלבד אלמנט `item.access` = `{ "performers": "all" | [positionId] }` (חובה, §11), ובשדה `approval` גם `def.config.approvalMode`. הדוגמה שלהלן מציגה צורה ישנה לצורך המבנה הכללי בלבד (בלי `access` ו־`ownerRole`): אין עוד טיפול בסכמה ישנה.
```json
{
  "schemaVersion": 3,
  "id": "tpl_r3l3as01",
  "rev": 7,
  "def": { "rev": 2, "by": {}, "at": "", "history": [],
           "name": "שחרור רגיל", "description": "", "hidden": false },
  "rules": { "rev": 1, "by": {}, "at": "", "history": [],
             "releaseGate": "warn", "requireNoteOnOverride": true },
  "riskRule": { "rev": 1, "by": {}, "at": "", "history": [],
                "blocked": true,
                "soonRules": [ { "stage": "last", "days": 7 } ] },
  "stages": [
    {
      "id": "stg_dev00001",
      "def": { "rev": 1, "by": {}, "at": "", "history": [],
               "title": "פיתוח", "order": 20,
               "description": "", "dependsOn": [{ "stageId": "stg_plan0001", "mode": "warn" }],
               "hidden": false },
      "items": [
        {
          "id": "itm_cfreez01",
          "def": { "rev": 1, "by": {}, "at": "", "history": [],
                   "type": "date", "label": "Code Freeze", "help": "",
                   "requirement": "warn", "allowNA": false,
                   "dependsOn": [], "order": 10, "config": {}, "hidden": false },
          "access": { "rev": 1, "by": {}, "at": "", "history": [], "performers": ["dev"] }
        }
      ]
    }
  ]
}
```
- `rev` ברמת הקובץ עולה בכל שמירה של התבנית. גירסה שומרת את ה־`rev` של התבנית ממנו נוצרה.
- בתבנית אין `value`.
- `components` (אופציונלי, נבנה 2026-12-17; SPEC §5.13): מפה `cmp_id → אלמנט {order, hidden}`, הרכיבים שהתבנית מצרפת לגירסה חדשה (סדר = סדר הטאבים). נתיב `dirty`: `component:<cmpId>`; `template.edit`. הסרה = `hidden: true`. שכפול תבנית מעתיק את הרשומות הגלויות כאלמנטים חדשים.
- `riskRule` (אופציונלי, נבנה 2026-12-17; **הקובץ נשאר `schemaVersion` 3**, אין העלאה): כלל "בסיכון" של התבנית (SPEC §6), אלמנט ברמת הקובץ עם `rev`/`history` משלו, נתיב `dirty` `riskRule`. **לא** בתוך `rules`, כי `rules` מועתק לגירסה. תוכן: בדיוק שני מפתחות: `blocked` (בוליאני: שדה חסום מסמן סיכון) ו־`soonRules` (מערך של עד 10 כללים `{stage, days}`; `stage` = `'last'` (השלב הגלוי האחרון של הגירסה, דינמי) או מזהה שלב של התבנית, כלל אחד לכל שלב, כפילות אינה תקינה; `days` שלם 0-60, 0 = יום השחרור בלבד). כלל מתקיים כשהשחרור המתוכנן הוא מהיום עד היום+`days` והשלב לא הושלם; כלל כלשהו מספיק (SPEC §6). שלב מתאים בגירסה: `origin.templateStageId` (ובהיעדרו אותו מזהה); שלב חסר או מוסתר בגירסה = הכלל מתעלמים ממנו לגירסה זו. מערך ריק = קריטריון "שחרור קרוב" כבוי. חסר = ברירת המחדל `{blocked:true, soonRules:[{stage:'last', days:7}]}`. כלל לא תקין (מפתח חסר או נוסף, ערך שאינו בוליאני, יותר מ־10 כללים, שלב כפול, `days` שאינו שלם בטווח) נקרא כברירת המחדל **כולה**, לא כשילוב; הקובץ אינו נחשב פגום בגללו. **הצורה הקודמת `{blocked, soon, soonDays}` (2026-12-17 בבוקר) אינה מוגרת ואינה נקראת: היא לא תקינה, ולכן נקראת כברירת המחדל כולה.** כתיבה דורשת `template.edit`; המאשר דוחה תוכן לא תקין (`forbidden-content`), גם בקובץ תבנית חדש. קריאה: `templates.riskRuleOf(templateDoc)` (תבנית מוסתרת = ברירת המחדל). **הגירסה אינה מקבלת עותק:** היא קוראת את הכלל חי דרך `origin.templateId` (§6), ובקובץ גירסה הנתיב `riskRule` אינו קיים. שכפול תבנית (`cloneTemplate`) מעתיק כלל תקין כאלמנט חדש.

## 6. `versions/<file>.json`
> **מבנה v3 (נוכחי):** `schemaVersion: 3`, אין `meta.releaseManager`, אין `ownerRole` בהגדרות, אין `members` ואין `stage.access`; יש `managers`, `team` (`team:<positionId>:<usrId>`) ו־`item.access` (§11). הדוגמה שלהלן מציגה צורה ישנה לצורך המבנה הכללי בלבד.
```json
{
  "schemaVersion": 3,
  "id": "ver_9fk2la01",
  "origin": { "templateId": "tpl_r3l3as01", "templateRev": 7, "createdAt": "", "createdBy": {} },
  "meta": {
    "name":           { "rev": 1, "by": {}, "at": "", "history": [], "value": "גבייה 4.2" },
    "versionNumber":  { "...": "...", "value": "4.2.0" },
    "productId":      { "...": "...", "value": "prd_a1b2c3d4" },
    "tags":           { "...": "...", "value": ["tag_a1b2c3d4"] },  // ids from settings.tags.list; ids of deleted tags stay on the version (shown as removable chips)
    "plannedRelease": { "...": "...", "value": "2026-12-20" },
    "jiraLink":       { "...": "...", "value": "https://jira/…" },
    "notes":          { "...": "...", "value": "" },
    "status":         { "...": "...", "value": "planning" }   // lifecycle (SPEC 5.4): planning = active (old planning/development/testing/ready all read as active), on_hold, released, cancelled
  },
  "rules": { "rev": 1, "...": "...", "releaseGate": "warn", "requireNoteOnOverride": true },
  "linkedScreens": {
    "scr_a1b2c3d4": { "rev": 1, "by": {}, "at": "", "note": "", "history": [],
                      "hidden": false, "order": 10, "name": "לוח משימות", "url": "https://dev.azure.com/…" }
  },
  "stages": [
    {
      "id": "stg_dev00001",
      "origin": { "templateStageId": "stg_dev00001" },
      "def": { "...": "כמו בתבנית" },
      "items": [
        {
          "id": "itm_cfreez01",
          "origin": { "templateItemId": "itm_cfreez01" },
          "def": { "...": "כמו בתבנית" },
          "value": { "rev": 2, "by": {}, "at": "", "note": "", "history": [],
                     "data": { "date": "2026-12-10" }, "na": null }
        }
      ]
    }
  ]
}
```
- `value.na`: `null` או `{ "reason": "..." }`.
- `value.dueDate` ו־`def.dueOffsetDays` הוסרו (2026-12-17): תאריך היעד הוא של שלב, `stage.def.targetDate` (`YYYY-MM-DD`, אופציונלי, בקובץ הגירסה בלבד, נערך במגירת הפרטים כעריכת `stage:<id>.def`); מפתחות ישנים בקבצים מתעלמים מהם, בלי מיגרציה. `value.assignee` הוסר (2026-12-12): האחראי נגזר מתפקידי השדה והצוות; מפתח ישן בנתונים נתעלם ממנו, בלי מיגרציה.
- סוג שדה (`def.type`) אינו ניתן לשינוי אחרי היצירה.
- `config.pattern` בשדה `text` משפיע על "הושלם". תלות `block` בשלב ללא שדות חובה נחשבת מתקיימת.
- הערה חובה בדריסה (`requireNoteOnOverride`) חלה על כל סוגי האלמנטים, חוץ ממילוי ראשון של ערך ריק. היא לא חלה על תבניות (אין להן `meta`).
- `value.data`: המבנה נקבע לפי סוג השדה (FIELD_TYPES).
- סוגים עם תת־ערכים (checklist, gonogo) מחזיקים `value.entries: { <key>: { rev, by, at, note, history, data } }`.
- **שדות רשימה דינמית (`list_*`, FIELD_TYPES "רשימות דינמיות"):** כל שורה היא ערך ב־`value.entries`, עם מפתח `row_xxxxxxxx` ושדות נוספים על המטא־דאטה הרגילה: `hidden` (הסרה = `true`, ניתן לשחזור) ו־`order`. `value.noContent` (`null` או `{ "reason": "..." }`) הוא חלק מאלמנט `item.value`, לצד `value.na`; הוא תקף רק כשאין שורות נספרות (FIELD_TYPES).
  - **הוספת שורה** = הוספת אלמנט חדש `item:<id>.value.entries.<rowId>` (`rev: 1`). היא לא נוגעת ב־`rev` של `item.value`, ולכן שתי הוספות מקבילות לאותו שדה לא מתנגשות. עריכה או הסרה של שורה קיימת נבדקות מול ה־`rev` של אותה שורה בלבד (נתיב `dirty` זהה לנתיב הקיים של תת־ערך).
  - אם `item.value` חסר ב־`fresh` בעת הוספת שורה, המיזוג יוצר אותו ריק (`rev: 1`, `data: null`) יחד עם השורה (`paths.ensureItemValue`).
  - שורה שנוספה ועדיין לא נשמרה ומוסרת בממשק נזרקת מה־`dirty` (`session.discard`) ולא נכתבת כשורה מוסתרת.
  - `history` של שורה: 10 אחרונים, כמו כל אלמנט. שורות מוסתרות נשארות בקובץ ובהיסטוריה.
  - אין שינוי ב־`schemaVersion`: התוספת חיבורית (סוגי שדה ושדות חדשים בלבד).
- **מסכים מקושרים (`linkedScreens`, SPEC §5.3ב):** מפה ברמה העליונה של קובץ הגירסה, מפתח `scr_xxxxxxxx` (בדיוק `scr_` + 8 תווי base36). כל מסך הוא אלמנט (`rev`, `by`, `at`, `note`, `history`) עם `name`, `url` (רק `http`/`https` בלי פרטי התחברות), `hidden` (הסרה = `true`, ניתן לשחזור) ו־`order` (מקסימום+10; שוויון לפי `at` ואז מזהה).
  - **נתיב `dirty`:** `screen:<scrId>`. הוספה = אלמנט חדש (`rev: 1`) שלא נוגע באף אלמנט אחר, ולכן שתי הוספות מקבילות לא מתנגשות; עריכה או הסרה נבדקות מול ה־`rev` של אותו מסך. אם `linkedScreens` חסר (גירסה ישנה) יוצרים אותו ריק עם ההוספה הראשונה.
  - **מפתחות שמורים:** `__proto__`, `constructor`, `prototype` נדחים בנתיבים (זורקים).
  - **פגום:** רשומה שאינה אובייקט, `null` או מפתח לא חוקי מדולגת ולא נדרסת, והפאנל מציג "N מסכים מקושרים פגומים דולגו" (SPEC §7). `linkedScreens` שכולו לא אובייקט לא מציג אזהרה (ידוע).
  - **בתבנית אין `linkedScreens`.** גירסה חדשה נוצרת בלי מסכים, ושכפול או משיכה מהתבנית לא נוגעים בהם.
  - אין שינוי ב־`schemaVersion`: התוספת חיבורית.
- **רשימות צד (`sideLists`, SPEC §5.3ג):** מפה ברמה העליונה, מפתח `lst_xxxxxxxx` (`lst_` + 8 base36). כל רשימה היא אלמנט עם `name` (חובה), `type` (אחד מ־8 `list_*`, קבוע), `config` (ב־`list_table` רק `columns`; בשאר בדיוק `{}`), `hidden`, `order` ו־`entries: { "row_xxxxxxxx": אלמנט שורה }` כמו בשדות רשימה. אין `na`, `noContent`, `access`.
  - **נתיבי `dirty`:** `sidelist:<lstId>` (הוספה, שם, עמודות, הסתרה) ו־`sidelist:<lstId>.entries.<rowId>`. הוספות מקבילות לא מתנגשות; עריכה נבדקת מול ה־`rev` של האלמנט. שורה דורשת רשימה שמורה או רשימה שנוספת באותה שמירה.
  - **`owner` (אופציונלי, נוסף 2026-12-12, SPEC §5.3ג):** מחרוזת = מזהה המשתמש שיצר רשימה "אישית"; חסר = משותפת. נבחר ביצירה בלבד. הפרטיות ברמת הממשק בלבד (הקבצים קריאים): רשימה אישית של אחר מוסתרת בממשק ומודרת מהדפסה, מ־CSV ומ"המשימות שלי". `linkedScreens` ללא `owner`.
  - **אכיפה:** דרגה `member-or-manager` (משובץ לא מוסתר ב־`team` השמור, או דרגת manager). `owner` מותר ביצירה רק אם הוא מזהה המשתמש השומר (ריק או לא מחרוזת נדחים), ובעריכה נדחה כל שינוי, הוספה או הסרה שלו. כל חבר עדיין רשאי לערוך רשימה אישית של אחר. נדחים: סוג לא חוקי או שינוי סוג, שם ריק, מפתחות meta או `entries` בתוכן הרשימה, הסרת עמודה שמורה או שינוי `kind`, מפתחות שמורים, כל נתיב `sidelist:` בתבנית; `createVersion` דורש `sideLists` חסר או ריק.
  - **פגום:** רשומה פגומה מדולגת ולא נדרסת ("N רשימות צד פגומות דולגו"). לא נכנסות לאף חישוב מצב (SPEC §6), מלבד שורת `list_tasks` פתוחה ב"המשימות שלי". אין שינוי ב־`schemaVersion`.
  - **`embed` בוטל (2026-12-07):** אין סוג כזה. מסך מקושר רק ב־`linkedScreens`.
- **רכיבים (`components`, `componentData`, `componentSnapshot`; נבנה 2026-12-17, SPEC §5.13; אין שינוי ב־`schemaVersion`):**
  - `components`: מפה `cmp_id → אלמנט {order, hidden}`, הרשימה של הגירסה עצמה. גירסה חדשה מקבלת עותק של הרשומות הגלויות של התבנית (אותו `order`, `hidden: false`, אלמנטים חדשים של היוצר; בלי רכיבים אין מפתח). הסרה = `hidden: true` והנתונים נשמרים. נתיב: `component:<cmpId>`.
  - `componentData.<cmpId>.records.<recId>`: שורה של בלוק טבלה (בונה חופשי, 2026-12-20), אלמנט עם בדיוק `{blockId: blk_, cells: {col_ → ערך: null, בוליאני, מספר, מחרוזת או {url, label}}, kinds: {col_ → סוג העמודה שבו הוזן התא}, order: number, hidden: boolean}` (אין `status`; ל־`kinds` בדיוק המפתחות של `cells`, וכל ערך סוג עמודה מוכר). תא שסוגו ב־`kinds` שונה מסוג העמודה הנוכחי ואינו ריק "קפוא": מוצג לפי הסוג הישן עד שנכתב מחדש (SPEC 5.13). `blockId` לא משתנה אחרי השמירה. נתיב: `cmp:<cmpId>.rec:<recId>`; השורה הראשונה יוצרת את המיכלים. שורה חדשה נוספת בסוף (`order` = המקסימום + 10); אין סידור.
  - `componentData.<cmpId>.fields.<fldId>`: ערך של שדה בקבוצת שדות, אלמנט עם בדיוק `{data: {...}, kind}` (‏`data` באותה צורה כמו `value.data` של שדה בגירסה; `kind` = סוג השדה בזמן הכתיבה, אחד מסוגי השדה), עד 40,000 תווים. ערך לא ריק ש־`kind` שלו שונה מסוג השדה הנוכחי "קפוא" עד שנכתב מחדש, ואז מוחלף (לא ממוזג). נתיב: `cmp:<cmpId>.field:<fldId>`. הנתיב `cmp:<cmpId>.field:<fldId>.entries.<row>` נדחה (`unknown-path`).
  - **אכיפה:** הנתיבים בדרגת `member-or-manager` (כמו רשימות צד, על הצוות השמור). רשומה דורשת שהרכיב ברשימת הגירסה (שמור, או נוסף באותה שמירה). **נעילה:** כשהסטטוס השמור `released` או `cancelled`, כל נתיב `component:` / `cmp:` נדחה (`reason: 'locked-version'`), גם כשהאכיפה כבויה או בלי `permissions.json` (בדיקה ב־`authorize.check` לפני היציאה המוקדמת).
  - **גירסה חדשה:** `components` חייב להיות שווה בדיוק לרשומות הגלויות של התבנית; `componentData` חסר או ריק; בלי `componentSnapshot`.
  - `componentSnapshot` (רק בעותק ארכיון, §9): בדיוק `{at, components: {cmp_id → הגדרה}}`.
  - **פגום:** שורה שאינה אובייקט, מפתח לא חוקי או `blockId` לא חוקי מדולגת ולא נדרסת.
- **העברת שדה בין שלבים:** `item.def.stageId` הוא השלב האב הקובע של השדה, והוא חלק מאלמנט `item:<id>.def` (עריכה רגילה: `rev`, `history`, התנגשות). בעת מיזוג, אם `def.stageId` שונה מהשלב שמכיל את השדה ב־`fresh`, השדה (כולל `value`) מועבר פיזית לשלב היעד. `paths.setAt` לנתיב `itemDef` מבצע זאת. שדות קיימים בלי `stageId` נחשבים שייכים לשלב שמכיל אותם. העברה לא משפיעה על `origin` או על `dependsOn`.
- **הוסרה קבוצת "פרטי גירסה" (2026-12-12):** אין יותר `def.kind` על שלב ואין מזהה קבוע `stg_vdetails`. כל שלב הוא שלב רגיל (id אקראי `stg_` + 8 תווים), נספר בהתקדמות ובשלב הנוכחי, ו־`cloneTemplate` נותן לכל שלב מזהה חדש. אין מיגרציה: קובץ ישן עם שלב כזה יוצג כשלב רגיל. אין שינוי ב־`schemaVersion`.
- **שכפול:** שדה/שלב משוכפל הוא אלמנט חדש (`rev: 1`, מזהים חדשים, בלי `origin`); `value` לא מועתק.
- שדה או שלב שנוספו בגירסה בלבד הם בלי `origin`.
- **משיכה מהתבנית:** מציגים שלבים ושדות בתבנית שה־id שלהם לא מופיע ב־`origin` של אף שלב או שדה בגירסה.

## 7. אלגוריתם שמירה
**מצב בזיכרון:** `base`, התוכן כפי שנטען; `dirty`, מפה של `path → { baseRev, newContent }`.
נתיבי `dirty`: `meta.<field>`, `rules`, `stage:<id>.def`, `item:<id>.def`, `item:<id>.access`, `team:<positionId>:<usrId>`, `manager:<usrId>`, `item:<id>.value`, `item:<id>.value.entries.<key>`, `screen:<scrId>`, `component:<cmpId>`, `cmp:<cmpId>.rec:<recId>`, `cmp:<cmpId>.field:<fldId>` (גירסה), `def`, `block:<blkId>` (קובץ רכיב); הוספה של שלב/שדה/משתמש שלמים: `stage:<id>`, `item:<id>`, `user:<id>`. (אין `member:` ואין `stage:<id>.access`.) בהגדרות, `archiveAfterDays`, ‏`refreshSeconds`, ‏`exportFolder` ו־`backupFolder` נכתבים כ־last-writer-wins.

1. **קריאה טרייה** של הקובץ מהדיסק → `fresh`.
2. לכל אלמנט ב־`dirty`:
   - לא קיים ב־`fresh` (אלמנט חדש): מוסיפים.
   - `fresh.rev == baseRev`: מחילים. `rev+1`, `by`, `at`, `note`, ומכניסים את התוכן הקודם ל־`history` (חותכים ל־10).
   - `fresh.rev != baseRev`: **התנגשות**, האלמנט נאסף לרשימה.
3. אם יש התנגשויות, מציגים דיאלוג. לכל אחת: הערך שלי מול הערך הנוכחי, מי, מתי ו־note.
   הבחירות: **שמור את שלי** (מחיל מעל `fresh.rev`, ואם `requireNoteOnOverride` אז נדרשת הערה), **השאר את שלהם**, או **ערוך** (חוזר לטופס עם הערך העדכני).
   אחרי ההחלטה ממשיכים לשלב 4 עם התוכן הממוזג. אם אחרי הדיאלוג הקובץ השתנה שוב, חוזרים לשלב 1.
4. **כתיבה:** `createWritable()` → `write(JSON)` → `close()`, ומיד אחר כך:
5. **אימות:** קוראים שוב, ומוודאים שכל אלמנט שהוחל קיים עם ה־`rev` וה־`by.id` שלי.
   - הצליח: `base = fresh`, מנקים את `dirty`, מציגים "נשמר".
   - נכשל (מישהו כתב באותו רגע): חוזרים לשלב 1 עם אותו `dirty`. עד 3 ניסיונות, אחר כך שגיאה גלויה, והשינויים נשארים בטופס.
6. דריסת ערך שנקבע על ידי משתמש אחר (גם בלי התנגשות): אם `requireNoteOnOverride`, השמירה מבקשת הערה.

**מחיקה לצמיתות (SPEC 5.17):** רשומת `dirty` על נתיב האלמנט (שלב, שדה, שורה, רשימת צד, מסך, צוות, מנהל, בעלים, רשומת רכיב, בלוק, שורת רכיב, משתמש) עם `{ baseRev, deleted: true, newContent: null, stamp }`; `stamp` = כל ה־`rev` שבתוך האלמנט. המיזוג מבצע מחיקות ראשונות (שדה לפני שלבו). אלמנט שכבר לא קיים = הוחל; `rev` או `stamp` שונה = התנגשות (`theirs` משאיר את האלמנט); שלב ובו שדה שהמשתמש לא ראה = התנגשות; עריכה של אלמנט שנמחק = התנגשות (לא יוצרת אותו מחדש). לפני מחיקת שלב או שדה מוסרות תלויות שמצביעות עליו, בעריכה רגילה. השמטת אפשרות, פריט צ'קליסט או עמודה מהגדרה היא עריכה רגילה, והמיזוג מנקה את הערכים והשורות שהצביעו עליה. קובץ שלם (גירסה, עותק ארכיון, תבנית, רכיב) נמחק במתודת ה־API ‏`delete` עם `stamp` של כל הקובץ.

אותו אלגוריתם משמש לתבניות, ל־settings ול־users.

## 8. קריאה ורענון
- הדשבורד קורא את כל `versions/*.json`. ברענון בודק `lastModified` וקורא רק קבצים שהשתנו.
- `JSON.parse` שנכשל: מסמנים את הקובץ כפגום בדשבורד, לא נוגעים בו.

## 9. ארכיון
1. מזהים גירסה ש־`meta.status` שלה `released` או `cancelled`, ו־`meta.status.at` ישן מ־`archiveAfterDays`.
2. כותבים עותק ל־`archive/<YYYY>/<file>` (אם קיים עם אותו תוכן, ממשיכים).
3. מאמתים קריאה, קוראים שוב את המקור (אם השתנה מאז ההעתקה: תוצאה `changed`, לא מוחקים), ואז `removeEntry` מ־`versions/`. `NotFoundError` = מישהו אחר כבר העביר, מתעלמים.
4. שחזור: הפעולה ההפוכה. אם הסטטוס היה מחזיר את הגירסה מיד לארכיון, נדרש סטטוס חדש.
5. **תמונת מצב של רכיבים (2026-12-17):** בכתיבת העותק (שלב 2) נוסף לו `componentSnapshot` (הגדרות הרכיבים הגלויים ברשימת הגירסה, מהספרייה שנקראה בטעינת הדשבורד; בלי רכיבים או בלי קריאה מוצלחת של הספרייה: אין). כל השוואות המעבר (העותק מול המקור, ההיתרים במאשר) מתעלמות ממנו, ובשחזור הוא לא נכתב לקובץ הפעיל.

## 10. הרשאות (נבנה; SPEC §5.2א, docs/PERMISSIONS_DESIGN.md)
כל הפריטים כאן אלמנטים עם `rev`/`history` (§2) ונשמרים באלגוריתם §7. **מערכת** = מה שנקרא עד כה "מוצר"; המזהים (`prd_`, `productId`) נשארים.

**אכיפה בשמירה:** `requiredObjects(dirtyPaths, freshDoc)` (בשרת, C# `Permissions/Requirements/RequiredObjects.cs`; עותק ה־JS הוסר 2026-12-21) ממפה נתיבי `dirty` לאובייקטי קטלוג (`meta.*` ← `version.meta.edit`; `item:<id>.value*` ← דרגת הצוות `perform`/`slot` (§11, אין אובייקט); `meta.status` ← `version.status.set` / `version.release` (+ `version.gate.override`); `stage:*`/`item:*.def` ← `version.structure.edit`; כללים ← `version.rules.edit`; `screen:*`  ← `version.screens.edit`; `membership:*` ← `members.manage`; `team:*`, `manager:*` ← דרגת המנהל (§11); `positionRole:*`, `enforcement`, `roles` ← `permissions.manage`). C# `PermissionAuthorizer` (`server/src/VersionTracker.Application/Authorization/`) מזריק מאשר ל־C# `StorageService` (`Storage/`); `StorageService` (save/merge) מחזיר סטטוס `forbidden` כשחסר אובייקט. נתיבים ב־`paths.js`: `team:`, `manager:`, `membership:`, `positionRole:`, `enforcement` (סקלרי), ורשימת `positions`. (`member:` ו־`request:` נמחקו.)

### 10.1 `config/permissions.json` (קובץ חדש)
```json
{
  "schemaVersion": 1,
  "enforcement": "off",
  "roles": { "rev": 1, "by": {}, "at": "", "history": [], "list": [
    { "id": "role_admin", "name": "מנהל הרשאות", "objects": ["permissions.manage", "scope.all", "..."], "hidden": false }
  ]},
  "positionRoles": {
    "qa": { "rev": 1, "by": {}, "at": "", "history": [], "roleIds": ["role_lead"] }
  },
  "memberships": {
    "prd_a1b2c3d4:usr_k2m9x1a0": { "rev": 1, "by": {}, "at": "", "history": [], "hidden": false }
  }
}
```
- `enforcement`: `off` (ברירת מחדל, הכלי פועל כמו היום) או `on`. סקלרי, last-writer-wins.
- `roles`: רשימת רולים, כל אחד עם `objects` (מזהים מהקטלוג שבקוד, SPEC §5.2א). הסרה = `hidden: true`; מחיקה חסומה כשבשימוש (תפקיד ממופה, משתמש עם רול ישיר). אובייקט שנעלם מהקטלוג נשמר ולא נבדק; אובייקט חדש לא ניתן לאף רול עד שמנהל מסמן.
- `positionRoles`: אלמנט לכל תפקיד (המפתח הוא מזהה התפקיד), עם `roleIds`.
- `memberships`: שיוך משתמשים למערכת (`members.manage`), מפתח `<productId>:<userId>`, אלמנט לכל חברות (הוספות מקבילות לא מתנגשות). הסרה = `hidden: true`. נתיב `dirty`: `membership:<key>`. אינו מקנה דבר בגירסאות.
- **אין `requests`:** בקשות הצטרפות (לגירסה ולמערכת) נמחקו ב־2026-12-04; מפתח `requests` שנשאר בקובץ ישן אינו נקרא.
- **מחזיק פעיל של `permissions.manage`:** משתמש `active` שאחד מרולי תפקידיו או `directRoles` שלו מכיל אותו. אי אפשר להפעיל `enforcement` בלעדיו, ואי אפשר להסיר אותו מהאחרון.
- **אתחול ומנהל ראשון:** אין "הגדרות התקנה". הטאב "הרשאות" גלוי כל עוד `permissions.json` חסר; "אתחול" יוצר אותו עם ה־seed (`role_admin`: הכול; `role_lead`: כל `version.*` ו־`template.*` ו־`members.manage`; `role_contributor` ו־`role_viewer`: `template.view`; הקטלוג 17 אובייקטים מאז 2026-12-17; `components.manage` ניתן אוטומטית עם `permissions.manage`) ומעביר את settings ו־users ל־v2. המאתחל מעניק לעצמו `role_admin` (כש־`enforcement` כבוי הכול מותר) ואז מפעיל `enforcement`.

### 10.2 שינויים בקבצים קיימים
- **`settings.json`:** המפתח `roles` מקבל את השם `positions` (מזהים ללא שינוי). הקוד קורא את שני השמות ורושם את החדש. `schemaVersion` עולה ל־2, כך שלקוח ישן פותח את הקובץ לקריאה בלבד ולא דורס אותו (SPEC §7). ב־v2 נשמרת מראה קפואה של `roles` הישן. `status` חסר = `active`; `status` לא מוכר = `pending` (נכשל סגור). הסכמה לפי קובץ (settings ו־users ב־2, השאר ב־1); `storage.migrate` הוא קריאה-כתיבה של קובץ שלם, לשימוש "אתחול" בלבד.
- **`users.json`:** המפתח `roles` של המשתמש הופך ל־`positions` (אותה קריאה כפולה, `schemaVersion` 2), ונוספים:
  - `directRoles`: רולים ישירים אופציונליים (חריגה).
  - `status`: `pending` (נרשם בעצמו, ממתין; התפקידים שביקש ב־`requestedPositions`), `rejected` (הבקשה נדחתה; `rejectReason` אופציונלי, `requestedPositions` נשמר; המשתמש עצמו רשאי להחזיר ל־`pending`), `provisioned` (הוקם מראש על ידי `permissions.manage`, עוד לא נתבע) או `active`. משתמש שאינו `active` לא מקבל אובייקטים. נתבע בהזנת ת"ז תואמת, ואז `active` והמכשיר נקשר.
- **קובץ גירסה:** אין מפת `members` (נמחקה 2026-12-04); חברי הגירסה נגזרים מ־`team` (§11). **אין ירושת חברות מהמערכת** (בוטלה 2026-12-02): `memberships` של מערכת נשארות כנתונים ואינן מקנות דבר.
- **תבניות:** כולן גלובליות; בגירסה 3 נושאות `performers` לכל שדה (§11).

## 11. צוות הגירסה, שכבה ב (נבנה 2026-12-04; SPEC §5.2ב, docs/VERSION_TEAM_DESIGN.md)
כל הפריטים אלמנטים עם `rev`/`history` (§2). `schemaVersion` של תבנית וגירסה: **3**, והוא פירושו המבנה הזה. **אין מעבר מסכמות קודמות ואין מצב "ישן"** (הוכרע 2026-12-04, המוצר מעולם לא הותקן); קובץ v4 ומעלה הוא "חדש" ונפתח לקריאה בלבד.

- **`item:<id>.access`** (אלמנט נפרד, לא בתוך `def`; בתבנית ובגירסה): `{ "performers": "all" | [positionId, ...] }`. **חובה** לכל שדה שאינו לתצוגה בלבד (heading/info, שלהם אין `access`). `"all"` = כל חברי הגירסה; רשימה = 1 עד 50 מזהי תפקיד שונים; מזהה תקין הוא `^[a-z][a-z0-9_]*$` ואינו מילה שמורה (`constructor`, `prototype`). `"all"` אסור ב־go/no-go ובאישור מסוג `all`. חסר, פגום או לא תקין = "פגום": השדה נעול לכולם כולל `scope.all`, ומנהל מתקן. אין `stage:<id>.access`: "האחראים על השלב" נגזרים מאיחוד התפקידים של שדותיו.
- **`def.config.approvalMode`** בשדה `approval`: `"any"` (ברירת מחדל; כל ערך אחר נקרא `any`) או `"all"`.
- **`team`** (גירסה בלבד): `{ "<positionId>:<usrId>": element{hidden} }`, נתיב `dirty` `team:<positionId>:<usrId>`. אלמנט לכל שיבוץ, כך ששני שיבוצים מקבילים לא מתנגשים; הסרה = `hidden: true` (שיבוץ חוזר של אותו זוג משחזר את האלמנט). מפתח לא תקין או אלמנט שאינו אובייקט מדולג ומסומן פגום; `team` שאינו אובייקט = פגום (אף אחד). חסר = צוות ריק. **חברי הגירסה** = כל המשובצים. **תפקידי הגירסה** = התפקידים של שדות גלויים בשלבים גלויים; תפקיד בלי משובץ גלוי = "לא משובץ".
- **`managers`** (גירסה): `{ "<usrId>": element{hidden} }`, נתיב `manager:<usrId>`. ברירת מחדל בפתיחה: היוצר בלבד. אחראי המערכת הוא מנהל מכוח `settings.owners` (לא נכתב בקובץ הגירסה). גירסה בלי `managers`: אין מנהל עד שאחראי מערכת או `scope.all` מוסיפים.
- **`settings.owners`**: `{ "<prd>:<usr>": element{hidden} }`, נתיב `owner:<prd>:<usr>`, בניהול `products.manage`. הקובץ נשאר `schemaVersion` 2, ו־`owners` אופציונלי.
- **`settings.leads`**: כמו `owners`, נתיב `lead:<prd>:<usr>`; לא משתתף בשום בדיקת הרשאה, רק בסינון "שלי".
- **ערכי אישור (`approval`):** "רגיל" (`any`): `value.data.decision` כמו תמיד. "של כולם" (`all`): `value.entries.<positionId>.data = { decision, comment }`, תת־ערך לכל תפקיד; הושלם כשלכל תפקיד של השדה יש `approved`, נדחה כשתפקיד כלשהו `rejected`. רשומות של תפקיד שהוסר מהשדה מתעלמים מהן; תפקיד שנוסף חסר ולכן מחזיר ל"לא הושלם". האישור שייך לתפקיד: הוא נשאר אחרי החלפת משובץ, וה־`by` של תת־הערך שומר מי אישר.
- **go/no-go** (`value.entries.<positionId>`): מפתח = מזהה התפקיד בלבד (אין עוד `u-<userId>`). כל משובץ לתפקיד מצביע בשמו. בשדות שנספרים לפי תפקיד (go/no-go, אישור `all`) `value.na` ו־`value.noContent` אינם מכובדים.
- **אכיפה בשמירה (דרגות, בשרת `RequiredAccess.cs`; בדף `versionAccess.js` להסתרה):** `team:*` ו־`manager:*` ← דרגת מנהל (מנהל גירסה, אחראי מערכת, `scope.all`), ושיבוץ חדש רק של משתמש פעיל שמחזיק בתפקיד ושהתפקיד הוא תפקיד של הגירסה; `item:<id>.access` בגירסה ← `version.structure.edit` (בתבנית `template.edit`); ערך שדה ← `perform` (משובץ לתפקיד השדה או "all" ומשובץ כלשהו); אישור או הצבעה בתפקיד ← `slot` (משובץ לאותו תפקיד). אין עקיפה למנהל, לאחראי מערכת או ל־`scope.all`. חריג יחיד: שמירה שנוגעת רק ב־`value.dueDate` של שדה מתקבלת גם מדרגת מנהל. עם `enforcement` כבוי הממשק לא נועל שדות לא משובצים, אך אישור והצבעה נבדקים תמיד (`applyDecision`, סיבות הדחייה `unstaffed`, `not-slot`, `role`).
- **יצירת גירסה (אכיפה בשמירה):** `schemaVersion: 3`; `origin.createdBy` = המבצע; `managers` בדיוק היוצר; `team` רק משובצים תקפים (מחזיקי התפקיד, תפקיד של הגירסה); המבנה תואם לתבנית: שלבים ושדות, **והגדרות השלבים והשדות (`def`) זהות לתבנית**, ו־`item.access` זהה; ערכים ריקים; סטטוס `planning`; התבנית קיימת וגלויה. (ידוע: `rules`, `linkedScreens` ו־`meta` לא מושווים לתבנית.)
- **משיכה משדה ושכפול:** שדה שנמשך מהתבנית או משוכפל מקבל את `performers` שלו; `performers` פגום מדולג.
- **הוסרו:** `members` (ו־`via`), `requests`, `stage:<id>.access`, `responsible`, `approvers`, `restrict`, `suggested`, `meta.releaseManager`, והאובייקטים `version.view` / `version.export` / `version.create` / `version.fill`.

## 12. ספריית רכיבים (נבנה 2026-12-17; בונה חופשי מ־2026-12-20; SPEC §5.13)
- **`components/<cmpId>.json`** (`schemaVersion` 1, `id` = שם הקובץ):
  ```json
  { "schemaVersion": 1, "id": "cmp_xxxxxxxx", "rev": 1,
    "def": { "rev": 1, "by": {}, "at": "", "history": [], "name": "רכיב", "description": "", "hidden": false },
    "blocks": {
      "blk_aaaaaaaa": { "rev": 1, "by": {}, "at": "", "history": [], "type": "fields", "title": "פרטים", "order": 10, "hidden": false,
                        "config": { "layout": 2, "fields": [ { "id": "fld_xxxxxxxx", "label": "מטרה", "type": "textarea", "wide": true } ] } },
      "blk_bbbbbbbb": { "rev": 1, "by": {}, "at": "", "history": [], "type": "table", "title": "שלבים", "order": 20, "hidden": false,
                        "config": { "columns": [ { "id": "col_xxxxxxxx", "label": "פעולה", "kind": "text" } ], "numbered": true } } } }
  ```
  - נתיבים: `def` (בדיוק `{name, description, hidden}`) ו־`block:<blkId>` (בדיוק `{type, title, order, hidden, config}`). `type` הוא `fields` או `table` ולא משתנה. שדה: `{id, label, type, wide?, hidden?, options?}`, `type` אחד מ־`text, textarea, number, date, person, select, link, checkbox` (‏`options` תמיד בבחירה; בסוג אחר רק כשנשמרו מהזמן שהיה בחירה); `layout` 1, 2 או 3. עמודה: `{id, label, kind, hidden?, options?}`, `kind` מסוגי `list_table` או `bool`; `config` של טבלה הוא בדיוק `{columns, numbered}`. מזהים ייחודיים; שדה ועמודה שמורים לא נמחקים, ו־`type` של שדה / `kind` של עמודה שמורים יכולים להשתנות (2026-12-21; ערכים קיימים לא מומרים, ר׳ `kinds` / `kind` בנתוני הגירסה, §6). עד 100 שדות, 50 עמודות, 100 בלוקים.
  - קובץ פגום, מ־`schemaVersion` חדש יותר או עם `id` שלא תואם לשם: מוצג כהודעה, לא נדרס, וטאב הרכיב בגירסאות מציג "הגדרת הרכיב אינה זמינה". בלוק מסוג לא מוכר לא נקרא. אין מעבר מהמודל הקודם (`kind`, `sections`, `statuses`, `fields`).
- **הרשאה:** יצירה ושמירה של קובץ רכיב דורשות `components.manage` (G). אין קובץ סביבות (הוסר 2026-12-21).

## 13. ניהול כלי ה־AI ואישורים (נבנה 2026-12-21; SPEC §5.16)
- `config/mcp-admin.json`: `{schemaVersion: 1, tools: {<שם כלי>: {rev, by, at, note, history, enabled, approval, explanation}}}`. נתיב אלמנט `mcpTool:<כלי>` (מפתח `^[a-z][a-z0-9_]*$`, כלי מוכר בלבד). חסר = פעיל ובלי אישור.
- `config/mcp-requests/<userId>.json`: `{schemaVersion: 1, requests: {<apr_xxxxxxxx>: {rev, by, at, note, history, tool, label, explanation, args, argsKey, createdAt, status, reason?}}}`. נתיב אלמנט `mcpRequest:<apr_…>`. `status`: `pending` / `approved` / `rejected` / `cancelled` / `used`; "פג תוקף" נגזר (24 שעות מ־`createdAt`). `argsKey` = JSON קנוני של `args` בלי `dry_run`. מזהה `apr_` חדש ב־IdFactory וב־`js/core/ids.js`.
