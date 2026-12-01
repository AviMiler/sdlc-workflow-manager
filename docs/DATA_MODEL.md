# מודל נתונים

## 1. מבנה התיקייה (על M:)
```
VersionTracker/
  tracker.html, js/…, css/…      ← הקוד (סקריפטים קלאסיים, בלי ES modules, כי הכלי נפתח מ־file://)
  config/settings.json           ← מוצרים, תפקידים, סטטוסים, פרמטרים
  config/users.json              ← משתמשים רשומים
  templates/<templateId>.json    ← תבנית לכל קובץ
  versions/<versionFile>.json    ← גירסה פעילה לכל קובץ
  archive/<YYYY>/<versionFile>.json
```
- שם קובץ גירסה: `<productId>__<versionNumber>__<rand4>.json` (תווים לא חוקיים מוחלפים ב־`_`).
  לפני יצירה בודקים שאין גירסה עם אותו מוצר ומספר, ואם יש מציגים אזהרה.
- מזהים: `prefix_` + 8 תווי base36 אקראיים (`stg_`, `itm_`, `tpl_`, `ver_`, `usr_`, `prd_`, `opt_`, `ent_` לפריטי צ'קליסט, `row_` לשורות בשדות רשימה, `col_` לעמודות בטבלה). לא משתנים ולא ממוחזרים אף פעם.
- כל קובץ מתחיל ב־`"schemaVersion": 1`.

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
  - `item.def`: הגדרת שדה (סוג, תווית, דרישה, config, hidden...).
  - `item.value`: ערך השדה.
  - `item.value.entries.<key>`: תת־ערכים שנערכים בנפרד (פריטי צ'קליסט, הצבעות Go/No-Go, ושורות בשדות רשימה דינמית `list_*`), כדי ששני אנשים לא יתנגשו בשדה אחד.

## 3. `config/settings.json`
```json
{
  "schemaVersion": 1,
  "products": { "rev": 1, "by": {}, "at": "", "history": [], "list": [
    { "id": "prd_a1b2c3d4", "name": "מערכת גבייה", "hidden": false }
  ]},
  "roles": { "rev": 1, "by": {}, "at": "", "history": [], "list": [
    { "id": "release_manager", "name": "מנהל שחרור" },
    { "id": "dev", "name": "פיתוח" },
    { "id": "qa", "name": "QA" },
    { "id": "dba", "name": "DBA" },
    { "id": "noc", "name": "NOC" },
    { "id": "security", "name": "אבטחת מידע" },
    { "id": "cab", "name": "CAB" },
    { "id": "docs", "name": "תיעוד" },
    { "id": "support", "name": "תמיכה" }
  ]},
  "archiveAfterDays": 30,
  "refreshSeconds": 30
}
```
- תפקיד יכול להיות `hidden: true`, וגם ניתן למחיקה (`deleteRole`). רשימת התפקידים הפעילים (`activeRoles`) לא כוללת מוסתרים; תפקיד מוסתר שכבר משויך נשמר.
- **מחיקת תפקיד** נחסמת כשהתפקיד בשימוש (`roleUsage`): משתמשים לא מוסתרים (`users.json`), ותבניות וגירסאות פעילות שבשלבים ושדות גלויים משתמשים בו (`ownerRole`, `config.role`, `config.roles`). **לא נסרקים:** גירסאות בארכיון, שלבים ושדות מוסתרים, משתמשים מוסתרים וקבצים לא קריאים. דיאלוג האישור מציין זאת ומציע הסתרה כחלופה בטוחה. מזהה שנמחק אינו נוצר מחדש. מוצרים: הסתרה בלבד.
- `archiveAfterDays` ו־`refreshSeconds` הם ערכים סקלריים בקובץ, ללא `rev`: האחרון שכותב גובר (last-writer-wins).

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

## 5. `templates/<templateId>.json`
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
- **שדות רשימה דינמית (`list_*`, FIELD_TYPES "רשימות דינמיות"):** כל שורה היא ערך ב־`value.entries`, עם מפתח `row_xxxxxxxx` ושדות נוספים על המטא־דאטה הרגילה: `hidden` (הסרה = `true`, ניתן לשחזור) ו־`order`. `value.noContent` (`null` או `{ "reason": "..." }`) הוא חלק מאלמנט `item.value`, לצד `value.na`.
  - **הוספת שורה** = הוספת אלמנט חדש `item:<id>.value.entries.<rowId>` (`rev: 1`). היא לא נוגעת ב־`rev` של `item.value`, ולכן שתי הוספות מקבילות לאותו שדה לא מתנגשות. עריכה או הסרה של שורה קיימת נבדקות מול ה־`rev` של אותה שורה בלבד (נתיב `dirty` זהה לנתיב הקיים של תת־ערך).
  - אם `item.value` חסר ב־`fresh` בעת הוספת שורה, יוצרים אותו ריק (`rev: 1`, `data: null`) יחד עם השורה.
  - `history` של שורה: 10 אחרונים, כמו כל אלמנט. שורות מוסתרות נשארות בקובץ ובהיסטוריה.
  - אין שינוי ב־`schemaVersion`: התוספת חיבורית (סוגי שדה ושדות חדשים בלבד).
- **העברת שדה בין שלבים:** `item.def.stageId` הוא השלב האב הקובע של השדה, והוא חלק מאלמנט `item:<id>.def` (עריכה רגילה: `rev`, `history`, התנגשות). בעת מיזוג, אם `def.stageId` שונה מהשלב שמכיל את השדה ב־`fresh`, השדה (כולל `value`) מועבר פיזית לשלב היעד. `paths.setAt` לנתיב `itemDef` מבצע זאת. שדות קיימים בלי `stageId` נחשבים שייכים לשלב שמכיל אותם. העברה לא משפיעה על `origin` או על `dependsOn`.
- **שכפול:** שדה/שלב משוכפל הוא אלמנט חדש (`rev: 1`, מזהים חדשים, בלי `origin`); `value` לא מועתק.
- שדה או שלב שנוספו בגירסה בלבד הם בלי `origin`.
- **משיכה מהתבנית:** מציגים שלבים ושדות בתבנית שה־id שלהם לא מופיע ב־`origin` של אף שלב או שדה בגירסה.

## 7. אלגוריתם שמירה
**מצב בזיכרון:** `base`, התוכן כפי שנטען; `dirty`, מפה של `path → { baseRev, newContent }`.
נתיבי `dirty`: `meta.<field>`, `rules`, `stage:<id>.def`, `item:<id>.def`, `item:<id>.value`, `item:<id>.value.entries.<key>`; הוספה של שלב/שדה/משתמש שלמים: `stage:<id>`, `item:<id>`, `user:<id>`. בהגדרות, `archiveAfterDays` ו־`refreshSeconds` נכתבים כ־last-writer-wins.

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

אותו אלגוריתם משמש לתבניות, ל־settings ול־users.

## 8. קריאה ורענון
- הדשבורד קורא את כל `versions/*.json`. ברענון בודק `lastModified` וקורא רק קבצים שהשתנו.
- `JSON.parse` שנכשל: מסמנים את הקובץ כפגום בדשבורד, לא נוגעים בו.

## 9. ארכיון
1. מזהים גירסה ש־`meta.status` שלה `released` או `cancelled`, ו־`meta.status.at` ישן מ־`archiveAfterDays`.
2. כותבים עותק ל־`archive/<YYYY>/<file>` (אם קיים עם אותו תוכן, ממשיכים).
3. מאמתים קריאה, קוראים שוב את המקור (אם השתנה מאז ההעתקה: תוצאה `changed`, לא מוחקים), ואז `removeEntry` מ־`versions/`. `NotFoundError` = מישהו אחר כבר העביר, מתעלמים.
4. שחזור: הפעולה ההפוכה. אם הסטטוס היה מחזיר את הגירסה מיד לארכיון, נדרש סטטוס חדש.
