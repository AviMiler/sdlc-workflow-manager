# CHANGELOG

- 2026-11-30: Refresh-safe navigation: current view + params kept in the URL hash (push on user nav, replace on startup/fallback), back/forward honor the unsaved-changes guard, invalid route -> dashboard + toast. SPEC §5.6 updated. Not yet tried in real Chrome on file://.

- 2026-11-30: Settings: roles and products are now tables; roles can be deleted (confirm; blocked while used by users, templates or active versions; archive/hidden items not scanned). Spec updated (SPEC §4, DATA_MODEL §3).

- 2026-11-30: Design + process-builder round: token design system with light/dark theme, KPI tiles, stage stepper, new field widgets, and an outline/canvas/inspector builder (drag between stages, duplicate, preview, save bar). No new field types (owner); add-field only at stage end. Review fix: inspector reloads or warns when the selected field changed underneath it.

- 2026-11-30: Restyled to Azure DevOps look (CSS only): right-side nav (RTL), ADO tokens, flat grid/pills/cards/dialogs/message bars. Checked in Chrome via local server + OPFS folder; registration and dashboard render, no errors.

- 2026-11-30: Tracker built (SPEC §10 steps 1-7): save/merge logic, users/settings, template builder, version form with conflicts/history/enforcement/pull-from-template, dashboard, my tasks, archive, print + CSV. Classic scripts in js/ (file:// blocks ES modules). Node tests only, not yet run in Chrome.
- 2026-11-30: Full tracker spec: one JSON per version with field-level rev + verify-after-write (replaces per-user-file design), UI form builder, field-type catalog, per-template/per-version enforcement rules, 3 default templates.
- 2026-11-29: Phase 0 feasibility probe built (probe/probe.html, probe.js, plus probe-lib.js and node tests beyond the spec's two files for testable pure logic). Not yet run in Chrome or on M:.
