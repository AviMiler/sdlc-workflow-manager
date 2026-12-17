# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, up to ~10 editors per version. JSON files via File System Access API, no server. Spec: `SPEC.md` + `docs/`. Layout: `PROJECT_MAP.md`. Repo: github.com/AviMiler/sdlc-workflow-manager (main).

## Current State
All SPEC §10 steps built, plus list fields, Layer A permissions, template stage/field delete, the version-team model (SPEC §5.2ב, docs/VERSION_TEAM_DESIGN.md), the 2026-12-07 spec batch and the setup guide/tour. The 2026-12-10 UI redesign (owner-approved: side rail shell, Ctrl+K palette, new dashboard, one-stage version page; SPEC §5.7, §5.10, §5.12, criteria 36-41) is built on branch `claude/peaceful-rubin-rc3orn` (6 commits, not merged). On top of it (2026-12-12, uncommitted in the working tree): the team notebook "מחברת צוות" (side pane with in-pane save footer, docked beside the page at >=1200px) and side-list share scope (`owner`). `node tests/run.js`: 1755 pass (UTC and Asia/Jerusalem). Verify: Go. Last real-Chrome run on M: (2026-12-08) predates the redesign and the notebook.

## Pending Idea (not approved, do not build)
Feature D generalised (2026-12-17) into a component library ("ספריית רכיבים"): reusable components defined once (new permission `components.manage`), chosen in the template, shown as tabs in the notebook pane. Scoping: docs/COMPONENT_LIBRARY_SCOPING.md (owner answers §3.2, phases §10, open questions §12). Milestones dropped; "plan" = deployment plan. MVP = deployment plan (1א infra + plan, 1ב copy from previous version, 1ג .xlsx import). TFS (one Feature tree, write-back) only after a phase-0 probe on the org network. Open: מ4, מ9, מ14, מ15, מ21-מ24.

## Standing Facts
- One JSON file per version; element-level optimistic concurrency (`rev`) + verify-after-write.
- There is no built-in details group (removed 2026-12-12); templates define meta-like fields as ordinary fields. Field assignee is gone too: the responsible person is derived from `performers` -> team (read-only); `list_tasks` rows keep their own assignee column.
- Nothing is deleted (`hidden: true`, incl. team entries). Exceptions: roles (`deleteRole`, blocked in use); template stages/fields (`template.edit`, never versions).
- Field parent stage = `item.def.stageId`. List rows = `item.value.entries.<row_id>`. Side lists = top-level `sideLists.<lst_id>` (informational, never in state calc). `js/core/urls.js` is the only http/https guard.
- Permissions: the ONLY enforcement point is the storage authorizer (`authorize.js` -> `permissionsRequired*.js`, tiers in `versionAccess.js` over `js/core/team.js`); UI only hides. No `permissions.json` or `enforcement: off` => open. Catalog = 16 objects. Identity = localStorage id (weak by design).
- Version team: each non-display field has `item.access.performers` = "all" or positions (mandatory); version `team` = `team:<position>:<user>`. NO bypass for managers/owners/`scope.all`; unstaffed or damaged performers lock the field for everyone. "all" approvals and go/no-go are per position. Details: docs/VERSION_TEAM_DESIGN.md.
- Version/template files are schemaVersion 3; NO old-schema handling (owner 2026-12-04); v4+ = read-only.
- Save buttons carry `VT.ui.shortcuts.saveAttrs()` (`data-shortcut="save"`) so Ctrl+S finds them; a new save bar must add it. Setup tours find controls by `data-tour` names (a test checks every target is tagged; `#topbar` id and `.user-btn` are kept). No sample templates (owner). docs/IMPROVEMENTS.md: only setup guide and Ctrl+S were wanted.
- Classic scripts (file://), `window.VT.<name>` + `module.exports`; order in `tracker.html` = `tests/helpers/uiHarness.js`. DOM only via `VT.dom.h`.
- Notebook pane (`sideDrawer.js`): footer has NO `data-shortcut` (Ctrl+S must find the single floating bar); side-list `owner` is UI-level privacy only; screens never get `owner`.
- Version view route params: `tab` and `stage` (`stage` only written when the user picks a stage; invalid/hidden -> current stage). All stages stay in the DOM, non-current ones `hidden`; print CSS overrides it (linted). The drawer is kept across redraws: a new drawer input must be added to the rebuild key in `versionForm.draw`.
- Health (בזמן/בסיכון/באיחור/מושהה) and current stage are derived in `compute.js`, never stored. System colour = product order in settings (ninth wraps). A view that paints asynchronously (renderList-style) must return a cleanup.

- Risk rule per template: optional top-level `riskRule` element of the template file {blocked, soonRules:[{stage:'last'|template stage id, days 0-60}]} (max 10, one per stage; any rule firing = risk; a stage missing in the version is ignored; `template.edit`; never inside `rules`, never copied to a version). Versions read it live by `origin.templateId` through `VT.ui.templateRiskRules` (load once per load); missing/invalid (incl. the old {blocked,soon,soonDays}, never migrated)/hidden/deleted/unread = whole default {blocked:true, soonRules:[{last,7}]}. Old `settings.products[i].riskRule` is ignored. 'השבוע' view, soon KPI, timeline stay at 7 days.
- Layout: `.sheet-host` is the only scroller (`--sheet-h`); window scroll is not used; use `VT.dom.keepScroll` / `scrollHostToTop`. Checked in real Chrome by the owner (2026-12-17).
- Tour steps for locked content must put `data-tour` on the field row or stage panel, not an inner editor (a locked field renders no editor). `tour.setRevealer` may return `{locked:{title,text}}` (explanation bubble + skip).
- `versionSaveBar` has no 'saving'/'conflict' disabled state; double-save and conflict guarding live in the host's `onSave`.

## Last Changes
- 2026-12-17: Notebook "הצג מוסתרות" toggle lost its count (owner decision; no counters left in the pane; other panes keep theirs). Tour: a target in a locked stage/field shows an explanation bubble with a skip button (SPEC 5.11, criterion 46). Tests: archive year test is timezone-proof (fixed), direct `versionSaveBar` tests added. 1755 tests pass in UTC and Asia/Jerusalem.
- 2026-12-17: version page form tab restyled as cards on a gray band (CSS only, `--c-bg-stage`; see CHANGELOG). 1747 tests (the `archive` timezone test failed then; fixed later the same day). Not browser-tested.
- 2026-12-17: owner test of "שוש": target date is per stage (`stage.def.targetDate`, details drawer; no per-field `dueDate`/`dueOffsetDays`, old keys ignored), `compute.isStageOverdue`/`overdueStages`, N/A cue, list_table single-line rows, link hover, risk-rule row redesign, fixed-slot CSS. SPEC criterion 45. 1747 tests (the `archive` timezone test failed then; fixed later the same day). Not browser-tested.
- 2026-12-17: risk rule now has several 'release soon' rules per template, each with its own stage ('last' or a template stage) and days (SPEC §6, criterion 42; DATA_MODEL §5; `compute.stageDoneMap`); old 3-key shape not read. 1746 tests. Not browser-tested.
- 2026-12-17: risk rule per template instead of per system (SPEC §6, criterion 42; scoping in `docs/RISK_RULE_PER_TEMPLATE_SCOPING.md`): 'כלל סיכון' card in the template builder, live lookup via `origin.templateId`, settings systems card without the rule. 1734 tests. Not browser-tested.
- 2026-12-14: QA report + owner decisions (`docs/QA_DECISIONS_2026-12-14.md`); merged fixes 1-2, 4, 6-32 (except 3, 5, 33), builder auto-apply, tour typing, 34/54/55 (buttons now 'שמירה'). Merged from parallel sessions: 38, 39+40 (status = lifecycle, SPEC updated), 42-45, 51-53. All QA items (36-55 except 41) merged; none browser-tested. 1721 tests. 1706 tests.
- 2026-12-12: "מחברת צוות" pane (renamed, docked side pane, tabs "רשימות"/"מסכים", no counters, footer shows only the notebook's own pending items; "שמור" = whole-session save, "ביטול" drops notebook items only) + side-list scope: optional `owner` on a list (create-only, must equal the saving actor, immutable); personal lists hidden from others and out of print/CSV/my tasks. Linked screens stay shared and inside the pane (an interim plan to move them to a separate panel was reverted by the owner). Extra: list link cell one line, team/structure tab overflow (container queries), `.sheet-host` is a container. 1624 tests.
- 2026-12-10: UI redesign built (rail shell + Ctrl+K palette, dashboard with timeline/health/views, one-stage version page, team tab, other screens); SPEC updated; 1574 tests.
- 2026-12-08: dashboard free-text search covers list-field rows; `embed` follow-ups closed.
- 2026-12-08: small UI gaps closed (outline highlight, iframes kept on redraw, permissions tab in hash, re-read banner).
- 2026-12-08: dashboard alert "צוות פגום" (`teamDamaged`); owner marked team security follow-ups not needed.

- 2026-12-14 (QA 50+36, branch `fix/qa-50-user-picker`): `VT.ui.userPicker` (one user, search by name/position, `.value` holds the id, options `{id,label,hint}`) replaces user selects; team tab row = `multiCombo` of free holders + "שבצו אותי" (refocused after each add). Tests find options via `H.openCombo` / `H.pickUser`. Not browser-tested.

## Next Steps
1. Not needed (owner 2026-12-08): team security follow-ups, nested META_KEYS attribution, archive move age/path check, `storage.migrate` RMW.
2. Kept as is (owner): `session.rebase` whole-add guard; hiding a `list_table` column stops counting rows only filled there.
3. Future (owner 2026-12-15, only once a real server exists; today the system is static files on M: with no server): add an MCP server to the system. First use: an AI agent gets a plain-language explanation and builds a matching template (schemaVersion 3, validated against the template schema). Not started; no scope decided yet.
4. Feature D = component library: owner answers to docs/COMPONENT_LIBRARY_SCOPING.md §12 (מ21+מ24 block MVP 1א, מ22 blocks 1ב, מ23 + sample Excel block 1ג); phase 0 = TFS probe on the org network.
