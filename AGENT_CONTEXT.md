# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, tens of active versions, up to ~10 editors per version. JSON files written via File System Access API, no server. Spec: `SPEC.md` + `docs/DATA_MODEL.md`, `docs/FIELD_TYPES.md`, `docs/DEFAULT_TEMPLATES.md`. Layout: `PROJECT_MAP.md`. Not a git repo.

## Current State
All 7 SPEC §10 steps are built (2026-11-30): `js/core` (storage, merge, session), `js/model` (pure logic), `js/ui` (views), `css/`. Design + process-builder round done (2026-11-30). `node tests/run.js` passes 525 tests (logic + fake-DOM UI harness). Verify: Go. Never opened in a real Chrome on M:. Large-tier reviews beyond review-code were not run (usage cap). 17 field types; none added by owner's decision.

## Standing Facts
- One JSON file per version; field-level optimistic concurrency (`rev` per element) + verify-after-write. Owner accepted the sub-second race risk.
- Nothing is deleted: removing a stage/field (or a select option / checklist entry) sets `hidden: true`. Exception: a role can be deleted (`deleteRole`), blocked while in use; archive, hidden items and hidden users are not scanned; deleted ids are not re-added.
- A field's parent stage is `item.def.stageId` (moves are def edits; `paths.setAt` relocates the item on merge).
- CSS: colors only from tokens in `css/app.css` (light/dark via `data-theme`, `vt.theme` in localStorage). One builder (`structureEditor.js`) serves templates and the version structure tab.
- Everyone may edit templates and version structure; approvals are limited by role (client-side, trust-based).
- Self-registration stores name + national ID + roles in `config/users.json` (owner's decision); UI masks the ID, version files store only user id + name.
- Enforcement is set per template and overridable per version.
- Pick a subfolder of M:, not the drive root.
- Scripts are classic (no ES modules, file://); each sets `window.VT.<name>` with a `module.exports` guard. Script order in `tracker.html` matters; `tests/helpers/uiHarness.js` loads that exact list.
- UI builds DOM only via `VT.dom.h` (no innerHTML). Views register with `VT.ui.registerView`.
- Start flow: folder gate -> identity -> opens the view in `location.hash` (`VT.ui.routeHash` parse/format in `router.js`), else dashboard. User nav pushes history, startup/fallback replaces. Invalid route -> dashboard + toast.

## Last Changes
- 2026-11-30: Refresh-safe navigation via URL hash; spec §5.6 updated; Go, 525 tests.
- 2026-11-30: Settings roles/products tables + role delete with in-use guard; spec updated; Go, 507 tests.
- 2026-11-30: Design system, KPI tiles, stage stepper, field widgets, process builder (fieldEditor/stageEditor removed); Go, 500 tests.
- 2026-11-30: Full tracker built (waves 1-3), verified Go at logic and fake-DOM UI level.
- 2026-11-30: Full spec written (SPEC.md rewritten + docs/DATA_MODEL, FIELD_TYPES, DEFAULT_TEMPLATES).

## Next Steps
1. First real run in Chrome from M:: folder picker + permission re-grant, registration, create template/version, two-user conflict, CSV download (BOM in Excel), print, beforeunload.
2. Run large-tier reviews (review-security, review-code, review-failures) on js/.
3. Dashboard uses its own `downloadText(text, name)`; switch to `VT.ui.download.downloadText(name, text)` (opposite arg order) and update test stubs.
4. `versionForm.refreshOnce` ignores a non-ok re-read; warn once if the open file became corrupt/missing.
5. Approval/go-no-go buttons stay enabled for users without the role (refused on click); consider disabling.
6. Minor: planned-release change doesn't recompute dueDate; archive 'changed' leaves a stale copy until next sweep; checklist CSV lists hidden entries.
7. Builder move ops renumber all siblings' `order` (wider conflict surface than needed).
8. Check the builder (drag & drop, dark theme) visually in real Chrome.
9. Hash routing limits: untested on real file://; Back after a declined leave leaves history off by one; a version opened from My Tasks restores under the Dashboard tab after F5; a view failing mid-render doesn't write its hash.
