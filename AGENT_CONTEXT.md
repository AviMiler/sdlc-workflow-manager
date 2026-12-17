# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, up to ~10 editors per version. JSON files via File System Access API, no server. Spec: `SPEC.md` + `docs/`. Layout: `PROJECT_MAP.md`. Repo: github.com/AviMiler/sdlc-workflow-manager (main).

## Current State
All SPEC §10 steps built, plus list fields, Layer A permissions, template stage/field delete, the version-team model (SPEC §5.2ב, docs/VERSION_TEAM_DESIGN.md), the 2026-12-07 spec batch and the setup guide/tour. The 2026-12-10 UI redesign (owner-approved: side rail shell, Ctrl+K palette, new dashboard, one-stage version page; SPEC §5.7, §5.10, §5.12, criteria 36-41) is built on branch `claude/peaceful-rubin-rc3orn` (6 commits, not merged). On top of it (2026-12-12, uncommitted in the working tree): the team notebook "מחברת צוות" (side pane with in-pane save footer, docked beside the page at >=1200px) and side-list share scope (`owner`). Component library phase 1א (SPEC §5.13: library screen, environments, plan editor, template card, notebook plan tabs), 1ב (copy a plan) and phase 2 ("מידע כללי" form component + fixed "סיכום" tab) built 2026-12-17; phase 2 uncommitted. `node tests/run.js`: 1828 pass (UTC and Asia/Jerusalem). Verify: Go. Last real-Chrome run on M: (2026-12-08) predates the redesign and the notebook.

## Pending Idea (not approved, do not build)
Rest of the component library (docs/COMPONENT_LIBRARY_SCOPING.md §10): 1ג .xlsx import (waits for a sample file), TFS only after a phase-0 probe on the org network.

## Standing Facts
- One JSON file per version; element-level optimistic concurrency (`rev`) + verify-after-write.
- There is no built-in details group (removed 2026-12-12); templates define meta-like fields as ordinary fields. Field assignee is gone too: the responsible person is derived from `performers` -> team (read-only); `list_tasks` rows keep their own assignee column.
- Nothing is deleted (`hidden: true`, incl. team entries). Exceptions: roles (`deleteRole`, blocked in use); template stages/fields (`template.edit`, never versions).
- Field parent stage = `item.def.stageId`. List rows = `item.value.entries.<row_id>`. Side lists = top-level `sideLists.<lst_id>` (informational, never in state calc). `js/core/urls.js` is the only http/https guard.
- Permissions: the ONLY enforcement point is the storage authorizer (`authorize.js` -> `permissionsRequired*.js`, tiers in `versionAccess.js` over `js/core/team.js`); UI only hides. No `permissions.json` or `enforcement: off` => open, except the component lock (released/cancelled versions refuse `component:`/`cmp:` paths always). Catalog = 17 objects; `components.manage` is implied by `permissions.manage` (`permissions.IMPLIED`). Identity = localStorage id (weak by design).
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
- Component library: kinds are code (`componentKinds.js`), components are files in `components/` (read via `VT.ui.componentLibrary`, never throws). Version/template list = map of elements `components.<cmp>`; records = `componentData.<cmp>.records.<rec>`. Notebook component tabs come from `notebookComponents.build` (its `key` joins the drawer rebuild key). Archive copies carry `componentSnapshot`; every archive comparison strips it. Kind `form`: extra fields = library elements `field:<fld>`; version values at `cmp:<c>.field:<f>` (scalar `{data}`) and `.entries.<row>` (list rows); base fields have fixed ids (`componentForm.BASE`). The notebook's first tab is the computed "סיכום" (`componentSummary`), never stored.

## Next Steps
1. Not needed (owner 2026-12-08): team security follow-ups, nested META_KEYS attribution, archive move age/path check, `storage.migrate` RMW.
2. Kept as is (owner): `session.rebase` whole-add guard; hiding a `list_table` column stops counting rows only filled there.
3. Future (owner 2026-12-15, only once a real server exists; today the system is static files on M: with no server): add an MCP server to the system. First use: an AI agent gets a plain-language explanation and builds a matching template (schemaVersion 3, validated against the template schema). Not started; no scope decided yet.
4. Component library: check 1א/1ב/phase 2 in real Chrome on M: (library, editors incl. form, plan tab, general-info tab, summary, full screen, print).
5. 1ג .xlsx import waits for an Excel sample from the owner; TFS waits for the phase-0 probe.
