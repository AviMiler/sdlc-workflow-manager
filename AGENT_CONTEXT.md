# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, up to ~10 editors per version. JSON files via File System Access API, no server. Spec: `SPEC.md` + `docs/`. Layout: `PROJECT_MAP.md`. Repo: github.com/AviMiler/sdlc-workflow-manager (main).

## Current State
All SPEC §10 steps built, plus list fields, Layer A permissions, template stage/field delete, the version-team model (SPEC §5.2ב, docs/VERSION_TEAM_DESIGN.md), the 2026-12-07 spec batch and the setup guide/tour. The 2026-12-10 UI redesign (owner-approved: side rail shell, Ctrl+K palette, new dashboard, one-stage version page; SPEC §5.7, §5.10, §5.12, criteria 36-41) is built on branch `claude/peaceful-rubin-rc3orn` (6 commits, not merged). On top of it (2026-12-12, uncommitted in the working tree): the team notebook "מחברת צוות" (side pane with in-pane save footer, docked beside the page at >=1200px) and side-list share scope (`owner`). `node tests/run.js`: 1631 pass. Verify: Go. Last real-Chrome run on M: (2026-12-08) predates the redesign and the notebook.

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

- Risk rule per system: `settings.products[i].riskRule` {blocked,soon,soonDays 0-60}, optional, default {true,true,7}; invalid/missing = whole default. 'השבוע' view, soon KPI, timeline stay at 7 days.
- Layout: `.sheet-host` is the only scroller (`--sheet-h`); window scroll is not used; use `VT.dom.keepScroll` / `scrollHostToTop`. Not yet checked in real Chrome (short screens, <900px, print, notebook docking).

## Last Changes
- 2026-12-14 (branch `fix/qa-39-40-status`, not merged): QA 39+40. No manual status: `meta.status` is a lifecycle (`compute.lifecycleOf`; old planning/development/testing/ready = active; written value `ACTIVE_VALUE`='planning'); release/hold/resume/cancel live in the version page "⋯" menu (`versionForm.changeLifecycle` -> `versionDetailsDrawer.requestStatus`), drawer has no status. Dashboard filter status = active/on_hold + `stage` filter; KPI testing gone; risk `soon` = `lastStageDone` false. My tasks: `myTasks` opts `scope`/`product`, prefs `vt.myTasksPrefs` (`dashboard.loadTaskPrefs`), rail count follows saved scope. SPEC 5.4/5.7 + criteria 43-44. 1688 tests.
- 2026-12-14: QA report + owner decisions (`docs/QA_DECISIONS_2026-12-14.md`); merged fixes 1-2, 4, 6-32 (except 3, 5, 33), builder auto-apply, tour typing, 34/54/55 (buttons now 'שמירה'). Not yet done: 36, 38-53 except 39/40 (done on `fix/qa-39-40-status`). 1680 tests.
- 2026-12-12: "מחברת צוות" pane (renamed, docked side pane, tabs "רשימות"/"מסכים", no counters, footer shows only the notebook's own pending items; "שמור" = whole-session save, "ביטול" drops notebook items only) + side-list scope: optional `owner` on a list (create-only, must equal the saving actor, immutable); personal lists hidden from others and out of print/CSV/my tasks. Linked screens stay shared and inside the pane (an interim plan to move them to a separate panel was reverted by the owner). Extra: list link cell one line, team/structure tab overflow (container queries), `.sheet-host` is a container. 1624 tests.
- 2026-12-10: UI redesign built (rail shell + Ctrl+K palette, dashboard with timeline/health/views, one-stage version page, team tab, other screens); SPEC updated; 1574 tests.
- 2026-12-08: dashboard free-text search covers list-field rows; `embed` follow-ups closed.
- 2026-12-08: small UI gaps closed (outline highlight, iframes kept on redraw, permissions tab in hash, re-read banner).
- 2026-12-08: dashboard alert "צוות פגום" (`teamDamaged`); owner marked team security follow-ups not needed.

## Next Steps
1. Owner to try the redesign in real Chrome on M: (branch not merged; shell, dashboard timeline, one-stage form, palette) and the new notebook pane (docked at >=1200px vs overlay, footer save/cancel, personal lists across two users).
1a. Pending owner confirmation: the "הצג מוסתרות (N)" toggle keeps its count (the only counter left in the pane).
2. Follow-up tests: palette empty state and Enter with no results; direct tests for `versionSaveBar`.
3. Tour revealer: the case where the target is in a locked (non-revealable) stage/field.
4. Not needed (owner 2026-12-08): team security follow-ups, nested META_KEYS attribution, archive move age/path check, `storage.migrate` RMW.
5. Kept as is (owner): `session.rebase` whole-add guard; hiding a `list_table` column stops counting rows only filled there.
