# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, up to ~10 editors per version. JSON files via File System Access API, no server. Spec: `SPEC.md` + `docs/`. Layout: `PROJECT_MAP.md`. Repo: github.com/AviMiler/sdlc-workflow-manager (main).

## Current State
All SPEC §10 steps built, plus list fields, embedded screens, Layer A permissions, "פרטי גירסה" group, template stage/field delete, and (2026-12-04) the version-team model replacing Layer B (SPEC §5.2ב, DATA_MODEL §11, docs/VERSION_TEAM_DESIGN.md). The 2026-12-07 spec batch (embed removal, drawer UX, link button, read-only as data, tags combo, manager grants, UI pass) is built. `node tests/run.js`: 1418 pass. Verify: Go; review-code and review-security: 0 blocking. Owner ran it in real Chrome from the network drive (2026-12-08): works. Draft B closed 2026-12-08: no device id (identity = ת"ז + localStorage, impersonation accepted).

## Standing Facts
- One JSON file per version; element-level optimistic concurrency (`rev`) + verify-after-write.
- `stg_vdetails` (`def.kind: 'details'`) is the fixed first field group of every version/template; detect by kind, never position.
- Nothing is deleted (`hidden: true`, incl. team entries). Exceptions: roles (`deleteRole`, blocked in use); template stages/fields (`template.edit`, never versions or `stg_vdetails`).
- Field parent stage = `item.def.stageId`. List rows = `item.value.entries.<row_id>`. Side lists = top-level `sideLists.<lst_id>` (informational, never in state calc; `member-or-manager` tier on the stored team). `js/core/urls.js` is the only http/https guard.
- Permissions: the ONLY enforcement point is the storage authorizer (`authorize.js` -> `permissionsRequired*.js`, tiers in `versionAccess.js` over `js/core/team.js`); UI only hides. No `permissions.json` or `enforcement: off` => open (UI then does not lock unstaffed fields; approve/vote via `applyDecision` still check). Catalog = 16 objects. Identity = localStorage id (weak by design). Manager grants (`settings.versionManagerGrants`, global) add version.* objects to managers of that version in `PERM.can`.
- Version team: each non-display field has `item.access.performers` = "all" or positions (mandatory); version `team` = `team:<position>:<user>` elements. NO bypass for managers/owners/`scope.all`; unstaffed or damaged performers lock the field for everyone. Approval `def.config.approvalMode` any|all; "all" approvals and go/no-go are per position (`value.entries.<positionId>`, survive replacing a person, new position resets), never "all"/na/noContent. Team writes: manager tier + active holder + a version position; performers edits need `version.structure.edit` (`template.edit` in templates); `createVersion` keeps `def` equal to the template. Reserved words are not position ids. Viewing open; only system owners open versions; no join requests.
- Version/template files are schemaVersion 3; NO old-schema handling (never deployed; owner 2026-12-04); v4+ = newer = read-only. Settings/users are v2 after Initialize.
- Save buttons carry `VT.ui.shortcuts.saveAttrs()` (`data-shortcut="save"`) so Ctrl+S finds them; a new save bar must add it. No sample templates in the UI (owner 2026-12-08). Setup tours find controls by `data-tour` names (test checks every tour target is tagged); renaming or removing a tagged control breaks the tour. docs/IMPROVEMENTS.md: only the setup guide and Ctrl+S were wanted; everything else there is not needed (owner 2026-12-08).
- Classic scripts (file://), `window.VT.<name>` + `module.exports`; order in `tracker.html` = `tests/helpers/uiHarness.js`. DOM only via `VT.dom.h`. Version view takes a `tab` route param.

## Last Changes
- 2026-12-08: owner marked Next Steps 3 (team UI gaps) not needed.
- 2026-12-08: owner marked all Next Steps 2 (team security follow-ups) not needed.
- 2026-12-08: owner confirmed a real-Chrome run from the network drive works (Next Steps 1 closed).
- 2026-12-08: interactive setup tour (`tour.js` engine + `setupTours.js`; `data-tour` anchors; first-run welcome); rest of docs/IMPROVEMENTS.md marked not needed by the owner; 1418 tests; full flow verified in headless Chromium.
- 2026-12-08: setup guide `#/setup` (SPEC 5.11; `setupSteps.js` model + `setupGuide.js`; dashboard card only while no version exists) and Ctrl/Cmd+S (`shortcuts.js`; buttons marked via `shortcuts.saveAttrs()`); no sample templates (owner); 1412 tests; checked in headless Chromium.
- 2026-12-08: bug fixes: CSV NA via `hasValidNA`, no NA on slotted fields, pull dialog warns on skipped, drawer re-clamps on resize, conflict values never raw JSON; 1401 tests.
- 2026-12-08: owner decisions (docs only): no device id; manager-adds-manager delegating grants accepted; linked-screen sandbox (allow-scripts+allow-same-origin) kept as is.
- 2026-12-07: general UI pass (SPEC 5.10): tokens everywhere (half-step `--sp-*`, `--fs-2xs`), one focus ring, one primary per header, pivot tabs `is-active`; `cssTokens` + `uiHeaders` tests; Go, 1396 tests.
- 2026-12-07: manager grants (`settings.versionManagerGrants`, `js/model/managerGrants.js`, Permissions tab "מנהל גירסה"; SPEC 5.2ב); Go, 1384 tests.
- 2026-12-07: tags as multi-select combo (`js/ui/multiCombo.js`; `filters.tag` '' | id | [ids]; deleted ids stay as chips); Go, 1350 tests.

## Next Steps
1. Done 2026-12-08: owner ran the tool in real Chrome from the network drive, works. Side lists still skipped review-code/security/tests (owner asked to shorten).
2. Not needed (owner 2026-12-08): team security follow-ups (nested by/at/rev in whole adds and `createVersion`; performers repoint then fill; perform/slot ignore `def.hidden`; `createVersion` skips rules/linkedScreens/meta; grants drop unknown ids; grants save bar created read-only). Only reachable by hand-edited requests/files or invisible in the UI; permissions are for preventing mistakes, not security.
3. Not needed (owner 2026-12-08): team UI gaps (dashboard shows a generic warning for a non-object team, the team tab explains it; `template-missing` wording for a newer-schema template, never happens with one shared tracker.html).
4. Delete or regenerate stale untracked `.claude/preview.html` + `preview-seed.json` (old model).
5. Layer A: nested META_KEYS in whole adds fake attribution; archive move has no age/path check; `storage.migrate` whole-file RMW; dead `isGenuineDefault` exemption.
6. Minor UI gaps: details group (limit `session.rebase` whole-add guard to `stg_vdetails`; outline row not highlighted); auto-refresh reloads iframes; dashboard search skips list rows; side-list panel read-only still disabled controls; no test for locked→open keeping typed value; no UI test that `fieldRow` hides NA on a slotted field. Hiding a `list_table` column stops counting rows only filled there: documented (FIELD_TYPES), changing it needs the owner.
7. Permissions screen: users table no horizontal scroll when narrow; tab not in URL hash; `versionForm.refreshOnce` ignores a non-ok re-read; hash routing untested on file://.
8. `embed` follow-ups: old embed items show as damaged/unstaffed in team UI and may block a stage; no authorizer test for a screens-only actor on itemDef.
