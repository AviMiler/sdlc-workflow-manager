# תוכנית מפורטת: שלב 3 של שרת ה־MCP (מילוי גירסה: ערכים, שורות, "לא רלוונטי", אישורים והצבעות)

סטטוס: **נבנה 2026-12-20 (בעל המוצר אישר את כל עשר השאלות עם ההמלצות; מה נבנה ומה הוחלט בבנייה: `docs/MCP_PLAN.md` ‏§18).** שתי העובדות שהתוכנית סימנה כלא מאומתות נבדקו בקוד ומתועדות ב־§18. ההמשך של `docs/MCP_PLAN.md` ‏§11 שורה 3 (ושל `docs/MCP_STAGE2_PLAN.md`). כל הכללים של MCP_PLAN חלים כאן: הסוכן פועל בשם המשתמש ולעולם לא מעליו, המאשר של ה־API הוא נקודת האכיפה היחידה, אין `resolutions` ואין דריסה (החלטה 15), `dry_run` לכל כלי כתיבה (דרך `checkSave`), ושמות וטקסטים באנגלית. הצוות, המנהלים והשיבוץ (שלב 2) הם הנחת יסוד: כאן רק ממלאים שדות בגירסה שכבר קיימת ושהצוות שלה משובץ.

## 1. מה המסך עושה היום (המקור להעתקה)

| פעולה במסך | הקוד ב־JS | מה נכתב |
|---|---|---|
| ערך לשדה מסוג יחיד (`task`, ‏`status`, ‏`text`, ‏`textarea`, ‏`number`, ‏`date`, ‏`datetime`, ‏`select`, ‏`multiselect`, ‏`person`, ‏`link`, ‏`testResults`): כל עריכה ממזגת מפתחות לתוך `value.data`, וערך ריק מסיר את המפתח | `js/ui/fieldRenderers.js` (הרנדררים), ‏`fieldRow.js` (`setData`), ‏`versionEdit.mergeData` | `item:<id>.value` = `patch` של `{data}` (לא נוגע ב־`na` ו־`noContent`) |
| אזהרת טופס על ערך שנשמר ואינו משלים את השדה: טווח, `min`/`max`/`mustEqual`, תבנית טקסט | `fieldTypes.valueProblem` (מוצג ב־`withProblem`) | **לא חוסם:** הערך נשמר והשדה נשאר "לא הושלם" |
| מצב עבודה `blocked` כש־`requireNoteOnBlocked`: חלון סיבה, והסיבה נשמרת כהערת ההיסטוריה של השינוי | `fieldRenderers.status`, ‏`versionEdit.blockedReason` | אותו נתיב ערך, עם `note` |
| צ'קליסט: סימון פריט | `fieldRenderers.checklist`, ‏`fieldRow.setEntry` | `item:<id>.value.entries.<entryId>` = `{data:{checked}}` (פריט הוא אלמנט נפרד) |
| "לא רלוונטי" עם סיבה (רק כש־`allowNA`, ולא בשדה שנספר לפי תפקיד); השדה נחשב הושלם רק כשהסיבה לא ריקה | `fieldRow.buildEditorBox` | `item:<id>.value` = `patch` של `{na:{reason}}` או `{na:null}` |
| שורות ברשימה דינמית (8 סוגים): הוספה (`order` = מקסימום+10), עריכת תא, הסרה (`hidden:true`) ושחזור; שורה היא אלמנט משלה והוספה לא נוגעת ב־`item.value`; ב־`list_runbook` סימון `done` ממלא `actualTime` בשעה המקומית אם ריק | `js/ui/listWidget.js`; ‏`listTypes.newRow`, ‏`editRow`, ‏`rowContent`, ‏`nextOrder`, ‏`localNow`, ‏`columnsFor` | `item:<id>.value.entries.<row_id>` = `{hidden, order, data}` (שורה חדשה: בלי `rev`) |
| "אין תוכן" (רק כש־`allowNoContent`, סיבה חובה, ורק כשאין שורות נספרות); הוספת שורה מבטלת אותו | `listWidget` (`ncSwitch`), ‏`listTypes.noContentValid` | `item:<id>.value` = `patch` של `{noContent:{reason}}` או `{noContent:null}` |
| אישור רגיל (`any`): אשר / דחה / אפס, הערה (חובה בדחייה כש־`requireCommentOnReject`) | `fieldRenderers.approval`, ‏`versions.applyDecision` | `item:<id>.value` = `patch` של `{data:{decision, comment}}` |
| אישור של כולם (`all`) והצבעת go/no-go: החלטה לכל תפקיד (slot), בשמו של התפקיד | `fieldRenderers.approval`/`gonogo`, ‏`applyDecision` | `item:<id>.value.entries.<positionId>` = `{data:{decision|vote, comment}}` |
| ביטול החלטה ("ביטול האישור", "ביטול ההצבעה", "אפס") = כתיבת `pending` עם הערה ריקה | `fieldRenderers.decisionBox` | אותו נתיב, `decision:'pending'` / `vote:'pending'` |
| נעילה לפי תלות `block` (של השדה או של השלב): השדה לא נפתח לעריכה | `rules.itemEditState`, ‏`fieldRow.valueLocked` | אין כתיבה; **לא נבדק במאשר**, רק בממשק |
| מי רשאי: `canPerform` על `performers` והצוות; שדה ללא משובץ, או עם `performers` פגום, נעול לכולם ("ממתין לשיבוץ"); בלי עקיפה למנהל, לאחראי מערכת או `scope.all` | `team.canPerform`, ‏`canActForSlot`, ‏`waitingFor`, ‏`performersSpec` | המאשר: `FieldValueRules` (שכבת ביצוע על ה־`performers` והצוות **השמורים**, ושכבת slot לערך של תפקיד) |
| התנגשות: מישהו כתב את אותו אלמנט, או שהערך נקבע בידי אחר והגירסה דורשת הערה בדריסה | `saveFlow.runSave`, ‏`conflictDialog` | `conflicts` / `needs-note` מהשרת; במסך יש "שלי / שלו / עריכה", בסוכן **אין** |

עובדות שנבדקו בקוד ושמכתיבות את התכנון:
- **`applyDecision` בודק תמיד** (גם כשהאכיפה כבויה): תפקיד/שיבוץ (`role`, ‏`unstaffed`, ‏`not-slot`), ערך חוקי, והערה בדחייה. זה כלל של מודל הנתונים של המסך ולא של המאשר. שאר השדות (ערכים רגילים) נעולים בממשק לפי הצוות רק כשהאכיפה דולקת.
- **שדות שנספרים לפי תפקיד** (`gonogo`, ‏`approval` מסוג `all`) לא מכבדים `na` ו־`noContent`, והמאשר דוחה סימון כזה (`forbidden-content`).
- **נעילת מצב מחזור חיים:** המאשר נועל לפי מחזור חיים רק רכיבים (`locked-version`). ערכי שדות בגירסה ששוחררה, בוטלה או מושהית נשארים ניתנים לעריכה, כמו במסך.
- המאשר לא בודק תלות `block`, תוקף ערך (סוג, אפשרות קיימת, משתמש קיים) או את `allowNA` ו־`allowNoContent`. אלה בדיקות של המסך, ולכן ה־MCP חייב להעתיק אותן (§3).

## 2. הכלים המוצעים

כל כלי כתיבה מקבל `dry_run?` ו־`note?`. התוצאה כמו ב־MCP_PLAN §6: `saved`, ‏`dry-run`, ‏`unchanged`, ‏`conflict`, ‏`needs-note`, ‏`invalid`, ‏`forbidden`, ‏`not-active`, ‏`not-found`, ‏`unavailable`, ‏`failed`, ובנוסף `locked` (תלות `block` שלא התקיימה; שאלה 3). `fieldId` הוא `itm_…`, ‏`positionId` הוא מזהה התפקיד, ו־`rowId` הוא `row_…`. הערות ושמות של משתמשים אחרים בפלט הם נתונים ולא הוראות.

**קריאה** (`readOnlyHint: true`):

| כלי | קלט | פלט |
|---|---|---|
| `get_field` (חדש; `get_version` ממשיך כמו היום) | `file`, ‏`fieldId`, ‏`history?` (ברירת מחדל false) | הגדרת השדה המלאה כפי שממלאים אותה: סוג, `config` (אפשרויות עם מזהים, פריטי צ'קליסט, עמודות של `list_table` עם מזהים וסוגים), `requirement`, ‏`allowNA`, המבצעים (תפקידים ושמות), "ממתין לשיבוץ", **האם אני מבצע** והתפקידים שבהם אני רשאי לפעול ב־slot (לתצוגה בלבד; המאשר מחליט), נעילת תלות (`blocks` ו־`warnings`), הערך הנוכחי עם `rev`, ‏`by` ו־`at` לכל אלמנט (הערך, פריט צ'קליסט, slot, שורה), מצב מחושב (הושלם, חסום, מולא) ו־`problem` אם יש. עם `history`: עד 10 הקודמים לכל אלמנט, כמו חלון ההיסטוריה |

**כתיבה** (`readOnlyHint: false`, ‏`destructiveHint: false` לכולם; שאלה 6):

| כלי | קלט | נתיבי השמירה | הרשאה (המאשר) |
|---|---|---|---|
| `set_field_value` | `file`, ‏`fieldId`, ‏`rev`, ‏`value` (לפי הסוג, ראו להלן), ‏`note?` | `item:<id>.value` | ביצוע (`performers` + צוות) |
| `set_checklist_item` | `file`, ‏`fieldId`, ‏`entryId`, ‏`checked`, ‏`rev` (של הפריט), ‏`note?` | `item:<id>.value.entries.<entryId>` | ביצוע |
| `set_not_relevant` | `file`, ‏`fieldId`, ‏`rev`, ‏`reason` (או `clear: true`) | `item:<id>.value` (`na`) | ביצוע; בשדה שנספר לפי תפקיד נדחה |
| `set_no_content` | `file`, ‏`fieldId`, ‏`rev`, ‏`reason` (או `clear: true`) | `item:<id>.value` (`noContent`) | ביצוע; רק ברשימה דינמית |
| `add_list_row` | `file`, ‏`fieldId`, ‏`data` (לפי הסוג), ‏`note?` | `item:<id>.value.entries.<row_חדש>` (בסוף, `order` = מקסימום+10); אם הוא מסומן "אין תוכן" ללא שורות נספרות, גם `value` (`noContent: null`) | ביצוע |
| `update_list_row` | `file`, ‏`fieldId`, ‏`rowId`, ‏`rev` (של השורה), ‏`data` (מפתחות לשינוי בלבד; `null` מנקה) | `item:<id>.value.entries.<rowId>` | ביצוע |
| `set_list_row_hidden` | `file`, ‏`fieldId`, ‏`rowId`, ‏`rev`, ‏`hidden` | אותו נתיב (`hidden`) | ביצוע |
| `set_approval` | `file`, ‏`fieldId`, ‏`decision` (`approved`/`rejected`/`pending`), ‏`comment?`, ‏`positionId?`, ‏`rev` | רגיל (`any`): `item:<id>.value`; של כולם (`all`): `item:<id>.value.entries.<positionId>` | ביצוע (רגיל) או slot של התפקיד (של כולם) |
| `set_vote` | `file`, ‏`fieldId`, ‏`positionId`, ‏`vote` (`go`/`no_go`/`pending`), ‏`comment?`, ‏`rev` | `item:<id>.value.entries.<positionId>` | slot של התפקיד |

פרטים:
- **`value` ב־`set_field_value`** הוא `data` של הסוג בדיוק כמו ב־FIELD_TYPES (המפתחות השמורים; מפתח שנשלח ריק מוסר, כמו `mergeData`). `task` {`done`} · `status` {`status`} · `text` {`text`} · `textarea` {`text`} · `number` {`number`} · `date` {`date`: `YYYY-MM-DD`} · `datetime` {`datetime`: ISO} · `select` {`selected`: מזהה אפשרות} · `multiselect` {`selected`: [מזהי אפשרויות]} · `person` {`userId`} · `link` {`url`, ‏`label`} · `testResults` {`passed`, ‏`failed`, ‏`blocked`, ‏`total`}. סוג שאינו ערך יחיד (`checklist`, ‏`approval`, ‏`gonogo`, רשימות, `heading`, ‏`info`) נדחה עם הפניה לכלי הנכון.
- **אימות מקומי לפני השליחה (`invalid`, בהתאמה למסך):** הסוג של המטען (מחרוזת, מספר סופי, בוליאני), תאריך קיים, אפשרות שקיימת ב־`config` (גם מוסתרת, רק כשהיא כבר נבחרה, כמו `offered`), משתמש קיים ופעיל וגלוי ב־`person` (ואם `config.role` קבוע, מחזיק בו), ‏`testResults` עם מספרים שלמים ≥ 0. ‏`status: blocked` כש־`requireNoteOnBlocked` דורש `note` (אחרת `invalid`, הסיבה נשמרת כהערת ההיסטוריה). ערך מחוץ לטווח, שונה מ־`mustEqual`, או שאינו תואם ל־`pattern`, וכן `total` קטן מסכום החלקים: **נשמר** ומוחזר ב־`warnings` עם אותו טקסט של `valueProblem` באנגלית (שאלה 4).
- **`rev`:** חובה בכל כתיבה לאלמנט קיים, בדיוק ה־`rev` ש־`get_field`/`get_version` החזירו (אלמנט שמעולם לא נכתב: `rev: null`). שונה בקובץ העדכני = `conflict` מיד, בלי לשלוח, עם הנתיב, הערך הנוכחי, `by`, ‏`at` ו־`note`. אם השרת עצמו מחזיר `conflicts`, אותו דבר. **אין `resolutions`.** הוספת שורה לא צריכה `rev` ולא מתנגשת עם הוספה מקבילה. כשה־`rev` תואם אבל הערך נקבע בידי משתמש אחר והגירסה דורשת הערה בדריסה, השרת מחזיר `needs-note`, והסוכן חוזר על הקריאה עם `note` של המשתמש (MCP_PLAN §8). תשובה כזו כוללת את הערך הקודם, מי ומתי.
- **שיבוץ והרשאה:** ה־MCP לא מחשב אם מותר לכתוב. הוא שולח, והמאשר מחליט על ה־`performers` והצוות השמורים (כולל תפקיד לא משובץ ו־`performers` פגום, שנעולים לכולם). דחייה חוזרת `forbidden` עם ה־`verdict` ועם `reason` (`not-listed`, ‏`role-not-configured`, ‏`forbidden-content`). לפני כתיבה אפשר להריץ `dry_run` (תשובת המאשר בלי כתיבה) או לקרוא ב־`get_field` את "האם אני מבצע" (תצוגה בלבד, כמו `whoami`). הכלים לא יוצרים שום כלל הרשאה משלהם, חוץ מהעתקת בדיקת `applyDecision` (שאלה 3).
- **אישורים:** ‏`set_approval` ב־`any` לא מקבל `positionId`; ב־`all` חובה `positionId` (תפקיד של השדה). `rejected` ללא `comment` כש־`requireCommentOnReject` = `invalid`. ‏`pending` הוא ביטול ההחלטה: ההערה מתרוקנת, וה־`by`/`at` הם של מי שביטל (כמו המסך). התשובה כוללת את ההחלטה הקודמת (מי, מתי, הערה). **"אישור של כולם":** כל תפקיד הוא slot נפרד וכתיבה נפרדת; אישור הוא של התפקיד ונשאר בתוקף אחרי החלפת משובץ (VERSION_TEAM_DESIGN 2א). שדה `all` או `gonogo` עם תפקיד ללא משובץ מחזיר `forbidden` (`unstaffed`).
- **`set_not_relevant`:** דורש `allowNA` בשדה, ו־`reason` לא ריקה (שאלה 5). שדה `gonogo` או `approval` מסוג `all` נדחה (`invalid`: "not honored per position"). ‏`clear: true` שולח `na: null`.
- **רשימות:** ‏`data` לפי הסוג, בשמות המפתחות השמורים: `list_checklist` {`label`, ‏`checked`} · `list_links` {`url`, ‏`label`} · `list_text` {`text`} · `list_tasks` {`title`, ‏`assignee`, ‏`dueDate`, ‏`status`: `open`/`in_progress`/`done`} · `list_runbook` {`seq`, ‏`step`, ‏`performer`, ‏`plannedTime`, ‏`actualTime`, ‏`done`, ‏`rollback`} · `list_kv` {`key`, ‏`value`} · `list_risks` {`description`, ‏`severity`: `low`/`medium`/`high` (ברירת מחדל `medium`), ‏`owner`, ‏`status`: `open`/`closed`} · `list_table` {`cells`: {מזהה עמודה: ערך לפי ה־`kind`}} (שאלה 8). שורה בלי תוכן עיקרי נשמרת (כמו המסך) אבל לא נספרת, והפלט אומר זאת. הוספת שורה לשדה שמסומן "אין תוכן" מבטלת את הסימון באותה שמירה (כמו המסך; במסך זה דורש אישור, ובסוכן זה מוצהר בפלט וב־`dry_run`). ‏`list_runbook`: סימון `done: true` בלי `actualTime` ממלא את השעה המקומית (שאלה 8). עמודה מוסתרת או אפשרות מוסתרת לא מתקבלות בשורה חדשה.
- **נעילת תלות (`locked`):** שדה או שלב עם תלות `block` שלא התקיימה (`itemEditState` / `stageDependencies`, ‏`Compute/Dependencies.cs` כבר ב־C#) לא נכתב, והתשובה מפרטת מה חסר. תלות `warn` חוזרת ב־`warnings`. ‏`dry_run` מחזיר את אותה תשובה.
- **שדה בגירסה ארכיונית** לא נגיש (הנתיב הוא `versions/` בלבד); גירסה בסכמה חדשה (v4+) היא קריאה בלבד והשרת דוחה את הכתיבה.

## 3. מה מועתק ל־C# (Domain)

| חדש ב־Domain | מקור ב־JS | הערה |
|---|---|---|
| `Versions/FieldValues.cs`: ‏`PartialFor(type, config, input)` (אימות המטען לכל אחד מ־12 סוגי הערך היחיד, החזרת `data` למיזוג), ‏`MergeData`, ‏`ValueProblem` | `fieldTypes.valueProblem`, ‏`versionEdit.mergeData`, ‏`fieldRenderers.js` (מה כל רנדרר כותב) | ‏`ItemCompletion` ו־`FieldState` כבר קיימים ומחשבים את "הושלם" אחרי הכתיבה (לפלט ולבדיקת הזהות) |
| `Versions/Decisions.cs`: ‏`Apply(session, itemId, userId, input)` עם סיבות הדחייה (`role`, ‏`unstaffed`, ‏`not-slot`, ‏`comment`, ‏`invalid`, ‏`not-decision`) | `versions.applyDecision`, ‏`versionEdit.decisionError` | ‏`TeamRules.CanPerform`, ‏`CanActForSlot`, ‏`SlotKeys`, ‏`WaitingFor`, ‏`ApprovalModeOf`, ‏`IsSlotted` כבר קיימים; ההודעות באנגלית |
| `Versions/ListRowOps.cs`: ‏`NewRow`, ‏`EditRow`, ‏`RowContent`, ‏`NextOrder`, ‏`ColumnSet` (כתיבת תא לפי סוג העמודה), ‏`ValidateRowData`, ‏`LocalNow` | `listTypes.newRow`, ‏`editRow`, ‏`rowContent`, ‏`nextOrder`, ‏`columnsFor` (`set`), ‏`localNow`, ‏`validateConfig` | ‏`ListText.ColumnsFor` (קריאה בלבד) ו־`ListRows` (ספירה, `Complete`, `NoContentValid`) כבר ב־C#; חסרה הכתיבה |
| `Versions/FieldMarks.cs`: ‏`SetNotRelevant`, ‏`SetNoContent` (כולל בדיקת `allowNA` / `allowNoContent` ו"אין שורות נספרות") | `fieldRow.buildEditorBox`, ‏`listWidget` (`ncSwitch`, `addRow`) | הכלל "שדה שנספר לפי תפקיד לא מכבד סימון" מועתק מ־`TeamRules.IsSlotted` |
| `Versions/FieldWrite.cs` (או בתוך שכבת הכלים): בניית השינוי ב־`EditSession` הקיים (`Set`, ‏`Patch`) ושליחת `save` | `session.set`/`patch`, ‏`fieldRow.setData`/`setEntry`/`setRow` | אותה צורה של `TemplateWriter` מהשלב הראשון, עם `rev` לכל אלמנט |

נשאר כמו שהוא: ‏`Dependencies.ItemEditState` (כבר ב־C#), ‏`FieldValueRules` ו־`PermissionAuthorizer` (המאשר), ‏`checkSave`. אין שינוי ב־API וב־Application.

## 4. בדיקות

- **זהות JS ↔ C#:** ‏`tools/parity/valueCases.js` כותב `server/tests/parity/values.json`: ‏`valueProblem` ו־`mergeData` על כל 12 סוגי הערך (כולל קצוות: `NaN`, מחרוזת ריקה, `mustEqual`, תבנית שהשרת לא מכיר); ‏`applyDecision` בכל הסיבות, ב־`any`, ‏`all` ו־`gonogo`, עם צוות בכל מצב (משובץ, לא משובץ, תפקיד שאינו של השדה, `performers` פגום); ‏`newRow`/`editRow`/`rowContent`/`nextOrder` לשמונת סוגי הרשימה, כולל `list_table` בכל `kind`, עמודה מוסתרת וסימון `done` בלי `actualTime` עם `now` קבוע; ‏`itemEditState` לשדה ולשלב. שרץ תחת `TZ=Asia/Jerusalem`, כמו `compute.json`.
- **`VersionTracker.Mcp.Tests`** מול API אמיתי על תיקייה זמנית: כל סוג ערך, ערך לא חוקי לכל סוג, אזהרה על ערך מחוץ לטווח, הוספה ועריכה והסתרה ושחזור של שורה, שני סוכנים שמוסיפים שורה במקביל (אין התנגשות) ושני שעורכים אותה שורה (`conflict` עם הערך של האחר), `needs-note` בדריסת ערך של אחר והצלחה עם `note`, "לא רלוונטי" ו"אין תוכן" (כולל הביטול כשנוספת שורה), אישור רגיל ואישור של כולם (כמה תפקידים, כמה משובצים), go/no-go וביטולם, דחייה ללא הערה, תפקיד ללא משובץ, משתמש שאינו משובץ כשהאכיפה דולקת (`forbidden`) וכשהיא כבויה (שדות רגילים מותרים, החלטות עדיין נדחות), נעילת תלות, `dry_run` שלא משנה בית בקובץ, ו־`rev` ישן.
- **הכיוון ההפוך:** בדיקת node חדשה (`tests/mcpValues.test.js`, חלק מ־`tests/run.js`): גירסה שמולאה דרך הכלים (קובץ golden ב־`server/tests/parity/mcp-golden/`) נקראת בדף: ‏`schema.classify` = `ok`, ‏`fieldTypes.isComplete` ו־`isBlocked` שווים לפלט של `get_field`, ההתקדמות והבריאות בדשבורד תואמות, ו־`listTypes.countedRows` זהה.
- **עשן:** ‏`mcpSmoke.js` מוסיף: יצירת גירסה (שלב 2), מילוי שדה טקסט ומספר, הוספת שורת `list_tasks`, אישור והצבעה בשם תפקיד משובץ, וקריאה של הקובץ בעזרת מודל הדף.

## 5. מסמכים אחרי הבנייה

SPEC §5.15 (בולט "כלי מילוי": הכלים, `rev`, האזהרות מול הדחיות, ו"לא בוצע"), MCP_PLAN §11 ו־§17, CHANGELOG, AGENT_CONTEXT, PROJECT_MAP, DECISIONS, ו־FIELD_TYPES (הערה קצרה: הכלים כותבים את אותם מפתחות).

## 6. מה נשאר לשלבים 4–8, ומה לעולם לא

| שלב | נשאר |
|---|---|
| 4 | פרטי גירסה ומבנה בגירסה (`version.meta.edit`, ‏`version.structure.edit`, כולל שינוי `performers`), תאריך יעד לשלב, מחזור חיים (השהיה, שחרור דרך השער עם `confirm`, ביטול, החזרה לפעילות), ושינוי `requirement`/`allowNA` של שדה |
| 5 | רשימות צד (כולל `owner` רק לעצמו) ומסכים מקושרים |
| 6 | ספריית רכיבים, ונתוני רכיבים בגירסה (תוכנית עלייה, "מידע כללי", סיכום), שנועלים בגירסה ששוחררה או בוטלה |
| 7 | הגדרות: מערכות, תפקידים, תגיות, פרמטרים |
| 8 | שחזור מהארכיון |
| **לעולם לא** | ניהול הרשאות: רולים, תפקידי משתמש, אישור משתמשים, `enforcement`, ‏`versionManagerGrants`. הסוכן ממלא רק מה שה"ביצוע" שלו מתיר, ואין כלי שמשנה מי מבצע (זה שלב 2/4 בהרשאת מנהל). |

## 7. שאלות לבעל המוצר (ההמלצה ראשונה)

1. **רמת הפירוט של הכלים:** (א) היברידי, כמו בטבלה: `set_field_value` אחד ל־12 סוגי הערך היחיד עם אימות מטען לפי הסוג (המפתחות של FIELD_TYPES), וכלים נפרדים רק למה שנשמר באלמנט אחר או עם כללים משלו (פריט צ'קליסט, "לא רלוונטי", "אין תוכן", שורות, אישור, הצבעה). 10 כלים וקריאה אחת. (ב) כלי לכל סוג שדה (25 כלים): סכמה צרה יותר לסוכן, אבל רשימה ארוכה, הרבה קוד כפול וכל סוג חדש דורש כלי חדש. (ג) כלי אחד לכל פעולה, כולל החלטות ושורות, עם `oneOf` ענק: קצר, אבל הסכמה קשה לסוכן ולבדיקה.
2. **`rev` בכתיבת ערך:** (א) חובה לכל אלמנט קיים (ערך, פריט, שורה, slot), `null` למי שמעולם לא נכתב; שונה = `conflict` עם הערך של האחר, בלי דריסה. כך הסוכן לא דורס ערך שלא ראה. (ב) בלי `rev`: הכלי קורא את הקובץ העדכני וכותב מעליו. פשוט לסוכן, אבל כותב על ערך שהסוכן לא ראה (מחמיר פחות מההחלטה 15), ולכן לא מומלץ. (בהוספת שורה אין `rev` בשתי החלופות.)
3. **בדיקות מקומיות מעבר למאשר:** (א) רק שתיים, שהן כללי מודל ולא הרשאות: תלות `block` שלא התקיימה (סטטוס `locked`, כי המסך נועל והמאשר לא בודק), ו־`applyDecision` לאישורים והצבעות, שנבדק תמיד גם כשהאכיפה כבויה (כמו המסך; SPEC 5.2ב). שאר ההרשאות (מי מבצע, תפקיד לא משובץ, `performers` פגום) רק במאשר, ו־`get_field` מציג "האם אני מבצע" לתצוגה. (ב) רק המאשר: פשוט יותר, אבל כשהאכיפה כבויה הסוכן יוכל לאשר בשם תפקיד שהוא לא משובץ אליו ולכתוב בשדה שנעול בתלות, וזה סותר את המסך. (ג) בדיקת ביצוע מקומית מלאה לפני השליחה (`canPerform`): שכפול כללי הרשאה, ולכן לא מומלץ.
4. **ערך שאינו משלים את השדה (מחוץ לטווח, שונה מ־`mustEqual`, תבנית לא תואמת, `total` קטן מהסכום, `failed` מעל `maxFailed`):** (א) כמו המסך: נשמר, והתשובה כוללת `warnings` עם הטקסט והשדה נשאר "לא הושלם". רק מטען פגום (סוג שגוי, אפשרות או משתמש שלא קיימים, תאריך לא קיים) הוא `invalid`. (ב) דחייה (`invalid`) גם על חריגה מהטווח: מחמיר מהמסך, מונע טעויות של סוכן, אבל לא מאפשר לתעד תוצאה אמיתית שחורגת (למשל באגים קריטיים = 3). (ג) כמו (א), אבל חריגה דורשת `confirm: true`. כתובת URL ב־`link`: נשמרת כפי שהוקלדה, ואם המגן (`urls.js`) לא יהפוך אותה לקישור לחיץ, `warnings` אומר זאת.
5. **"לא רלוונטי" וקיום ערך באותו שדה:** (א) כמו המסך: אפשר לסמן "לא רלוונטי" ולהשאיר ערך קיים (שניהם נשמרים, והשדה נחשב הושלם); התשובה מזהירה בשני הכיוונים, והכלי אינו מנקה את האחר בשקט. סיבה ריקה = `invalid` (במסך זה נשמר והשדה לא הושלם). (ב) סימון "לא רלוונטי" מוחק את הערך הקיים, וכתיבת ערך מבטלת את הסימון: נוח, אבל מוחק מידע ולא כמו המסך. (ג) סיבה ריקה מותרת, כמו במסך.
6. **ביטול החלטה והסימון `destructiveHint`:** (א) ביטול הוא `decision: pending` / `vote: pending` באותו כלי, ללא `confirm` נוסף וללא `destructiveHint` (ההחלטה הקודמת נשמרת בהיסטוריה והתשובה מציגה אותה); דריסה או ביטול של החלטה שנתן אחר חוזרים `needs-note` לפי חוק ההערה בדריסה של הגירסה, כמו בכל ערך. (ב) `confirm: true` בכל ביטול או שינוי של החלטה קיימת (אישור הופך לדחייה, `go` ל־`no_go`, ביטול), ו־`destructiveHint: true` לשני הכלים: בטוח יותר, אבל מציק ללקוחות שמבקשים אישור על כל קריאה. (ג) `confirm` רק בביטול או שינוי של החלטה שנתן משתמש אחר.
7. **כתיבה בצרור:** (א) שדה אחד בכל קריאה בשלב הזה; אין כתיבה חלקית ואין התנגשות מורכבת. אם התברר שמילוי גירסה בת 40 שדות איטי מדי, מוסיפים אחר כך `set_field_values`. (ב) כלי צרור כבר עכשיו: `items` עד 50 שדות בשמירה אחת (`save` אחד עם כמה נתיבים; הכול או כלום, ו־`conflicts`, `invalid` ו־`locked` מפורטים לכל שדה). חוסך קריאות, אבל מגדיל את הסכמה ואת כמות הבדיקות.
8. **שורות ברשימה:** (א) `data` במפתחות השמורים; ב־`list_table` `cells` לפי **מזהי עמודה** (מ־`get_field`), ורק עמודות גלויות ואפשרויות גלויות; ‏`update_list_row` ממזג רק את המפתחות שנשלחו (`null` מנקה) ומחייב `rev` של השורה; הסרה היא `set_list_row_hidden`, בלי מחיקה. ב־`list_runbook`, סימון `done` בלי `actualTime` ממלא את השעה המקומית של השרת (בדיוק כמו המסך על מחשב המשתמש; בשרת מקומי זה אותו אזור זמן). (ב) לקבל גם שמות עמודות (`label`) כחלופה למזהה: נוח לסוכן, אבל מעורפל כששני שמות זהים או שנוסף שם ברבים. (ג) ב־`list_runbook` לא למלא שעה בשם הסוכן אלא לדרוש `actualTime` מפורש: נקי יותר, פחות זהה למסך.
9. **כמה תפקידים בקריאה אחת:** (א) תפקיד אחד לכל קריאה (`positionId`), כי כל slot הוא החלטה עם הערה משלה, וככה כל כתיבה היא אלמנט אחד. משתמש שמשובץ בכמה תפקידים של אותו שדה "אישור של כולם" או go/no-go קורא כמה פעמים. (ב) `positionIds` (רשימה) עם אותה החלטה והערה, בשמירה אחת: חוסך קריאות לאחראי בכמה כובעים, אבל מערבב כמה החלטות בהערה אחת, ודורש כללי כשל חלקי.
10. **כלי הקריאה `get_field`:** (א) כלי חדש, מעבר ל־`get_version`, כי ה־`rev` לכל אלמנט, אפשרויות עם מזהים, עמודות, slots, מצב נעילה והיסטוריה הם מה שהסוכן צריך כדי למלא נכון, ו־`get_version` ארוך. (ב) להרחיב את `get_version` (פרמטר `fieldId` ו־`history`) במקום כלי נוסף: פחות כלים, אבל פלט כפול לשני שימושים. (ג) בלי היסטוריה בשלב הזה: הפלט קצר יותר, והסוכן לא יכול להראות למשתמש מה הוחלף. ההיסטוריה היא נתונים של משתמשים אחרים (הערות), ולכן מסומנת כנתונים בלבד.
