# תוכנית: שלב 4ב של שרת ה־MCP (עריכת מבנה של גירסה)

סטטוס: **נבנה 2026-12-20. בעל המוצר ויתר על שלב אישור התוכנית ("אין צורך בתוכנית מפורטת מראש, לפי שיקול דעת ברמת ייצור גבוהה"). כל ההחלטות כאן הן "בחירת הבונה" ומסומנות כך. מה שנבנה בפועל ומה שונה: `docs/MCP_PLAN.md` §20.** ההמשך של `docs/MCP_STAGE4_PLAN.md` (החלטה 14). כל כללי MCP_PLAN חלים: הסוכן פועל בשם המשתמש ולעולם לא מעליו, המאשר הוא נקודת האכיפה היחידה (`version.structure.edit`, ‏`performers`), אין `resolutions`, ‏`dry_run` דרך `checkSave`, ניהול הרשאות לא נחשף.

## 1. מה המסך עושה (המקור)

לשונית "מבנה" של דף הגירסה היא אותו `StructureEditor` של בונה התבניות (`kind: 'version'`), מעל אותן פעולות מודל ב־`js/model/structure.js`, ובלי שלוש יכולות של התבנית: מחיקה (`DELETE_VERSION_FORBIDDEN`: רק הסתרה), כרטיס סיכון, כרטיס רכיבים. מה שנוסף לגירסה:

| הבדל מהתבנית | המקור ב־JS | משמעות לכלים |
|---|---|---|
| שדה חדש (ושכפול שלו) מקבל גם אלמנט `value` ריק | `templates.newItem(..., {withValue})` | כבר ב־C# (`TemplateFactory.NewItem(..., withValue)`, `StructureOps.IsVersion`) |
| שדות ושלבים של גירסה נושאים `origin`, ערכים ותאריך יעד | `versions.itemFromTemplate` | שכפול לא מעתיק `origin` ולא ערכים; `targetDate` של שלב לא מועתק בשכפול (`newStage` במסך בונה את ההגדרה ממאפיינים בשם; נבדק בזהות מול ה־JS); תאריך יעד נקבע ב־`set_stage_target_date` |
| אפשרות, פריט צ'קליסט ועמודת טבלה שנשמרו אינם נמחקים: הסרה = `hidden: true`, וסוג של עמודה שנשמרה נעול | `configEditors.js` (`isSaved`) | חוק חדש בצד ה־C# (`ConfigKeep`), כי בגירסה כבר יש ערכים שמצביעים עליהם |
| ההרשאה: `version.structure.edit` לשלב ושדה, והמבצעים (`access`) באותה הרשאה | `permissionsRequired.js` | המאשר; הכלי לא בודק |
| ערכים שנכתבו בידי אחר: דריסה דורשת הערה כש־`requireNoteOnOverride` | `rules` של הגירסה | `needs-note` מ־`VersionWriter` |

מה שהתבנית עושה והגירסה לא: מחיקה, `riskRule`, `components` (רשימת רכיבי הגירסה היא שלב 6).

## 2. הכלים (11, בסך הכול 70)

כל כלי כתיבה מקבל `dry_run?` ו־`note?`; התוצאה כמו בשלבים הקודמים (`saved`, `dry-run`, `unchanged`, `conflict`, `needs-note`, `forbidden`, `invalid`, `not-found`). אין `destructiveHint` ואין `confirm`: שום דבר לא נמחק.

| כלי | קלט עיקרי | כותב |
|---|---|---|
| `get_version_structure` (קריאה) | `file`, ‏`candidatesFor?` | כמו הלשונית עם "הצג מוסתרים": שלבים ושדות בסדר, מוסתרים כלולים ומסומנים, ‏`rev` לכל אלמנט (`rev`, ‏`defRev`, ‏`accessRev`), מבצעים ותפקידים לא משובצים, תאריך יעד, שדות ללא מבצעים; ‏`candidatesFor` = מועמדי תלות לשלב או שדה |
| `add_version_stage` | `file`, ‏`title`, ‏`description?`, ‏`dependsOn?` | שלב חדש בסוף |
| `update_version_stage` | `file`, ‏`stageId`, ‏`rev`, ‏`title?`, ‏`description?`, ‏`dependsOn?` | `stage:<id>.def` |
| `set_version_stage_hidden` | `file`, ‏`stageId`, ‏`rev`, ‏`hidden` | הסתרה או שחזור |
| `move_version_stage` | `file`, ‏`stageId`, ‏`rev`, ‏`toIndex` | `order` של השלבים שזזו |
| `duplicate_version_stage` | `file`, ‏`stageId` | עותק אחרי המקור, עם שדותיו הגלויים |
| `add_version_field` | `file`, ‏`stageId`, ‏`type`, ‏`label`, ‏`performers` (חובה, פרט לכותרת והנחיה), ‏`requirement?`, ‏`allowNA?`, ‏`config?`, ‏`dependsOn?`, ‏`approvalMode?`, ‏`help?` | שדה חדש בסוף השלב, עם ערך ריק |
| `update_version_field` | `file`, ‏`fieldId`, ‏`defRev`, ‏`accessRev?` ובנוסף כל אחד מהשדות לעדכון | `item:<id>.def` ו־`.access` |
| `set_version_field_hidden` | `file`, ‏`fieldId`, ‏`rev`, ‏`hidden` | הסתרה או שחזור |
| `move_version_field` | `file`, ‏`fieldId`, ‏`rev`, ‏`toStageId?`, ‏`toIndex` | מיקום באותו שלב או בשלב אחר |
| `duplicate_version_field` | `file`, ‏`fieldId` | עותק אחרי המקור |

## 3. החלטות (כולן בחירת הבונה)

| # | החלטה | סיבה |
|---|---|---|
| 1 | כלים נפרדים לגירסה (`*_version_*`) ולא הרחבה של כלי התבניות | הנושא (`file` מול `templateId`), ה־`rev` וההרשאה שונים; הסוכן לא יתבלבל בין תבנית לגירסה חיה |
| 2 | פעולות המודל הן אלה של התבניות (`StructureOps` מעל `EditSession`), בלי העתק שני | הקוד כבר מכיר גירסה (`IsVersion`); בדיקות הזהות מורחבות לגירסה עשירה (`origin`, ערכים, תאריך יעד, מוסתרים) |
| 3 | אין כלי מחיקה ואין `confirm` | המסך אוסר מחיקה בגירסה; הסתרה היא הפיכה |
| 4 | אימות: אותם כללי שלב ושדה כמו התבנית (חולצו לפונקציות משותפות). חוסמות רק בעיות באלמנטים שהשינוי נגע בהם; בעיה חדשה באלמנט אחר (למשל תלות בשדה שהוסתר) חוזרת כאזהרה. בעיה שהייתה בקובץ לפני השינוי לא מוחזרת | גירסה חיה יכולה להכיל פגמים ישנים; הכלי לא חוסם עריכה לא קשורה ולא מציף |
| 5 | תפקיד חדש ב־`performers` חייב להיות קיים ולא מוסתר; תפקיד שכבר על השדה פטור | המסך מציע תפקידים לא מוסתרים ואת אלה שכבר נבחרו (`positionChecks`) |
| 6 | הסרת אפשרות, פריט צ'קליסט או עמודה ששמורים בקובץ מחזירה אותם `hidden: true` (בדיוק כמו `configEditors`), והסוג של עמודה ששמורה נעול (`invalid`). התוצאה מציינת מה הוחזר | ערכים בגירסה מצביעים על המזהים; בתבנית אין ערכים ולכן שם מותר למחוק |
| 7 | `allowNA` נכתב `false` בשדה שנספר לפי תפקיד (go/no-go, אישור של כולם), עם אזהרה | `toProps` במסך כותב `allowNA && !slotted` |
| 8 | הזזה לפי `rev` של האלמנט שמוזז ולא לפי `rev` של הקובץ (אין `stale`), והתוצאה מחזירה את הסדר שהתקבל | קובץ גירסה משתנה בכל מילוי; הזזה היא פעולת הגדרה ולא תלויה בערכים |
| 9 | ביצועים לא מועתקים משדה קודם (QA 42 במסך): `performers` חובה בכל הוספה | נוחות של טופס; הסוכן אומר במפורש מה הוא רוצה |
| 10 | אזהרות: תפקיד חדש שאין בו איש בצוות (השדה ננעל עד שיבוץ), תפקיד שיצא מכל השדות ועדיין יש בו חברי צוות, הסתרת שדה שיש בו ערך (נשמר ולא נספר) | המסך מראה את אלה בלשונית "צוות" וב"ללא מבצעים"; הסוכן צריך לדעת מיד |
| 11 | בלי נעילה לפי מחזור חיים: מבנה אפשר לערוך גם בגירסה ששוחררה | כמו המסך (MCP_PLAN §18) |
| 12 | תאריך יעד, כללי הגירסה ורשימת הרכיבים לא בכלים האלה | כבר בשלב 4 (`set_stage_target_date`, ‏`set_version_rules`) או בשלב 6 |
| 13 | `pull_from_template` נשאר של שלב 2 ולא מוכפל | הנחיית המשימה |

## 4. בדיקות

- **זהות JS ↔ C#:** ‏`tools/parity/templateCases.js` מורחב: גירסה עשירה שנוצרה ב־`createVersionFromTemplate` (שלבים ושדות עם `origin`, ערכים, תאריך יעד, מוסתרים, תלויות) ופעולות המבנה עליה (הוספה, עריכה, הסתרה, הזזה בין שלבים, שכפול, מועמדי תלות, ומחיקה שנדחית). ‏`server/tests/parity/templates.json` נוצר מחדש.
- **Domain.Tests:** ‏`ConfigKeep` (כל סוגי הרשימות, עמודת בחירה עם אפשרויות, סוג נעול) ו־`VersionStructureValidator` (מבצעים, תפקידים פטורים, תלויות, הפרש בעיות).
- **MCP מול API אמיתי** (`VersionStructureTests`): כל כלי, ‏`dry_run` שלא משנה בית, ‏`rev` ישן = `conflict`, אכיפה דולקת (מי שאין לו `version.structure.edit`: `forbidden`; הרשאה בלי הצוות), ‏`needs-note` בעריכת אלמנט של אחר, כתיבה מתחרה, החזרת אפשרות מוסתרת, שדה שנספר לפי תפקיד, אזהרות, ושהדף קורא את מה שנכתב.
- **הכיוון ההפוך:** ‏golden `sample-structure-version.json` ← `tests/mcpStructure.test.js` (הדף קורא את הקובץ, ‏`itemsWithoutPerformers` ריק, כל שדה חדש עם ערך, המבנה לפי הסדר).
- **עשן:** ‏`mcpSmoke.js` מוסיף הוספת שלב ושדה, עדכון, הסתרה והזזה דרך הכלים.

## 5. תוצאות (2026-12-20)

`dotnet test server/VersionTracker.sln -c Release` (TZ=Asia/Jerusalem): 7840 עוברות על runtime 6 ועל runtime 8 (Domain 7470, ‏Mcp 103, ‏Web 97, ‏Application 79, ‏Infrastructure 72, ‏Api 19). ‏`node tests/run.js`: 1877 עוברות. ‏`node tests/smoke/mcpSmoke.js`: 14 בדיקות עוברות. ל־`ConfigKeep` אין בדיקת זהות מול JS (הכלל חי בתוך `configEditors.js` של הממשק): נבדק ביחידות בלבד. לא נבדק: לקוח MCP אמיתי, פתיחת התוצאה בדפדפן, שני סוכנים אמיתיים במקביל (המרוץ הוזרק).
