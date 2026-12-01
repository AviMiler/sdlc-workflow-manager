# תבניות ברירת מחדל

נקודת פתיחה בלבד. הכלי יטען אותן בהפעלה הראשונה (אם `templates/` ריקה), ומשם הכול ניתן לעריכה בממשק.
מקרא: **דרישה**: B = `block`, W = `warn`, O = `optional`. **NA** = מותר "לא רלוונטי".
ברירות מחדל לכל התבניות: תלות כל שלב בשלב הקודם במצב `warn`, `releaseGate: warn`, `requireNoteOnOverride: true`.

## 1. שחרור רגיל (`versionType: minor/major`)

### 1. תכנון ופתיחה (release_manager)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| קישור Epic / Jira | link | W | | release_manager | |
| תכולת הגירסה | textarea | W | | release_manager | |
| מערכות מושפעות | multiselect | O | | release_manager | אפשרויות לפי ארגון |
| אחראי פיתוח | person | W | | release_manager | role: dev |
| אחראי QA | person | W | | release_manager | role: qa |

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
| NOC עודכן על השחרור | task | B | | release_manager | |
| עדכון ניטור / התראות | task | W | ✓ | noc | |
| בדיקת NOC לפני התקנה | approval | B | | noc | role: noc |

### 7. Change Management / CAB (cab)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| בקשת שינוי (CR) | link | B | | release_manager | |
| תוכנית Rollback | link | B | | dev | |
| הערכת סיכון | select | W | | release_manager | נמוך / בינוני / גבוה |
| אישור CAB | approval | B | | cab | role: cab |

### 8. תיעוד, הדרכה ותקשורת (docs)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| Release Notes | link | W | | docs | |
| עדכון תיעוד משתמש | task | W | ✓ | docs | |
| תדרוך צוות תמיכה | task | W | ✓ | support | |
| הודעה ללקוחות / גורמים | task | O | ✓ | release_manager | |

### 9. שחרור לייצור (release_manager)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| החלטת Go/No-Go | gonogo | B | | release_manager | roles: release_manager, qa, dba, noc |
| מועד התקנה בפועל | datetime | B | | noc | |
| הותקן על ידי | person | W | | noc | |
| בדיקות Smoke בייצור | checklist | B | | qa | entries: כניסה למערכת, תהליך מרכזי, ממשקים, לוגים |
| בדיקת NOC אחרי התקנה | approval | B | | noc | role: noc |

### 10. אחרי שחרור (release_manager)
| שדה | סוג | דרישה | NA | תפקיד | הערות |
|---|---|---|---|---|---|
| ניטור 24 שעות | status | W | | noc | |
| בעיות שנמצאו | textarea | O | | release_manager | |
| נדרש Rollback? | select | W | | release_manager | כן/לא |
| סגירת גירסה | task | W | | release_manager | |

## 2. Hotfix (`versionType: hotfix`)
| שלב | שדות |
|---|---|
| 1. תקלה ותיקון | קישור לתקלה/אירוע (link, B) · תיאור התיקון (textarea, B) · Branch (text, W) · Code Review (task, B) · מספר Build (text, B) |
| 2. בדיקות ממוקדות | בדיקת התיקון (status, B) · רגרסיה מצומצמת (status, W, NA) · אישור QA (approval qa, B) |
| 3. DBA | יש שינויי DB? (select, B) · סקריפטים (link, B, NA) · עדכון DBA (approval dba, B, NA) |
| 4. אישורים | בקשת שינוי (link, W) · תוכנית Rollback (link, B) · אישור CAB (approval cab, W, NA) |
| 5. שחרור | Go/No-Go (gonogo: release_manager, qa, noc, B) · חלון התקנה (datetime, B) · NOC עודכן (task, B) · Smoke (checklist, B) · בדיקת NOC אחרי התקנה (approval noc, B) |
| 6. סגירה | Release Notes (link, W) · סגירת גירסה (task, W) |

## 3. חירום (`versionType: emergency`)
שחרור מיידי. רוב התיעוד נעשה בדיעבד, ולכן ברירת המחדל היא `warn`.
| שלב | שדות |
|---|---|
| 1. אירוע ותיקון | קישור לאירוע (link, B) · מה תוקן (textarea, B) · מי אישר טלפונית (person, B) |
| 2. התקנה | מועד התקנה (datetime, B) · NOC עודכן (task, B) · Smoke (checklist, W) |
| 3. בדיעבד (תוך 48 שעות) | בקשת שינוי רטרואקטיבית (link, W, dueOffsetDays +2) · אישור CAB בדיעבד (approval cab, W) · Release Notes (link, W) · תחקיר (textarea, O) |
