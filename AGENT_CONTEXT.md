# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, up to ~10 editors per version. JSON files via File System Access API, no server. Spec: `SPEC.md` + `docs/`. Layout: `PROJECT_MAP.md`. Repo: github.com/AviMiler/sdlc-workflow-manager (main).

## Current State
All SPEC §10 steps built, plus list fields, embedded screens, Layer A permissions, "פרטי גירסה" group, template stage/field delete, and (2026-12-04) the version-team model replacing Layer B (SPEC §5.2ב, DATA_MODEL §11, docs/VERSION_TEAM_DESIGN.md). The 2026-12-07 spec batch (embed removal, drawer UX, link button, read-only as data, tags combo, manager grants, UI pass) is built. `node tests/run.js`: 1431 pass. Verify: Go; review-code and review-security: 0 blocking. Owner ran it in real Chrome from the network drive (2026-12-08): works. Draft B closed 2026-12-08: no device id (identity = ת"ז + localStorage, impersonation accepted).

## Standing Facts
- One JSON file per version; element-level optimistic concurrency (`rev`) + verify-after-write.
- `stg_vdetails` (`def.kind: 'details'`) is the fixed first field group of every version/template; detect by kind, never position.
- Nothing is deleted (`hidden: true`, incl. team entries). Exceptions: roles (`deleteRole`, blocked in use); template stages/fields (`template.edit`, never versions or `stg_vdetails`).
- Field parent stage = `item.def.stageId`. List rows = `item.value.entries.<row_id>`. Side lists = top-level `sideLists.<lst_id>` (informational, never in state calc; `member-or-manager` tier on the stored team). `js/core/urls.js` is the only http/https guard.
- Permissions: the ONLY enforcement point is the storage authorizer (`authorize.js` -> `permissionsRequired*.js`, tiers in `versionAccess.js` over `js/core/team.js`); UI only hides. No `permissions.json` or `enforcement: off` => open (UI then does not lock unstaffed fields; approve/vote via `applyDecision` still check). Catalog = 16 objects. Identity = localStorage id (weak by design). Manager grants (`settings.versionManagerGrants`, global) add version.* objects to managers of that version in `PERM.can`.
- Version team: each non-display field has `item.access.performers` = "all" or positions (mandatory); version `team` = `team:<position>:<user>` elements. NO bypass for managers/owners/`scope.all`; unstaffed or damaged performers lock the field for everyone. Approval `def.config.approvalMode` any|all; "all" approvals and go/no-go are per position (`value.entries.<positionId>`, survive replacing a person, new position resets), never "all"/na/noContent. Team writes: manager tier + active holder + a version position; performers edits need `version.structure.edit` (`template.edit` in templates); `createVersion` keeps `def` equal to the template. Reserved words are not position ids. Viewing open; only system owners open versions; no join requests.
- Version/template files are schemaVersion 3; NO old-schema handling (never deployed; owner 2026-12-04); v4+ = newer = read-only. Settings/users are v2 after Initialize.
- Save buttons carry `VT.ui.shortcuts.saveAttrs()` (`data-shortcut="save"`) so Ctrl+S finds them; a new save bar must add it. No sample templates in the UI (owner 2026-12-08). Setup tours find controls by `data-tour` names (test checks every tour target is tagged); renaming or removing a tagged control breaks the tour. docs/IMPROVEMENTS.md: only the setup guide and Ctrl+S were wanted; everything else there is not needed (owner 2026-12-08).
- Classic scripts (file://), `window.VT.<name>` + `module.exports`; order in `tracker.html` = `tests/helpers/uiHarness.js`. DOM only via `VT.dom.h`. Version view takes a `tab` route param, permissions a `tab` param kept via `ctx.setRouteParams`. The version view keeps its drawer across redraws: a new drawer input must be added to the rebuild key in `versionForm.draw`.

## Last Changes
- 2026-12-08: dashboard free-text search covers list-field rows (FIELD_TYPES, SPEC 5.7); `embed` follow-ups closed (owner: tool not used before 2026-12-07); 1431 tests.
- 2026-12-08: small UI gaps closed (outline highlight, iframes kept on redraw, read-only side lists as data, permissions tab in hash, re-read banner, users table scroll); Go, 1431 tests.
- 2026-12-08: dashboard alert "צוות פגום" (`teamDamaged`; SPEC 5.7, owner); 1420 tests.
- 2026-12-08: owner marked team security follow-ups not needed; confirmed a real-Chrome run from M: works.
- 2026-12-08: interactive setup tour (`tour.js` + `setupTours.js`; `data-tour` anchors); rest of docs/IMPROVEMENTS.md not needed (owner).

## Next Steps
0. 2026-12-08: owner checked today's changes on M: in Chrome (team-damaged alert, list-row search, iframes kept on refresh, users table scroll, permissions tab after F5): all work.
1. Not needed (owner 2026-12-08): team security follow-ups (nested by/at/rev, performers repoint, `createVersion` skipping rules/linkedScreens/meta, grants edge cases), nested META_KEYS attribution, archive move age/path check, `storage.migrate` RMW, `template-missing` wording. Permissions prevent mistakes, not attacks. Side lists skipped review-code/security/tests (owner asked to shorten).
2. Done 2026-12-08: outline highlight for "פרטי גירסה", iframes kept on redraw, read-only side lists as data, locked->open and slotted-NA tests, users table scroll, permissions tab in hash (`#/permissions?tab=<id>`), non-ok re-read banner, screens-only authorizer test; hash routing on file:// works (owner on M:).
3. Done 2026-12-08: dashboard search over list-field rows (not side lists). Closed: old `embed` items (tool never used before 2026-12-07, owner).
4. Kept as is (owner 2026-12-08): `session.rebase` whole-add guard not limited to `stg_vdetails`; hiding a `list_table` column stops counting rows only filled there (FIELD_TYPES). No open items.
