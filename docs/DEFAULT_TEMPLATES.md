# תבניות ברירת מחדל

קטלוג תבניות לדוגמה בלבד. **מ־2026-12-03 הכלי לא מתקין אותן** בהפעלה ראשונה: תיקייה חדשה מתחילה בלי תבניות ובלי תפקידים (מסד נקי), והתבניות נבנות בממשק. המסמך נשאר כמקור לבנייה ידנית ולבדיקות.
מקרא: **דרישה**: B = `block`, W = `warn`, O = `optional`. **NA** = מותר "לא רלוונטי".
**מבצעים (צוות הגירסה, 2026-12-04):** עמודת "תפקיד" היא `performers` של השדה, חובה בכל שדה (תפקיד אחד; "—" = `"all"`, כל חברי הגירסה). בשדות approval/gonogo הערך `role:` / `roles:` / `performers:` הוא ה־`performers` של השדה (תפקידים בלבד, בלי `"all"`); approval הוא `approvalMode: any`. כותרת השלב בסוגריים היא מידע בלבד: "האחראים על השלב" נגזרים מהשדות, ואין רשימה לשלב. **התפקיד `release_manager` הוסר** מרשימת ברירת המחדל ומהתבניות; ראו SPEC §5.2ב.
ברירות מחדל לכל התבניות: תלות כל שלב בשלב הקודם במצב `warn`, `releaseGate: warn`, `requireNoteOnOverride: true`.

## 1. שחרור רגיל 

### 1. תכנון ופתיחה (ללא תפקיד אחראי)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| תכולת הגירסה | textarea | W | | — | |
| מערכות מושפעות | multiselect | O | | — | אפשרויות לפי ארגון |
| אחראי פיתוח | person | W | | — | role: dev |
| אחראי QA | person | W | | — | role: qa |

### 2. פיתוח (dev)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| Branch | text | W | | dev | |
| Code Freeze | date | W | | dev | dueOffsetDays −14 |
| Code Review הושלם | task | B | | dev | |
| בדיקות יחידה עוברות | task | W | ✓ | dev | |
| מספר Build סופי | text | B | | dev | |
| סטטוס פיתוח | status | W | | dev | |

### 3. בדיקות QA (qa)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| תוכנית בדיקות | link | W | ✓ | qa | |
| בדיקות רגרסיה | status | B | | qa | |
| תוצאות בדיקות אוטומטיות | testResults | W | ✓ | qa | maxFailed 0 |
| באגים קריטיים פתוחים | number | B | | qa | mustEqual 0 |
| באגים פתוחים (סה"כ) | number | O | | qa | |
| אישור QA | approval | B | | qa | role: qa |

### 4. אבטחת מידע וביצועים (security)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| סריקת אבטחה | status | W | ✓ | security | |
| בדיקות עומס / ביצועים | status | W | ✓ | qa | |
| ממצאים פתוחים | textarea | O | | security | |
| אישור אבטחת מידע | approval | W | ✓ | security | role: security |

### 5. DBA (dba)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| יש שינויי DB בגירסה? | select | B | | dev | כן/לא; "לא" מאפשר NA בשאר השדות |
| סקריפטים מוכנים (נתיב) | link | B | ✓ | dev | |
| סקריפטים נבדקו בסביבת TEST | task | B | ✓ | dba | |
| גיבוי לפני הרצה | task | B | ✓ | dba | |
| עדכון DBA | approval | B | ✓ | dba | role: dba |

### 6. תשתיות ו־NOC (noc)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| חלון התקנה | datetime | B | | noc | |
| NOC עודכן על השחרור | task | B | | — | |
| עדכון ניטור / התראות | task | W | ✓ | noc | |
| בדיקת NOC לפני התקנה | approval | B | | noc | role: noc |

### 7. Change Management / CAB (cab)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| בקשת שינוי (CR) | link | B | | — | |
| תוכנית Rollback | link | B | | dev | |
| הערכת סיכון | select | W | | — | נמוך / בינוני / גבוה |
| אישור CAB | approval | B | | cab | role: cab |

### 8. תיעוד, הדרכה ותקשורת (docs)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| Release Notes | link | W | | docs | |
| עדכון תיעוד משתמש | task | W | ✓ | docs | |
| תדרוך צוות תמיכה | task | W | ✓ | support | |
| הודעה ללקוחות / גורמים | task | O | ✓ | — | |

### 9. שחרור לייצור (ללא תפקיד אחראי)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| החלטת Go/No-Go | gonogo | B | | qa, dba, noc | performers: qa, dba, noc (קול לכל תפקיד) |
| מועד התקנה בפועל | datetime | B | | noc | |
| הותקן על ידי | person | W | | noc | |
| בדיקות Smoke בייצור | checklist | B | | qa | entries: כניסה למערכת, תהליך מרכזי, ממשקים, לוגים |
| בדיקת NOC אחרי התקנה | approval | B | | noc | role: noc |

### 10. אחרי שחרור (ללא תפקיד אחראי)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| ניטור 24 שעות | status | W | | noc | |
| בעיות שנמצאו | textarea | O | | — | |
| נדרש Rollback? | select | W | | — | כן/לא |
| סגירת גירסה | task | W | | — | |

## 2. Hotfix (`versionType: hotfix`)
| שלב | שדות |
|---|---|
| 1. תקלה ותיקון | קישור לתקלה/אירוע (link, B) · תיאור התיקון (textarea, B) · Branch (text, W) · Code Review (task, B) · מספר Build (text, B) |
| 2. בדיקות ממוקדות | בדיקת התיקון (status, B) · רגרסיה מצומצמת (status, W, NA) · אישור QA (approval qa, B) |
| 3. DBA | יש שינויי DB? (select, B) · סקריפטים (link, B, NA) · עדכון DBA (approval dba, B, NA) |
| 4. אישורים | בקשת שינוי (link, W) · תוכנית Rollback (link, B) · אישור CAB (approval cab, W, NA) |
| 5. שחרור | Go/No-Go (gonogo, performers: qa, noc, B) · חלון התקנה (datetime, B) · NOC עודכן (task, B) · Smoke (checklist, B) · בדיקת NOC אחרי התקנה (approval noc, B) |
| 6. סגירה | Release Notes (link, W) · סגירת גירסה (task, W) |

## 3. חירום (`versionType: emergency`)
שחרור מיידי. רוב התיעוד נעשה בדיעבד, ולכן ברירת המחדל היא `warn`.
| שלב | שדות |
|---|---|
| 1. אירוע ותיקון | קישור לאירוע (link, B) · מה תוקן (textarea, B) · מי אישר טלפונית (person, B) |
| 2. התקנה | מועד התקנה (datetime, B) · NOC עודכן (task, B) · Smoke (checklist, W) |
| 3. בדיעבד (תוך 48 שעות) | בקשת שינוי רטרואקטיבית (link, W, dueOffsetDays +2) · אישור CAB בדיעבד (approval cab, W) · Release Notes (link, W) · תחקיר (textarea, O) |

## תבנית לדוגמה: שוש

קובץ מוכן: [`docs/sample-templates/shosh.json`](sample-templates/shosh.json) (schemaVersion 3, עבר `validateShape`). **אינה מותקנת אוטומטית**; להתקנה ידנית מעתיקים את הקובץ ל־`templates/` בתיקייה המשותפת. 8 שלבים, כל אחד תלוי בקודם במצב `warn`: פתיחת גירסה, הכנה לפיתוח, פיתוח, עליה לטסט, הדרכות (סביבת בדיקות נוספת), לפני עליה, יום עליה, אחרי עליה. התפקידים (`dev`, `tester`, `dba`, `devops`, `customer`, `dev_lead`, `qa_lead`) הם שמות תפקידים לדוגמה ויש להתאים אותם לארגון.
