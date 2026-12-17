# CHANGELOG

- 2026-12-17: Risk rule per template instead of per system (SPEC §5.2ב, §5.3, §5.5, §6, criterion 42; DATA_MODEL §3, §5; owner decisions in `docs/RISK_RULE_PER_TEMPLATE_SCOPING.md`): optional top-level `riskRule` element on the template file (own rev/history, path `riskRule`, schemaVersion stays 3, NOT inside `rules`), edited in a separate 'כלל סיכון' card of the template builder's process settings (`js/ui/riskRuleEditor.js`) under `template.edit`; the authorizer refuses invalid content (forbidden-content, also on template create) and `products.manage` no longer governs it. Versions read it live through `origin.templateId` (no copy, no version-level editing) via `js/ui/templateRiskRules.js` (templates/ loaded once per load with the lastModified cache; missing/invalid/hidden/deleted/unread = whole default {true,true,7}; a failed read never blocks a screen). `templates.riskRuleOf/riskRuleIndex`, clone copies a valid rule. Settings: `riskRuleOf/setProductRiskRule/DEFAULT_RISK_RULE` and the systems-card rule removed; an old `settings.products[i].riskRule` is ignored (not read, not refused, not removed; no migration). 'השבוע', KPI, timeline and blocked alerts unchanged. 1734 tests. Not browser-tested.
- 2026-12-16: Dropdowns (`.mc-list` of `multiCombo` and `userPicker`) are `position: fixed`, z-index 300, placed by new `js/ui/floatingList.js` from the anchor's rect (flips up when no room below, max-height clamped to the viewport, follows scroll/resize, corrects for transformed/contained ancestors), so no modal body/footer, drawer, table or scroll container clips them (fixes the 'הוספת מנהל' dialog). Remove '×' buttons (`.team-remove`, `.mc-chip-x`) draw the x with CSS bars, exactly centered. Not browser-tested.
- 2026-12-16: Team tab: the open '+ הוספה' dropdown is no longer clipped (`.team-table` lost overflow:hidden; head/last row round the corners; `.team-row:focus-within` stacks above later rows), and the add control sits in its own fixed grid column (`.team-add-slot`) so chips do not shift it between rows. CSS + `versionTeamTab.js`. Not browser-tested.
- 2026-12-14: QA 47: one counter per level. Version header = progress ring only (the '0/42 שדות הושלמו' text moved to its tooltip/aria-label); stage panel = bar only (the 'N מתוך M' stays in the stage list); team tab = tab badge + 'לא משובץ' in the row + ONE message 'N תפקידים לא משובצים' (the 'X מתוך Y משובצים' line is gone). `versionHeader.js`, `stagePanel.js`, `versionTeamTab.js`. 1714 tests. Not browser-tested.
- 2026-12-14: QA 48 (branch `fix/qa-48-sticky-header-v2`): compact sticky bar on the version page (`versionHeader.sticky`: name+version, status, stage+%, release date, tabs, "⋯"), shown by an IntersectionObserver only when the full header is scrolled off; zero-height sticky wrapper (no layout shift), content built only while shown, not printed. Tests in versionDesign.test.js. 1716 tests. Not browser-tested.
- 2026-12-14: QA 53: setup guide counter '6 מתוך 6 חובה · 1 רשות'; action buttons only on the open step (done = 'הושלם' + 'פתיחה' link, future steps none); no warning row on closed steps. The tour typing bug was already fixed (`setupTours.typed`). Not browser-tested.
- 2026-12-14: QA 51: team notebook has ONE add button '+ הוספת רשימה' (primary, centered in the empty state; first in the tools row once lists exist); the type picker lists text/tasks/links/risks first, then a 'מתקדם' heading and table/checklist/key-value/runbook. `sideListsPanel.js`; not browser-tested.
- 2026-12-14: QA 45: Ctrl+K palette lists systems (Enter = dashboard filtered to it, same saved filter as the rail) and matches versions on the dashboard search text (`SEARCH_KEYS`: name, number, system, notes, list rows; test keeps both equal). Tests: system items, empty state, Enter with no results. 1686 tests.
- 2026-12-14: QA 52: Settings has ONE "מערכות" card (row per system: colour+name, owners via searchable multi-select, risk rule, rename/hide, add form); the separate owners and risk cards are gone. Form errors in Settings (systems/tags/roles, incl. role-in-use) are a `form-error` line inside the card, not a toast. Tests: qaSettingsSystems.test.js. 1682 tests. Not browser-tested.
- 2026-12-14: QA 38 (+26 wording): the leave dialog offers "שמירה ומעבר" (`trackSession(session, save)`, `router.canSaveUnsaved/saveUnsaved`; a failed or conflicting save keeps the user on the screen); uniform wording: bar "N שינויים שלא נשמרו", per-field note "לא נשמר". Bottom spacing is item 20 (done earlier).
- 2026-12-14: QA 42: a new builder field (template and version) starts with the previous visible value field's performers of the same stage plus a blue note 'הועתק מהשדה הקודם "X". אפשר לשנות.'; first field of a stage stays empty; an 'all' source is not copied to go/no-go / approval-of-all. Draft-only marker `copiedFrom`, never saved. `builderFieldInspector.withInheritedPerformers`; tests in builderTeam.test.js. 1682 tests.
- 2026-12-14: QA 43: dashboard rows, archive "פתיחה" and my-tasks "פתיחה" are real `<a href="#/version?...">` links (`routeHash.linkProps`): Ctrl/Shift/middle click and "open in new tab" work, a plain click navigates in place as before; look unchanged.
- 2026-12-14: QA 44: dashboard subtitle 'N דורשות טיפול' is a link (selects the 'דורש טיפול' view, scrolls to the list; `toolbar.setView`); release timeline fold button, saved in localStorage `vt.timelineCollapsed`. 1682 tests.
- 2026-12-14: QA 39+40 (SPEC change, §5.4/5.7, criteria 43-44): no manual status any more; `meta.status` is a lifecycle (`compute.lifecycleOf`: active = any old planning/development/testing/ready/unknown, on_hold, released, cancelled; `ACTIVE_VALUE` 'planning' is what is written). The details drawer lost its status select; the version page "⋯" menu has release (gate), hold/resume, cancel (confirm) and return-to-active; the header shows the current stage. Dashboard status filter = active/on hold + new stage filter, KPI "בבדיקות" removed, row sub-line shows status only when not active, archive restore offers active/on hold. riskRule `soon` now = last stage not passed (`compute.lastStageDone`, `lastStageDone` in `versionHealth`), no longer status != ready. "המשימות שלי": `myTasks` opts `scope` ('current' keeps the current stage + every overdue entry) and `product`; screen has the "בשלב הנוכחי" (default) / "כל הפתוחות" seg and a system select saved in `vt.myTasksPrefs`; rail counter follows the saved scope. Tests: `myTasksScope.test.js` + additions; 1688 pass.
- 2026-12-14: QA 49: a decided approval / 'all' slot / go-no-go card is the result: green (red) 2px frame + tinted background, big '✓ אושר' / '✕ נדחה' / '✓ Go' / '✕ No-Go' badge, 'על ידי X · date time' from the element's `by`/`at`, comment as text, one undo link ('ביטול האישור' / 'ביטול הדחייה' / 'ביטול ההצבעה') back to pending. UI only (`fieldRenderers.decisionBox`, fields.css). Not browser-tested. 1681 tests.
- 2026-12-14: QA 50+36: searchable single-user picker `VT.ui.userPicker` replaces every user `<select>` (responsible field, person column, owners in settings, manager/holder dialogs, sign-in); role row in the version team tab has a multi-select combo (several holders in a row) and "שבצו אותי"; no auto-assign. 1687 tests.
- 2026-12-14: QA 46: a save that completes a stage shows a green banner 'השלב "X" הושלם ✓' + 'המשך ל-Y' button (no automatic move); when every stage is done 'כל השלבים הושלמו ✓'. `versionEdit.completedStage`, `.banner-success`; tests/stageDone.test.js.
- 2026-12-14: Setup tours: typing steps (name/id/number) advance only when the field has a value and the user left it (blur) or pressed Enter, not on the first character; `setupTours.typed`.
- 2026-12-14: QA fixes 11-16: approval 'all' cards styled like go/no-go; test-results warnings + wider tiles; formatted dates in read-only/'יעד'; wide text field with tooltip; link Enter/Escape, 'לא לחיץ' note, tooltip; 'סיבה:' under blocked status; growing approval comment. Not browser-tested.
- 2026-12-14: QA small fixes 4/22-27/29-31: archive year local, name tooltip, link placeholder, team heading outside form-grid, my-tasks counter after save, dirty row wording, save closes error toasts, guide text, no Jira field in default template, timeline 'ללא תאריך' row. 1650 tests.
- 2026-12-14: QA layout fixes 8/19/20/21/28/32/37: notebook docks from 1500px, sheet padding under a shown save bar, list tables scroll inside the field (sticky actions, wide main column), stage strip scrolls to current, notebook button in header <1000px, wider ⋯ menu, darker --c-faint. Not browser-tested.
- 2026-12-14: QA 34/54/55: Enter in a single-line field presses the dialog/add-form primary button (+ auto-focus); modal focus trap, focus back to opener, aria-labelledby; uniform button wording (שמירה/הוספה/פתיחה/סגירה), theme "אוטומטי". 1645 tests.
- 2026-12-14: QA fix 17 (+35): template-builder inspector applies each valid edit to the session at once (no "החל"); "ביטול" restores the stage/field as opened; an invalid edit keeps the last valid value and shows the message. New fields/stages still use "הוספה".
- 2026-12-14: QA fix 2: `visibleStages` (compute.js) sorts by `def.order` (stable, missing order last), so current stage, dashboard, CSV and release-gate follow a drag-reordered stage list.
- 2026-12-14: QA 9/10: a number outside min/max/mustEqual or a text not matching its pattern is still saved, but now shows a Hebrew `form-error` line under the field (live; hidden when valid/empty). Rule in `fieldTypes.valueProblem`; tests in fieldRenderers.test.js.
- 2026-12-14: QA 18: the "עריכת פרטים" drawer footer has "שמור" (same guarded save as the floating bar, no `data-shortcut`, so Ctrl+S still saves once) and "סגירה"; the hint pointing at the outside button is gone.
- 2026-12-14: QA fixes 1/6/7 (owner decisions in `docs/QA_DECISIONS_2026-12-14.md`): edits typed during a save stay dirty (`session.accept(saved, sent)`); read-only list tables wrap long text; number inputs report on every keystroke so Ctrl+S saves them.
- 2026-12-14: QA report `docs/QA_FINDINGS_2026-12-14.md` (Chromium run on OPFS + code review): logic bugs, per-field-type UI check of all 25 types, layout/flow issues and UX suggestions. Findings only, nothing fixed. 1631 tests.
- 2026-12-13: Configurable risk per system (SPEC §6, §5.7, criterion 42): optional `riskRule {blocked, soon, soonDays 0-60}` per product, default {true,true,7} = the old rule; edited in settings card 'כלל סיכון לפי מערכת' (products.manage); the authorizer rejects an invalid rule (forbidden-content). 'השבוע' view, KPI and timeline stay at 7 days.
- 2026-12-13: `.sheet-host` is the only scroller: viewport-high (`--sheet-h`), page does not scroll; scroll position kept via `keepScroll` (dom.js); print and mobile (<=900px) handled. Not browser-tested. 1631 tests.
- 2026-12-12 (later): link hover colours (primary hover; tinted breadcrumb hover).

- 2026-12-12: Removed the built-in 'פרטי גירסה' details stage (stg_vdetails, def.kind 'details') with its special cases in model, UI, CSS, tests and docs; all stages are ordinary. No migration.
- 2026-12-12: Field assignee removed (owner decision): the per-field 'אחראי' picker and stored value.assignee are gone; the responsible person is derived from the field's performers (team positions) and shown read-only. My-tasks reasons for fields are performer/slot only; the dashboard assignee filter = team members of visible fields' positions + list_tasks row assignees. list_tasks 'אחראי' column unchanged. Legacy assignee keys are ignored. 1591 tests.

- 2026-12-12: Link hover colour: plain links turn the darker primary on hover (still underlined); breadcrumb links get the blue tint with blue ink instead of grey. CSS only (app.css, shell.css).

- 2026-12-12: Team notebook "מחברת צוות" (owner-approved; SPEC §5.3ב, §5.3ג, §5.7, §5.9, criteria 14-17; DATA_MODEL §6): the version side drawer is now a docked side pane (page narrows at >=1200px, overlay below), tabs "רשימות"/"מסכים", no counters, an in-pane footer ("N שינויים לא שמורים", שמור, ביטול) for the notebook's own pending items. Side lists get a share scope: optional `owner` (personal vs shared), filter הכל/משותף/אישי, set at creation only, hidden from others and out of print/CSV/"המשימות שלי"; authorizer allows `owner` on create only for the saving user and rejects changes. Screens stay shared (a plan to move them out was reverted). Plus small UI fixes (link cell, team/structure tab overflow). 1624 tests; not browser-tested. Pending owner: whether the "הצג מוסתרות (N)" count stays.

- 2026-12-10: UI redesign (owner-approved; SPEC §5.7, §5.10, §5.12, §6, criteria 36-41): blue palette, side rail + Ctrl+K palette, dashboard with timeline/health/views, one-stage version page with pipeline and team tab. KPI tiles kept only as a "מדד" select; tags/progress columns dropped from the list. 1574 tests; not browser-tested.

- 2026-12-08: App icon (assets/): browser-tab favicon + apple-touch icon, and the same image replaces the CSS-drawn logo in the top bar and login screens. Presentation only; not browser-tested.

- 2026-12-08: Documentation only: owner verified today's changes on M: in Chrome; all work.

- 2026-12-08: Documentation only: owner kept the `session.rebase` whole-add guard and the `list_table` hidden-column counting as they are. No open items left.

- 2026-12-08: Dashboard free-text search now also matches the counted rows of visible list fields (CSV wording, assignees by name); side lists stay out per SPEC 5.3ג. `embed` follow-ups closed: the tool was not used before 2026-12-07 (owner).

- 2026-12-08: Documentation only: stale "planned"/"not yet planned" wording updated to built/decided in DATA_MODEL §3-4, PERMISSIONS_DESIGN §12.1 and FEATURES_DRAFT §A.

- 2026-12-08: Small UI gaps closed (owner-approved, in spec): "פרטי גירסה" outline highlight, version redraw keeps drawer iframes, read-only side lists as plain data, permissions tab in the URL hash, non-ok re-read banner, horizontal scroll of the users table, 4 new tests. 1430 tests.

- 2026-12-08: Authorizer: removed the dead exemption that let anyone create a template identical to a built-in default without `template.create` (no template install since the owner dropped sample templates). Other Layer A follow-ups marked not needed (owner).

- 2026-12-08: Deleted the stale `.claude/preview.html` and `preview-seed.json` (old model, loaded deleted scripts, unused); owner's choice over regenerating.

- 2026-12-08: Dashboard alert "צוות פגום" (`teamDamaged`) for a version with a damaged team; no `unstaffed` count when the whole team map is damaged (owner-approved spec extension, SPEC §5.7). Damaged `performers` stay version-only. 1420 tests.

- 2026-12-08: Documentation only: owner marked the team UI gaps (AGENT_CONTEXT Next Steps 3) not needed.

- 2026-12-08: Documentation only: owner marked all team security follow-ups (AGENT_CONTEXT Next Steps 2) not needed: they need hand-edited requests or files, or have no visible effect, and permissions prevent mistakes rather than enforce security. SPEC §5.2ב known limitations note the decision.

- 2026-12-08: Documentation only: the owner ran the tool in real Chrome from the network drive (M:) and it works. AGENT_CONTEXT Next Steps 1 closed.

- 2026-12-08: Interactive guided tour for setup (SPEC §5.11). New `js/ui/tour.js` (spotlight + bubble engine in `#tour-root`; auto-advances on a polled `done`, prev/skip/Esc, hides under dialogs, checks done before enforcing the step's view) and `js/ui/setupTours.js` (tours for products, roles, people, template builder, permissions, first version; parts chain; first-run welcome). Tour anchors via `data-tour` in settings, templates, builder, version create, permissions. All other items of `docs/IMPROVEMENTS.md` marked not needed (owner). 1418 tests; full run from an empty folder to the first version in headless Chromium.

- 2026-12-08: Setup guide and Ctrl+S (SPEC §5.11, §5.12). New `js/model/setupSteps.js` and `js/ui/setupGuide.js`: view `#/setup` and a guide card on the dashboard while no version exists. The guide has 7 numbered steps (the permissions step is optional) and marks progress from the folder's state. It is reachable from the user menu and from "גירסה חדשה" when that is blocked. New `js/ui/shortcuts.js`: Ctrl/Cmd+S presses the visible save button and always blocks the browser's save dialog. No sample-templates button (owner). Two tests adjusted: an app-wide keydown listener; one primary action on the dashboard. 1412 tests. Checked in headless Chromium, not on M:.

- 2026-12-08: Bug fixes from Next Steps: CSV shows "לא רלוונטי" only when valid (`hasValidNA`); no NA switch on go/no-go and "all" approvals (builder, form); pull dialog names skipped fields; side drawer re-clamps on window resize; conflict dialog shows nested values as text, not JSON. Not browser-tested.

- 2026-12-08: Documentation only: owner closed Draft B and open decisions. No device id (identity stays ת"ז + localStorage, works from any machine, impersonation accepted); a version manager adding a manager also delegates grants (accepted); linked-screen iframe keeps allow-scripts+allow-same-origin. FEATURES_DRAFT §B, SPEC §5.2א, PERMISSIONS_DESIGN, VERSION_ACCESS_DESIGN §11, AGENT_CONTEXT.

- 2026-12-07: General UI pass (SPEC §5.10, presentation only): CSS literals moved to tokens (new half-step spacing, `--fs-2xs`; a few sizes shifted, spacing snapped ±2px), one focus ring, one primary per screen header, pivot tabs `is-active`; new cssTokens and uiHeaders tests. Go, 1396 tests; not browser-tested.

- 2026-12-07: Manager grants (SPEC §5.2ב, VERSION_ACCESS_DESIGN §11): global `settings.versionManagerGrants` adds chosen `version.*` objects (incl. release) for managers of that version in `PERM.can`; new "מנהל גירסה" tab in Permissions. A granted structure.edit also allows changing performers. Go, 1384 tests; not browser-tested.

- 2026-12-07: Tags as multi-select combo (SPEC §5.3ב, UI only): new `multiCombo.js` in version header, create form and dashboard filter (now multi-select, match any); deleted tag ids stay as removable chips; `tagPicker` removed. Go, 1350 tests; not browser-tested.

- 2026-12-07: Non-editable fields shown as plain data (SPEC §5.10, presentation only): new `fieldReadOnly.js`; `fieldRow` mounts the editor only when editable; decisions result-only when blocked. Side-list panel still uses disabled controls. Go, 1335 tests; not browser-tested.

- 2026-12-07: Link field as button (SPEC §5.10, presentation only): new `linkButton.js` for `link`, `list_links` and `list_table` link cells; valid URL shows a button (caption or host), "שינוי" edit, "העתק" for non-URL values. Go, 1330 tests; not browser-tested.

- 2026-12-07: Side drawer UI/UX (SPEC §5.3ג, presentation only): handle with icon and count badges, header with version name, segmented tabs, resizable width (localStorage), animation, empty states, hover row actions, screen opens in-drawer with back button. Go, 1320 tests; not browser-tested.

- 2026-12-07: Removed the `embed` field type (catalog 26 to 25; SPEC §5.3, acceptance 14); linked screens remain in the side drawer. No migration: old embed items act as an unknown type (damaged, never complete). Go, 1309 tests; not browser-tested.

- 2026-12-07: Documentation only (no code): spec for removing the `embed` stage field, side-drawer UX, link field as button, general UI pass, read-only fields shown as plain data, version-manager grants (settings + Permissions tab), tags as multi-select combo. SPEC §5.2ב/5.3ב/5.3ג/5.10, FIELD_TYPES, DATA_MODEL, VERSION_ACCESS_DESIGN §11. Not built.

- 2026-12-07: Side drawer handle and drawer moved to the left screen edge (physical CSS; logical properties broke under vertical writing-mode and stuck the handle at the top).

- 2026-12-07: Version side drawer (SPEC §5.3ג): fixed edge handle opens one drawer with tabs "רשימות צד" (members add/fill the 8 list_* types, informational only, `member-or-manager` tier on the stored team) and "מסכים מקושרים"; header buttons removed. Verify Go; reviews skipped at owner's request; not browser-tested.

- 2026-12-07: Field due date (יעד) and assignee (אחראי) stay editable at all times (not closed by dependency locks or N/A) for the version manager and the field's performers; a save touching only dueDate/assignee also accepts the manager tier. 1228 tests; no new test, not browser-tested.

- 2026-12-06: "צוות" tab UX polish (presentation only): summary line, position cards instead of a table (unstaffed first), initials avatars, per-person "×" remove, separate non-assignable unused-positions group, managers empty state, read-only hint. Go, 1227 tests; not browser-tested.

- 2026-12-04: Version-team model built (SPEC §5.2ב, DATA_MODEL §11, VERSION_TEAM_DESIGN): field `performers` + version `team`, per-position approvals/go-no-go, "צוות" tab; removed responsible/approvers/restrict/members/join requests/`version.fill` (catalog 17 to 16). Schema 3 with no old-schema handling (never deployed). Go, 1226 tests; security delta review pending, not browser-tested.

- 2026-12-04: Permanent delete of stages and fields from templates only (SPEC §5.3, acceptance 35, DATA_MODEL §7): confirm dialog, inbound dependencies stripped, rev-checked deletion entry in merge (conflict on change), `template.edit`, rejected for versions and the details group. Go, 1255 tests; not browser-tested.

- 2026-12-04: Builder panes (outline/canvas/inspector) scroll independently on desktop (>1180px): fixed-height workspace via `--builder-chrome`, scroll position kept across re-render, reveal scrolls the canvas. UI only. 1239 tests; not browser-tested, chrome heights (200px/400px) untuned.

- 2026-12-04: Fixed "פרטי גירסה" field group on the version itself (SPEC §5.3, acceptance 34, DATA_MODEL §6): special stage `stg_vdetails` (`def.kind:'details'`), lazy-created, first in form/CSV/print, not in progress/stepper/stage state, but its requirement still drives gate and alerts; pull merges by kind. Go, 1248 tests; not browser-tested.

- 2026-12-03: "הרשאות" screen UX redesign (presentation only, SPEC §5.2א bullet): 5 tabs (סקירה/משתמשים/רולים/תפקידים לרולים/בקשות), status header, user search+filters, roles master-detail, positions grid, provision dialog; join-request data cached per screen. Go, 1213 tests; browser-viewed in Chromium, not real Chrome on M:.

- 2026-12-03: Clean DB on a new folder (SPEC §4/§5.1/§10): no default roles, no default templates installed; registration and "my roles" need a role only if an active role exists. Old folders unchanged; `defaults.js` kept as library/fixtures. Go, 1205 tests; not browser-tested.

- 2026-12-02: Layer B built (SPEC §5.2ב, DATA_MODEL §11): system owners, version managers, per-field `responsible`/`approvers` lists (separate `access` elements), "אחריות וחברים" tab, open viewing, version/template schema v2 with read-time upgrade; catalog 20 to 17, no release manager. Deviations: empty approvers = nobody (D3), go/no-go vote per approvers row (D1). Go, 1199 tests; not browser-tested.

- 2026-12-02: Layer B permissions design (docs only, no code): docs/VERSION_ACCESS_DESIGN.md + notes in PERMISSIONS_DESIGN and SPEC. Open viewing; system owners (`owners`) open versions from templates and manage them; version managers manage only members and per-field `responsible`/`approvers` lists; position restriction set in the template; no "release manager"; catalog 20 to 17. Not built; build is a separate session.

- 2026-12-01: Fix: re-rendering a view (permissions, settings, version form, etc.) no longer jumps the page to the top; `dom.mount` restores the window scroll. Not browser-tested.

- 2026-12-01: Save button now lives in the top header (compact bar anchored after the breadcrumb via CSS anchor positioning, shown only when there are unsaved changes) in version form, structure editor, settings and permissions. Tests pass; not browser-tested.

- 2026-12-01: Permissions built (SPEC §5.2א): roles/positions/20 objects, system+version membership, join requests, pending/provisioned users, admin tab, filtered lists, per-control gating; single enforcement in a storage authorizer (`requiredObjects`, portable to a server). Bootstrap is an Initialize button (not install settings). "מוצר"→"מערכת". Go + security review closed.

- 2026-12-01: Permissions design (docs only, no code): positions vs roles vs 20 permission objects, role/position mapping managed by a permissions admin, membership per system (ex-"product") or version with downward inheritance, join requests, `enforcement` switch off by default. Added SPEC §5.2א + acceptance 16-23, DATA_MODEL §10, docs/PERMISSIONS_DESIGN.md. "Product" to be renamed "system" in UI/docs at build time. Not built; build is a separate session.

- 2026-12-01: Embedded screens: display-only `embed` field (URL in item.def.config, per version) + per-version "מסכים מקושרים" side panel (`linkedScreens`, scr_ ids, hidden not deleted), full screen + open in new window; shared URL guard now rejects user:pass@ everywhere. Go, 704 tests; not browser-tested.

- 2026-12-01: Dynamic list fields: 8 `list_*` types where the filler adds/edits/removes rows (each row its own element, so parallel adds don't conflict), "no content" rule, CSV/print, my-tasks rows. SPEC §5.3א. Go, 613 tests; not browser-tested.

- 2026-11-30: Refresh-safe navigation: current view + params kept in the URL hash (push on user nav, replace on startup/fallback), back/forward honor the unsaved-changes guard, invalid route -> dashboard + toast. SPEC §5.6 updated. Not yet tried in real Chrome on file://.

- 2026-11-30: Settings: roles and products are now tables; roles can be deleted (confirm; blocked while used by users, templates or active versions; archive/hidden items not scanned). Spec updated (SPEC §4, DATA_MODEL §3).

- 2026-11-30: Design + process-builder round: token design system with light/dark theme, KPI tiles, stage stepper, new field widgets, and an outline/canvas/inspector builder (drag between stages, duplicate, preview, save bar). No new field types (owner); add-field only at stage end. Review fix: inspector reloads or warns when the selected field changed underneath it.

- 2026-11-30: Restyled to Azure DevOps look (CSS only): right-side nav (RTL), ADO tokens, flat grid/pills/cards/dialogs/message bars. Checked in Chrome via local server + OPFS folder; registration and dashboard render, no errors.

- 2026-11-30: Tracker built (SPEC §10 steps 1-7): save/merge logic, users/settings, template builder, version form with conflicts/history/enforcement/pull-from-template, dashboard, my tasks, archive, print + CSV. Classic scripts in js/ (file:// blocks ES modules). Node tests only, not yet run in Chrome.
- 2026-11-30: Full tracker spec: one JSON per version with field-level rev + verify-after-write (replaces per-user-file design), UI form builder, field-type catalog, per-template/per-version enforcement rules, 3 default templates.
- 2026-11-29: Phase 0 feasibility probe built (probe/probe.html, probe.js, plus probe-lib.js and node tests beyond the spec's two files for testable pure logic). Not yet run in Chrome or on M:.
