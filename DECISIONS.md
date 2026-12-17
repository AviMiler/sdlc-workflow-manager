# DECISIONS

One line per decision or action, newest at the bottom. History before 2026-12-17 lives in `CHANGELOG.md`.

- 2026-12-17 — Built component library phase 1א (infra + "תוכנית עלייה", SPEC §5.13; criterion 47) — owner asked for the features in docs/COMPONENT_LIBRARY_SCOPING.md, TFS waits for tests.
- 2026-12-17 — `components.manage` (catalog 17, group הגדרות, G) is granted in code to every visible role holding `permissions.manage`; the roles screen shows it ticked and locked "ניתן אוטומטית עם ניהול הרשאות" — owner answer 1 (alternatives: seed-only grant, separate admin step).
- 2026-12-17 — A component hidden in the library disappears from all versions and is not offered; data kept. A missing / damaged / newer / unknown-kind definition keeps its tab with "הגדרת הרכיב אינה זמינה", nothing overwritten — owner answer 2.
- 2026-12-17 — Version component list: "+" at the end of the notebook tab row (template's missing components first), a one-line suggestion for a component new in the template, removal through the tab "⋯" with confirmation (hidden, data kept, never re-suggested) — owner answer 3.
- 2026-12-17 — Released/cancelled versions lock all component paths even with enforcement off (check in `authorize.check` before the off-return, reason `locked-version`); `on_hold` stays editable — owner answer 4.
- 2026-12-17 — Defaults: a new record gets the first visible status; a new plan starts with "לא בוצע" + "בוצע" (done). No environments = no status columns + notice "עדיין לא הוגדרו סביבות" with a library link for `components.manage` holders — owner answer 5.
- 2026-12-17 — Wide plans: horizontal scroll per section plus "מסך מלא" (same plan and editing; Esc or "חזרה" returns) — owner answer 6.
- 2026-12-17 — Filters: responsible (incl. "שלי"), environment, status; real numbers kept; reorder disabled with a note; not persisted — owner answer 7.
- 2026-12-17 — Export: plan print and CSV ignore the filter (all visible records); same-name columns merge in the CSV; the version CSV and print do not include components — owner answer 8.
- 2026-12-17 — Archived versions show the component definitions as they were: the archive copy carries `componentSnapshot` (visible components of the version + environments, from the library loaded at sweep time); archive comparisons and authorizer move facts strip it; restore drops it — owner answer 9 (alternative recommended and not chosen: always read the live library).
- 2026-12-17 — Rail item "ספריית רכיבים" after "תבניות" (+ Ctrl+K, open for reading); first notebook tab = first component (else "רשימות"), then the last tab is remembered; only "תוכנית עלייה" in "+ רכיב חדש"; an editor page per component with its own save bar; hide warning "יוסתר בכל הגירסאות (N תבניות משתמשות ברכיב)"; records never move between sections — owner answer 10.
- 2026-12-17 — Per-environment "בוצע X מתוך Y" line in the plan tab header, permanent requirement — owner answer 11.
- 2026-12-17 — Data shape: template/version list is a map of elements `components.<cmp>` = {order, hidden} (parallel adds never conflict), records `componentData.<cmp>.records.<rec>` with path `cmp:<cmp>.rec:<rec>`; library files `components/<cmp>.json` (paths `def`, `section:<sec>`, `statuses`) and `components/environments.json` (`env:<env>`), schemaVersion 1 — internal design, approved by owner (ט1/ט2/ט10/ט14).
- 2026-12-17 — A move writes only the moved record's `order` (midpoint between neighbours); new records go to the end of their section (max + 10) — avoids rewriting every row and conflicts between parallel editors.
- 2026-12-17 — The version's "הערה חובה בדריסת ערך של משתמש אחר" rule also applies to plan records and component list entries, like side-list rows — existing merge rule, not changed.
- 2026-12-17 — `componentLibrary.withoutSnapshot` lives in the model loaded before `archive.js` (script order), and `authorize.js` uses it; the archive module does not depend on the authorizer rules.
