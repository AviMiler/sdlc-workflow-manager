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
```
- שם קובץ גירסה: `<productId>__<versionNumber>__<rand4>.json` (תווים לא חוקיים מוחלפים ב־`_`).
  לפני יצירה בודקים שאין גירסה עם אותה מערכת ומספר, ואם יש מציגים אזהרה.
- מזהים: `prefix_` + 8 תווי base36 אקראיים (`stg_`, `itm_`, `tpl_`, `ver_`, `usr_`, `prd_`, `opt_`, `ent_` לפריטי צ'קליסט, `row_` לשורות בשדות רשימה, `col_` לעמודות בטבלה, `scr_` למסכים מקושרים בגירסה: בדיוק `scr_` + 8 תווי base36). לא משתנים ולא ממוחזרים אף פעם.
- כל קובץ מתחיל ב־`"schemaVersion"`: 2 לקבצי גירסה, ארכיון ותבניות (שכבה ב, §11); 2 ל־`settings.json` ול־`users.json` אחרי "אתחול" ההרשאות (§10.2); 1 לשאר (`permissions.json`). קובץ v1 של גירסה או תבנית משודרג בקריאה בזיכרון (`schema.upgradeStructure`) ונכתב כ־v2 בשמירה הראשונה.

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
  "archiveAfterDays": 30,
  "refreshSeconds": 30
}
```
- **קובץ חדש (2026-12-03):** `roles.list` (ובקובץ v2 `positions.list`) מתחיל **ריק**: אין תפקידי ברירת מחדל, והדוגמה למעלה להמחשת המבנה בלבד. כל עוד הרשימה ריקה רישום משתמש ועריכת תפקידים לא דורשים תפקיד.
- `owners` (אופציונלי, חסר = ריק; **הקובץ נשאר `schemaVersion` 2**, אין העלאה): אחראי מערכת, אלמנט לכל זוג `<productId>:<userId>` (נתיב `dirty`: `owner:<prd>:<usr>`), הסרה = `hidden: true`. מנוהל בידי `products.manage`. ראו §11.
- `release_manager` הוסר מרשימת ברירת המחדל של התפקידים (2026-12-02); נתונים קיימים לא נמחקים.
- תפקיד יכול להיות `hidden: true`, וגם ניתן למחיקה (`deleteRole`). רשימת התפקידים הפעילים (`activeRoles`) לא כוללת מוסתרים; תפקיד מוסתר שכבר משויך נשמר.
- **מחיקת תפקיד** נחסמת כשהתפקיד בשימוש (`roleUsage`): משתמשים לא מוסתרים (`users.json`), ותבניות וגירסאות פעילות שבשלבים ושדות גלויים משתמשים בו (שורות `responsible`/`approvers`/`restrict` שב־`access`, §11; בקבצי v1 שלא שודרגו: `ownerRole`, `config.role`, `config.roles`). **לא נסרקים:** גירסאות בארכיון, שלבים ושדות מוסתרים, משתמשים מוסתרים וקבצים לא קריאים. דיאלוג האישור מציין זאת ומציע הסתרה כחלופה בטוחה. מזהה שנמחק אינו נוצר מחדש. מערכות: הסתרה בלבד.
- `archiveAfterDays` ו־`refreshSeconds` הם ערכים סקלריים בקובץ, ללא `rev`: האחרון שכותב גובר (last-writer-wins).
- **מתוכנן (§10):** `roles` מקבל את השם `positions`, ו־`schemaVersion` עולה ל־2.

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

**מתוכנן (§10):** `roles` של המשתמש הופך ל־`positions`, ונוספים `directRoles` ו־`status` (`pending` / `provisioned` / `active`); `schemaVersion` 2.

## 5. `templates/<templateId>.json`
> דוגמה במבנה v1 לקריאה. ב־v2 (שכבה ב) `ownerRole` לא נכתב, ובמקומו `stage.access` / `item.access` (§11), ו־`schemaVersion: 2`.
```json
{
  "schemaVersion": 1,
  "id": "tpl_r3l3as01",
  "rev": 7,
  "def": { "rev": 2, "by": {}, "at": "", "history": [],
           "name": "שחרור רגיל", "description": "", "versionType": "minor", "hidden": false },
  "rules": { "rev": 1, "by": {}, "at": "", "history": [],
             "releaseGate": "warn", "requireNoteOnOverride": true },
  "stages": [
    {
      "id": "stg_dev00001",
      "def": { "rev": 1, "by": {}, "at": "", "history": [],
               "title": "פיתוח", "order": 20, "ownerRole": "dev",
               "description": "", "dependsOn": [{ "stageId": "stg_plan0001", "mode": "warn" }],
               "hidden": false },
      "items": [
        {
          "id": "itm_cfreez01",
          "def": { "rev": 1, "by": {}, "at": "", "history": [],
                   "type": "date", "label": "Code Freeze", "help": "",
                   "requirement": "warn", "allowNA": false,
                   "ownerRole": "dev", "dueOffsetDays": null,
                   "dependsOn": [], "order": 10, "config": {}, "hidden": false }
        }
      ]
    }
  ]
}
```
- `rev` ברמת הקובץ עולה בכל שמירה של התבנית. גירסה שומרת את ה־`rev` של התבנית ממנו נוצרה.
- בתבנית אין `value`.

## 6. `versions/<file>.json`
> דוגמה במבנה v1 לקריאה. ב־v2: `schemaVersion: 2`, אין `meta.releaseManager` (ערכים קיימים לא נקראים ולא נמחקים), אין `ownerRole` בהגדרות, ויש `managers`, `members` ו־`stage.access` / `item.access` (§11).
```json
{
  "schemaVersion": 1,
  "id": "ver_9fk2la01",
  "origin": { "templateId": "tpl_r3l3as01", "templateRev": 7, "createdAt": "", "createdBy": {} },
  "meta": {
    "name":           { "rev": 1, "by": {}, "at": "", "history": [], "value": "גבייה 4.2" },
    "versionNumber":  { "...": "...", "value": "4.2.0" },
    "productId":      { "...": "...", "value": "prd_a1b2c3d4" },
    "versionType":    { "...": "...", "value": "minor" },
    "plannedRelease": { "...": "...", "value": "2026-12-20" },
    "releaseManager": { "...": "...", "value": "usr_k2m9x1a0" },
    "jiraLink":       { "...": "...", "value": "https://jira/…" },
    "notes":          { "...": "...", "value": "" },
    "status":         { "...": "...", "value": "development" }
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
- `value.dueDate` (`YYYY-MM-DD`, מחושב מ־`dueOffsetDays` ביצירה, ניתן לעריכה) ו־`value.assignee` (מזהה משתמש): חלק מאלמנט ה־`item.value`.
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
  - **`embed`:** שדה תצוגה בלבד, אין לו `value`; ה־URL שלו ב־`item.def.config.url` (FIELD_TYPES).
- **העברת שדה בין שלבים:** `item.def.stageId` הוא השלב האב הקובע של השדה, והוא חלק מאלמנט `item:<id>.def` (עריכה רגילה: `rev`, `history`, התנגשות). בעת מיזוג, אם `def.stageId` שונה מהשלב שמכיל את השדה ב־`fresh`, השדה (כולל `value`) מועבר פיזית לשלב היעד. `paths.setAt` לנתיב `itemDef` מבצע זאת. שדות קיימים בלי `stageId` נחשבים שייכים לשלב שמכיל אותם. העברה לא משפיעה על `origin` או על `dependsOn`.
- **קבוצת "פרטי גירסה" (2026-12-04):** שלב עם `def.kind: 'details'` ומזהה קבוע `stg_vdetails` (עומד בתבנית `stg_` + 8 תווים), בתבנית ובגירסה, נוצר בהוספת השדה הראשון (הוספת שלב שלם; המזהה הקבוע מונע כפילות, ו־`session.rebase` זורק הוספה ממתינה שכבר קיימת בקובץ הטרי). תמיד ראשון, בלי הסתרה, הזזה, שכפול ותלויות, בלי `stage.access`. לא נספר בהתקדמות, במעקב ובמצב שלב, אך שדותיו נספרים לשער והתראות. משיכה מהתבנית ממזגת לפי `kind`. אין שינוי ב־`schemaVersion`.
- **שכפול:** שדה/שלב משוכפל הוא אלמנט חדש (`rev: 1`, מזהים חדשים, בלי `origin`); `value` לא מועתק.
- שדה או שלב שנוספו בגירסה בלבד הם בלי `origin`.
- **משיכה מהתבנית:** מציגים שלבים ושדות בתבנית שה־id שלהם לא מופיע ב־`origin` של אף שלב או שדה בגירסה.

## 7. אלגוריתם שמירה
**מצב בזיכרון:** `base`, התוכן כפי שנטען; `dirty`, מפה של `path → { baseRev, newContent }`.
נתיבי `dirty`: `meta.<field>`, `rules`, `stage:<id>.def`, `stage:<id>.access`, `item:<id>.def`, `item:<id>.access`, `manager:<usrId>`, `item:<id>.value`, `item:<id>.value.entries.<key>`, `screen:<scrId>`; הוספה של שלב/שדה/משתמש שלמים: `stage:<id>`, `item:<id>`, `user:<id>`. בהגדרות, `archiveAfterDays` ו־`refreshSeconds` נכתבים כ־last-writer-wins.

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

**מחיקה (תבניות בלבד, 2026-12-04):** רשומת `dirty` על נתיב שלם `stage:<id>` / `item:<id>` עם `{ baseRev: <rev של def>, deleted: true, newContent: null }`. המיזוג מבצע מחיקות ראשונות (שדה לפני שלבו). אלמנט שכבר לא קיים = הוחל; `rev` שונה = התנגשות (`theirs` משאיר את האלמנט); שלב ובו שדה שהמשתמש לא ראה = התנגשות. האימות בודק היעדר האלמנט. נדחה בקובץ עם `meta` (גירסה), בנתיב אחר או בלי `baseRev` מספרי; ההרשאה `template.edit`, ו־`stg_vdetails` נדחה. לפני המחיקה מוסרות תלויות (`dependsOn`) שמצביעות על הנמחק, בעריכה רגילה עם `rev` והיסטוריה.

אותו אלגוריתם משמש לתבניות, ל־settings ול־users.

## 8. קריאה ורענון
- הדשבורד קורא את כל `versions/*.json`. ברענון בודק `lastModified` וקורא רק קבצים שהשתנו.
- `JSON.parse` שנכשל: מסמנים את הקובץ כפגום בדשבורד, לא נוגעים בו.

## 9. ארכיון
1. מזהים גירסה ש־`meta.status` שלה `released` או `cancelled`, ו־`meta.status.at` ישן מ־`archiveAfterDays`.
2. כותבים עותק ל־`archive/<YYYY>/<file>` (אם קיים עם אותו תוכן, ממשיכים).
3. מאמתים קריאה, קוראים שוב את המקור (אם השתנה מאז ההעתקה: תוצאה `changed`, לא מוחקים), ואז `removeEntry` מ־`versions/`. `NotFoundError` = מישהו אחר כבר העביר, מתעלמים.
4. שחזור: הפעולה ההפוכה. אם הסטטוס היה מחזיר את הגירסה מיד לארכיון, נדרש סטטוס חדש.

## 10. הרשאות (נבנה; SPEC §5.2א, docs/PERMISSIONS_DESIGN.md)
כל הפריטים כאן אלמנטים עם `rev`/`history` (§2) ונשמרים באלגוריתם §7. **מערכת** = מה שנקרא עד כה "מוצר"; המזהים (`prd_`, `productId`) נשארים.

**אכיפה בשמירה:** `requiredObjects(dirtyPaths, freshDoc)` (`js/model/permissionsRequired.js`) ממפה נתיבי `dirty` לאובייקטי קטלוג (`meta.*` ← `version.meta.edit`; `item:<id>.value*` ← `version.fill`; `meta.status` ← `version.status.set` / `version.release` (+ `version.gate.override`); `stage:*`/`item:*.def` ← `version.structure.edit`; כללים ← `version.rules.edit`; `screen:*` וכתובת `embed` ← `version.screens.edit`; `member:*`/`membership:*`/`request:*` ← `members.manage`; `positionRole:*`, `enforcement`, `roles` ← `permissions.manage`). `js/model/authorize.js` מזריק מאשר ל־storage; `storage.save`/`merge` מחזירים סטטוס `forbidden` כשחסר אובייקט. נתיבים חדשים ב־`paths.js`: `member:`, `membership:`, `positionRole:`, `request:`, `enforcement` (סקלרי), ורשימת `positions`.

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
  },
  "requests": {
    "req_x1y2z3w4": { "rev": 1, "by": {}, "at": "", "history": [],
      "userId": "usr_k2m9x1a0", "scopeType": "version", "scopeId": "ver_ab12cd34", "productId": "prd_a1b2c3d4", "file": "<versionFile>.json", "message": "", "status": "pending" }
  }
}
```
- `enforcement`: `off` (ברירת מחדל, הכלי פועל כמו היום) או `on`. סקלרי, last-writer-wins.
- `roles`: רשימת רולים, כל אחד עם `objects` (מזהים מהקטלוג שבקוד, SPEC §5.2א). הסרה = `hidden: true`; מחיקה חסומה כשבשימוש (תפקיד ממופה, משתמש עם רול ישיר). אובייקט שנעלם מהקטלוג נשמר ולא נבדק; אובייקט חדש לא ניתן לאף רול עד שמנהל מסמן.
- `positionRoles`: אלמנט לכל תפקיד (המפתח הוא מזהה התפקיד), עם `roleIds`.
- `memberships`: חברות במערכת, מפתח `<productId>:<userId>`, אלמנט לכל חברות (הוספות מקבילות לא מתנגשות). הסרה = `hidden: true`. נתיב `dirty`: `membership:<key>`.
- `requests`: בקשות הצטרפות (`scopeType`: `product` או `version`; `status`: `pending`, `approved`, `rejected`). מזהה `req_` + 8 תווי base36.
- **מחזיק פעיל של `permissions.manage`:** משתמש `active` שאחד מרולי תפקידיו או `directRoles` שלו מכיל אותו. אי אפשר להפעיל `enforcement` בלעדיו, ואי אפשר להסיר אותו מהאחרון.
- **אתחול ומנהל ראשון:** אין "הגדרות התקנה". הטאב "הרשאות" גלוי כל עוד `permissions.json` חסר; "אתחול" יוצר אותו עם ה־seed (`role_admin`: הכול; `role_lead`: כל `version.*` ו־`template.*` ו־`members.manage`; `role_contributor`: `version.fill` ו־`template.view`; `role_viewer`: `template.view`; הקטלוג 17 אובייקטים) ומעביר את settings ו־users ל־v2. המאתחל מעניק לעצמו `role_admin` (כש־`enforcement` כבוי הכול מותר) ואז מפעיל `enforcement`.
- **בקשות:** שדה הטקסט הוא `message`; לבקשה גם `productId` ו־`file` (לפתיחה ולהיקף).

### 10.2 שינויים בקבצים קיימים
- **`settings.json`:** המפתח `roles` מקבל את השם `positions` (מזהים ללא שינוי). הקוד קורא את שני השמות ורושם את החדש. `schemaVersion` עולה ל־2, כך שלקוח ישן פותח את הקובץ לקריאה בלבד ולא דורס אותו (SPEC §7). ב־v2 נשמרת מראה קפואה של `roles` הישן. `status` חסר = `active`; `status` לא מוכר = `pending` (נכשל סגור). הסכמה לפי קובץ (settings ו־users ב־2, השאר ב־1); `storage.migrate` הוא קריאה-כתיבה של קובץ שלם, לשימוש "אתחול" בלבד.
- **`users.json`:** המפתח `roles` של המשתמש הופך ל־`positions` (אותה קריאה כפולה, `schemaVersion` 2), ונוספים:
  - `directRoles`: רולים ישירים אופציונליים (חריגה).
  - `status`: `pending` (נרשם בעצמו, ממתין; התפקידים שביקש ב־`requestedPositions`), `provisioned` (הוקם מראש על ידי `permissions.manage`, עוד לא נתבע) או `active`. משתמש שאינו `active` לא מקבל אובייקטים. נתבע בהזנת ת"ז תואמת, ואז `active` והמכשיר נקשר.
- **קובץ גירסה:** מפה חדשה ברמה העליונה `members`, מפתח `usr_xxxxxxxx`, אלמנט לכל חבר (`rev`, `by`, `at`, `history`, `hidden`, `via`: `creator` / `field` / `manual` / `approved`; `releaseManager` הוא ערך ישן שנקרא בלבד). נתיב `dirty`: `member:<usrId>`. הוספה = אלמנט חדש (`rev: 1`), ולכן הוספות מקבילות לא מתנגשות. החברות נודדת עם הגירסה לארכיון ובחזרה. בגירסה קיימת בלי `members` נוצרת המפה בהוספה הראשונה. בתבנית אין `members`. **אין ירושת חברות מהמערכת** (בוטלה 2026-12-02): `memberships` של מערכת נשארות כנתונים ואינן מקנות דבר.
- **תבניות:** כולן גלובליות; ב־v2 נושאות רשימות אחריות לפי תפקיד (§11).

## 11. הרשאות בתוך גירסה, שכבה ב (נבנה 2026-12-02; SPEC §5.2ב, docs/VERSION_ACCESS_DESIGN.md)
כל הפריטים אלמנטים עם `rev`/`history` (§2).

- **רשימות אחריות, אלמנטים נפרדים (לא בתוך `def`):**
  - `stage:<id>.access` = `{ "responsible": [Entry] }`
  - `item:<id>.access` = `{ "responsible": [Entry], "approvers"?: [Entry], "restrict"?: { "responsible"?: [positionId], "approvers"?: [positionId] } }`
  - `Entry` = `{ "kind": "user" | "position", "id", "suggested"?: true }`. `suggested` רק בשורות `responsible` של שדה (ההצעה היחידה, SPEC §5.2ב). `approvers` רק בשדות approval/gonogo. שדות תצוגה בלבד (heading/info/embed) ללא `access`. בתבנית: שורות תפקיד בלבד, בלי `suggested` ובלי `restrict`.
  - `restrict` נקבע ביצירת הגירסה (תפקידי התבנית לכל רשימה) ואינו ניתן לשינוי; רק `restrict` פגום (צורה שגויה) מותר למנהל להסיר.
  - חסר `access` = רשימות ריקות. אלמנט שאינו תקין (null, צורה שגויה) = "פגום": מילוי, אישור והצבעה נדחים לכולם כולל `scope.all`, ומנהל מתקן ב"איפוס הרשימה".
- **`managers`** (גירסה): `{ "<usrId>": element{hidden} }`, נתיב `manager:<usrId>`. ברירת מחדל בפתיחה: היוצר בלבד. אחראי המערכת הוא מנהל מכוח `settings.owners` (לא נכתב בקובץ הגירסה).
- **`members`**: `via` = `creator` | `field` | `manual` | `approved` (+ `releaseManager` ישן, קריאה בלבד). `via: field` תקף רק כשאותה שמירה מוסיפה את המשתמש לרשימה של שדה.
- **`settings.owners`**: `{ "<prd>:<usr>": element{hidden} }`, נתיב `owner:<prd>:<usr>`, בניהול `products.manage`. הקובץ נשאר `schemaVersion` 2, ו־`owners` אופציונלי.
- **מפתחות הצבעה ב־gonogo** (`value.entries.<key>`): שורת תפקיד ב־`approvers` ← מפתח = מזהה התפקיד; שורת משתמש ← `u-<userId>`. רשימה ריקה = אין מפתחות, והשדה לא הושלם ("לא הוגדרו מאשרים").
- **שדרוג v1 ← v2 (`schema.upgradeStructure`, בזיכרון בקריאה, דטרמיניסטי; נכתב רק בשמירה של משתמש):** `schemaVersion: 2` ואלמנטי `access` חדשים (`rev: 1`, `by` ריק, `at` מ־`def.at`). **גירסה:** `ownerRole` של שלב ← `responsible` של השלב; `config.role` (approval) ו־`config.roles` (gonogo) ← `approvers` (שורות תפקיד); `ownerRole` של שדה ← `responsible` ריק (מילוי נשאר פתוח). **תבנית:** גם `ownerRole` של שדה ← `responsible [תפקיד]`. `def` לא נוגעים, והשדות הישנים נשארים בקובץ אך אינם נקראים; הכנסה או שינוי שלהם ב־approval/gonogo בקובץ v2 נדחים.
- **גירסה בלי `managers`:** הרשימה ריקה (אין מנהל) עד שאחראי מערכת או `scope.all` מוסיפים.
- **יצירת גירסה (אכיפה בשמירה):** `schemaVersion: 2`; `origin.createdBy` = המבצע; `managers` בדיוק היוצר; `members` היוצר (`creator`) ואלה שנבחרו (`field`, מחזיקי התפקיד המגביל); הרשימות והמבנה תואמים לתבנית (`restrict`, שורות תפקיד, שלבים ושדות); ערכים ריקים; סטטוס `planning`; התבנית קיימת וגלויה.
- **הוסרו:** `meta.releaseManager` (לא נכתב; ערכים קיימים לא נקראים), האובייקטים `version.view` / `version.export` / `version.create`.
