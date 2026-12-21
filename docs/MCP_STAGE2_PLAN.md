# תוכנית מפורטת: שלב 2 של שרת ה־MCP (גירסה חדשה, צוות ומנהלים, משיכה מהתבנית)

סטטוס: **אושרה בידי בעל המוצר ב־2026-12-20 עם כל ההמלצות (הראשונה) לתשע השאלות שב־§6, ונבנתה באותו יום; מה נבנה ומה שונה: `docs/MCP_PLAN.md` §17.** ההמשך של `docs/MCP_PLAN.md` ‏§11 שורה 2. כל הכללים של MCP_PLAN חלים כאן: הסוכן פועל בשם המשתמש, המאשר של ה־API הוא נקודת האכיפה היחידה, אין `resolutions` ואין דריסה, `dry_run` לכל כלי כתיבה, ושמות וטקסטים באנגלית.

## 1. מה המסך עושה היום (המקור להעתקה)

| פעולה במסך | הקוד ב־JS | מה נכתב |
|---|---|---|
| "גירסה חדשה" (SPEC 5.4): מערכת שאני אחראי שלה, תבנית, פרטים, צוות לכל תפקיד של התבנית (רק מחזיקים פעילים), בדיקת כפילות, יצירה | `js/ui/versionCreate.js`; ‏`versions.createVersionFromTemplate`, ‏`versionFileName`, ‏`findDuplicate`; ‏`versionEdit.validateNewVersion`; ‏`team.itemsWithoutPerformers`, ‏`lockedCount`; ‏`versionComponents.copyList`; ‏`teamChips.holders` | `createDocument versions/<prd>__<מספר>__<rand4>.json` (עד 3 ניסיונות כשהשם תפוס) |
| לשונית "צוות": שיבוץ כמה מחזיקים בשורת התפקיד, "שבצו אותי", הסרה (×) | `js/ui/versionTeamTab.js`; ‏`team.teamKey`, ‏`teamIndex`, ‏`usersAt`, ‏`positionsOfDoc` | `team:<position>:<user>` עם `{hidden:false}` או `{hidden:true}` |
| "מנהלי הגירסה": הוספה (כל משתמש פעיל וגלוי) והסרה; אחראי המערכת מוצג תמיד ולא ניתן להסרה | `versionTeamTab.managersSection`; ‏`teamChips.managerPicker`; ‏`versionAccess.ownersOf`, ‏`managersOf` | `manager:<user>` עם `{hidden:false}` או `{hidden:true}` |
| "משיכת שדות חדשים מהתבנית": מה שיש בתבנית ואין בגירסה, בחירה, הוספה לסשן ושמירה | `js/ui/pullDialog.js`; ‏`versions.pullDiff`, ‏`applyPull` | `stage:<id>` ו־`item:<id>` חדשים (המזהים והקישור `origin` נשמרים) |

הרשאה (קיים ב־C#, לא משתנה): יצירה = `CreateVersionRule` (אחראי המערכת או `scope.all`, היוצר הוא המנהל היחיד, הכול זהה לתבנית, צוות רק בתפקידי הגירסה עם דרישת `holders`); צוות = `TeamRequirement` (רמת מנהל, ובשיבוץ חדש גם תפקיד של הגירסה ומחזיק פעיל); מנהל = `ManagerRequirement` (רמת מנהל); משיכה = `stage`/`item` חדשים עם `version.structure.edit` ובדיקת `performers` (`RequiredAccess.AddAccessOk`).

## 2. הכלים המוצעים

כל כלי כתיבה מקבל `dry_run?`, וכולם חוץ מ־`create_version` (שיצירת המסמך שלו לא נושאת הערה) גם `note?`. הפלט והסטטוסים כמו ב־MCP_PLAN §6 (`saved`/`created`, ‏`dry-run`, ‏`conflict`, ‏`invalid`, ‏`forbidden`, ‏`not-active`, ‏`unavailable`, ‏`failed`, ‏`not-found`), ובנוסף `duplicate` (שאלה 2).

**קריאה** (`readOnlyHint: true`):

| כלי | קלט | פלט |
|---|---|---|
| `get_version_create_options` | `templateId?` | המערכות שאני אחראי שלהן (כמו המסך; לתצוגה בלבד, המאשר מחליט), התבניות הגלויות (מזהה, שם, `brokenFields` = שדות בלי מבצעים תקינים, ואז אי אפשר לפתוח מהן גירסה), ולתבנית שנבחרה: לכל תפקיד שהשדות משתמשים בו, שמו, המחזיקים הפעילים (מזהה ושם בלבד) ומספר השדות שיינעלו אם יישאר ריק |
| `get_pull_diff` | `file` | מה יש בתבנית ואין בגירסה (`pullDiff`): שלבים חדשים עם שדותיהם, ושדות חדשים בשלבים קיימים. לכל שדה: מזהה, שם, סוג, ‏`hasValidPerformers`. בלי מוסתרים, כמו המסך |

**כתיבה** (`readOnlyHint: false`, ‏`destructiveHint: false` לכולם):

| כלי | קלט | נתיבי השמירה | הרשאה (המאשר) |
|---|---|---|---|
| `create_version` | `productId`, ‏`templateId`, ‏`name`, ‏`versionNumber`, ‏`tags?` [מזהי תגית], ‏`plannedRelease?` (`YYYY-MM-DD`), ‏`jiraLink?`, ‏`notes?`, ‏`team?` {מזהה תפקיד: [מזהי משתמש]} | `createDocument versions/<file>` | `createVersion` |
| `assign_team` | `file`, ‏`positionId`, ‏`userIds` (אחד או יותר) | `team:<position>:<user>` = `{hidden:false}` לכל אחד | רמת מנהל + `holders` |
| `unassign_team` | `file`, ‏`positionId`, ‏`userId` | `team:<position>:<user>` = `{hidden:true}` | רמת מנהל |
| `add_version_manager` | `file`, ‏`userId` | `manager:<user>` = `{hidden:false}` | רמת מנהל |
| `remove_version_manager` | `file`, ‏`userId` | `manager:<user>` = `{hidden:true}` | רמת מנהל |
| `pull_from_template` | `file`, ‏`stageIds?`, ‏`itemIds?` (מזהי התבנית, כמו `applyPull`) | `stage:<id>` / `item:<id>` חדשים | `version.structure.edit` + `performers` |

פרטים:
- **`create_version`** בונה את המסמך ב־C# (העתקה של `createVersionFromTemplate`), בודק לפני השליחה: `validateNewVersion` (שם, מספר, מערכת, תבנית, תאריך תקין), תבנית קיימת ונקראת, ‏`itemsWithoutPerformers` ריק (אחרת `invalid` עם שמות השדות, כמו הבאנר במסך), תגיות קיימות, וכפילות לפי `findDuplicate` על קבצי `versions/` (שאלה 2). אחר כך `createDocument` עם שם קובץ אקראי ועד 3 ניסיונות. `dry_run` מחזיר את המסמך, את שם הקובץ המוצע ואת תשובת המאשר (`checkCreate`). הפלט: `file`, ‏`versionId`, התפקידים שנשארו לא משובצים ומספר השדות הנעולים בכל אחד.
- **שיבוץ:** ה־MCP קורא את הגירסה העדכנית, בונה את השינוי ב־`EditSession` (כבר קיים) ושולח `save` עם `baseRev` של האלמנט כפי שנקרא. שיבוץ של מי שכבר משובץ (או הסרה של מי שלא משובץ) לא נשלח, וחוזר כ־`unchanged` לאותו משתמש (שאלה 4). התנגשות מהשרת חוזרת כ־`conflict`, בלי `resolutions`.
- **משיכה:** ‏`applyPull` מועתק כמו שהוא, כולל `skipped` (`no-performers`, ‏`stage-not-selected`). בלי `stageIds` ו־`itemIds` לא נוסף דבר (`invalid`, "nothing selected"), כדי שהסוכן יבחר במפורש כמו במסך. המשיכה נשמרת מיד (במסך היא נכנסת לסשן ומחכה ל"שמירה").
- **גירסה בארכיון** לא נגישה לכלים האלה (הנתיב הוא `versions/` בלבד); שחזור הוא שלב 8. גירסה ששוחררה או בוטלה: המסך מאפשר צוות, מנהלים ומשיכה גם בה, ולכן גם הכלים; המאשר מחליט.

## 3. מה מועתק ל־C# (Domain)

| חדש ב־Domain | מקור ב־JS | הערה |
|---|---|---|
| `Versions/VersionFactory.cs`: ‏`CreateFromTemplate`, ‏`FileName`, ‏`FindDuplicate`, ‏`ValidateNewVersion` | `versions.js`, ‏`versionEdit.validateNewVersion` | `IdFactory`, ‏`ElementModel`, ‏`TeamRules`, ‏`VersionComponents` כבר קיימים. צריך להוסיף את `VersionComponents.CopyList` (מ־`versionComponents.copyList`) |
| `Versions/TemplatePull.cs`: ‏`Diff`, ‏`Apply` | `versions.pullDiff`, ‏`applyPull` | ‏`Apply` עובד על `EditSession` הקיים (`AddStage`, ‏`AddItem`) |
| `Team/TeamHolders.cs`: ‏`Holders(usersDoc, positionId)`, ‏`ManagerCandidates(usersDoc, skip)` | `teamChips.holders`, ‏`managerPicker` | מה שהמסך מציע; לתצוגה ולבדיקה מקדימה בלבד |

`TeamRules.LockedCount`, ‏`PositionsOfDoc`, ‏`ItemsWithoutPerformers`, ‏`TeamIndexOf` ו־`VersionAccess.OwnersOf`/`ManagersOf` כבר קיימים ומשמשים כמו שהם.

## 4. בדיקות

- **זהות JS ↔ C#:** ‏`tools/parity/versionCases.js` כותב `server/tests/parity/versions.json`: ‏`createVersionFromTemplate` עם `rng`, ‏`now` ו־actor קבועים על התבניות של בדיקות הזהות של שלב 1א (כולל picks לא חוקיים, תפקידים שהתבנית לא משתמשת בהם, תבנית עם רכיבים, ותבנית עם שדה פגום); ‏`versionFileName` עם תווים אסורים; ‏`findDuplicate`; ‏`validateNewVersion` (תאריכים לא קיימים, רווחים); ‏`pullDiff` ו־`applyPull` (כולל מוסתרים, בחירה חלקית, `skipped`), עם ה־`dirty` שנוצר בסשן.
- **`VersionTracker.Mcp.Tests`** מול API אמיתי על תיקייה זמנית: יצירה (כולל `dry_run` שלא כותב, כפילות, תבנית פגומה, מערכת שאינני אחראי שלה כשהאכיפה דולקת = `forbidden`, ‏picks של לא־מחזיק), שיבוץ והסרה (כולל `unchanged`, תפקיד שאינו של הגירסה, התנגשות משתי כתיבות), מנהלים, ומשיכה (כולל `skipped`).
- **הכיוון ההפוך:** גירסה שנוצרה דרך `create_version` נבדקת ב־node (בדיקה חדשה ב־`tests/run.js`, כמו `mcpTemplates.test.js`): ‏`schema.classify` = ‏`ok`, ‏`requiredForDocument` של המאשר עובר, והשורה בדשבורד זהה לגירסה שנוצרה בדף עם אותם קלטים (חוץ מהמזהים והזמן).
- **עשן:** ‏`mcpSmoke.js` מוסיף: ‏`create_version` עם צוות, ‏`assign_team`, ‏`pull_from_template` אחרי הוספת שדה לתבנית, וקריאה של הקובץ בעזרת מודל הדף.

## 5. מסמכים אחרי הבנייה

SPEC §5.15 (בולט "כלי גירסה וצוות"), MCP_PLAN §11 ו־§17 (מה נבנה ומה שונה), CHANGELOG, AGENT_CONTEXT, PROJECT_MAP, DECISIONS.

## 6. שאלות לבעל המוצר (ההמלצה ראשונה)

1. **כלי קריאה מקדים ליצירה (`get_version_create_options`)?** (א) כן, כדי שהסוכן ידע אילו מערכות, תבניות ומחזיקים מותרים לפני שהוא שואל את המשתמש. (ב) לא; הסוכן מרכיב את זה מ־`whoami`, ‏`list_templates`, ‏`list_users` ו־`get_settings`.
2. **גירסה עם אותה מערכת ואותו מספר כבר קיימת:** (א) הכלי מחזיר סטטוס חדש `duplicate` עם הקובץ הקיים ולא יוצר, כמו המסך. (ב) מחזיר `invalid` עם הקובץ הקיים. (בשלב 1א הוסר סטטוס `exists` שלא היה בשימוש; זה המקום להחזיר סטטוס כזה.) הבדיקה מול `versions/` בלבד, כמו המסך, ולא מול הארכיון.
3. **שיבוץ ביצירה ובשיבוץ של מי שאינו מחזיק פעיל בתפקיד:** (א) `invalid` מקומי עם השמות, גם כשהאכיפה כבויה, כי המסך מציע רק מחזיקים פעילים (מחמיר מהמאשר, שמתיר הכול כשהאכיפה כבויה). (ב) לשלוח, והמאשר מחליט. ביצירה, תפקיד שהתבנית לא משתמשת בו: (א) `invalid`. (ב) מתעלמים בשקט, כמו `createVersionFromTemplate`.
4. **ערכים כמו ב־`rev`:** ‏(א) כלי הצוות והמנהלים **לא** מקבלים `rev`: הפעולה קובעת מצב שלם (`hidden` true/false), ולכן היא נבדקת מול הקובץ העדכני; מה שכבר במצב המבוקש חוזר `unchanged`, והתנגשות בשמירה חוזרת `conflict`. (ב) `rev` חובה לכל אלמנט קיים, כמו כלי התבניות.
5. **"שבצו אותי":** (א) בלי כלי נפרד: `assign_team` עם המזהה שלי (`whoami` מחזיר אותו), והתיאור של הכלי אומר זאת. (ב) כלי נפרד `assign_me` {`file`, ‏`positionId`}.
6. **הסרת המנהל האחרון:** (א) מותר, כמו המסך (אחראי המערכת נשאר מנהל תמיד), ו־`dry_run`/הפלט מזהירים כשלא נשאר אף מנהל ואין אחראי מערכת. (ב) נדחה כשלא יישאר אף מנהל ואין אחראי מערכת.
7. **משיכה בלי בחירה:** (א) חובה `stageIds` או `itemIds`; בלי שניהם `invalid`. (ב) בלי בחירה מושכים את כל מה ש־`get_pull_diff` מציג.
8. **משיכה נשמרת מיד** (בניגוד למסך, שבו צריך "שמירה" אחרי המשיכה): (א) כן, `dry_run` נותן תצוגה מקדימה. (ב) אין דרך אחרת בסוכן, ולכן אין חלופה ממשית; אם בעל המוצר רוצה, אפשר לדרוש `confirm: true` למשיכה של יותר מ־N שדות.
9. **שיבוץ עצמי של מי שאינו מנהל:** במסך הכפתור "שבצו אותי" מופיע רק למי שמותר לו לערוך את הצוות (מנהל או אחראי מערכת), והמאשר דורש רמת מנהל. (א) כמו המסך: הכלי לא משנה את זה, ומשתמש שאינו מנהל יקבל `forbidden`. (ב) לאפשר למחזיק בתפקיד לשבץ את עצמו. זה שינוי בכללי ההרשאה של המסך ושל המאשר, ולכן דרישה חדשה נפרדת, מחוץ לשלב 2.
