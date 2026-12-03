# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, tens of active versions, up to ~10 editors per version. JSON files written via File System Access API, no server. Spec: `SPEC.md` + `docs/DATA_MODEL.md`, `docs/FIELD_TYPES.md`, `docs/DEFAULT_TEMPLATES.md`. Layout: `PROJECT_MAP.md`. Git repo: https://github.com/AviMiler/sdlc-workflow-manager (branch main).

## Current State
All 7 SPEC §10 steps built (2026-11-30), plus list fields and embedded screens (2026-12-01), Layer A permissions (2026-12-01) and Layer B in-version permissions (2026-12-02, SPEC §5.2ב, DATA_MODEL §11, docs/VERSION_ACCESS_DESIGN.md §10): `js/core`, `js/model` (pure logic), `js/ui`, `css/`. Version-level "פרטי גירסה" field group built (2026-12-04). Template stage/field delete built (2026-12-04). `node tests/run.js` passes 1255 tests. A new folder starts clean: no roles, no templates (2026-12-03). Verify: Go; large-tier reviews closed. Never opened in a real Chrome on M:. Draft B device-id identity and one-active-version-per-system are still draft.

## Standing Facts
- One JSON file per version; field-level optimistic concurrency (`rev` per element) + verify-after-write. Owner accepted the sub-second race risk.
- `stg_vdetails` (kind `details`) is the fixed version-level field group: always first, never hidden/moved/duplicated, no stage access list; detect by `def.kind`, never by position.
- Nothing is deleted: removing a stage/field/option/entry/list row/linked screen sets `hidden: true`. Exceptions: a role can be deleted (`deleteRole`), blocked while in use; template stages/fields can be deleted for real in the template builder (deletion dirty entry `{baseRev, deleted:true}`, `template.edit`, never on versions or `stg_vdetails`).
- A field's parent stage is `item.def.stageId`. List-field rows are elements at `item.value.entries.<row_id>`. `linkedScreens` is a top-level map of the version file; damaged entries are skipped with a warning.
- `js/core/urls.js` is the single http/https guard for every user-supplied link.
- Permissions: the ONLY enforcement point is the authorizer injected into storage (`authorize.js` -> `permissionsRequired.requiredObjects`, Layer B helpers in `permissionsRequiredAccess.js`, tiers in `versionAccess.js`); UI only hides/disables. No `permissions.json` or `enforcement: off` => everything open. Identity is still a localStorage id (weak by design). Catalog is 17 objects; code owns only the catalog, roles/mappings are admin data.
- Layer B: viewing/export/archive list are open. Fill = `version.fill` AND (empty `responsible` + member, or listed by name/position); approve/vote = listed in `approvers`, EMPTY APPROVERS = NOBODY. Lists live in separate elements `stage:<id>.access` / `item:<id>.access` (not `def`); malformed list = "damaged", closed for everyone incl. `scope.all`. Version `managers` + system `owners` (settings, stays schema 2) = managers; only system owners open versions, from a template. No membership inheritance from the system. Release manager removed.
- Version + template files are schemaVersion 2; v1 is upgraded in memory on read (`schema.upgradeStructure`) and persisted only on a user save. Settings/users are v2 after Initialize.
- Only five automatic behaviours (VERSION_ACCESS_DESIGN §1.6); everything else is a manual user click.
- Scripts are classic (no ES modules, file://); each sets `window.VT.<name>` with a `module.exports` guard. Script order in `tracker.html` matters; `tests/helpers/uiHarness.js` loads that exact list.
- UI builds DOM only via `VT.dom.h` (no innerHTML). Views register with `VT.ui.registerView`.

## Last Changes
- 2026-12-04: template delete of stages/fields (merge deletion entry); Go, 1255 tests.
- 2026-12-04: "פרטי גירסה" group: stage `stg_vdetails` (`def.kind:'details'`), lazy, excluded from progress/stepper/stage state, included in gate/alerts/CSV/print; Go, 1248 tests.
- 2026-12-03: "הרשאות" screen UX redesign: 5 tabs, presentation only (new permissionsKit/Overview/Positions.js, css/permissions.css); Go, 1213 tests.
- 2026-12-03: Clean DB on new folder (no default roles/templates; role required at registration only if an active role exists); 1205 tests.
- 2026-12-02: Layer B built (owners, managers, access lists, schema v2, open viewing, "אחריות וחברים" tab); docs synced; Go, 1199 tests.
- 2026-12-02: Layer B designed in docs/VERSION_ACCESS_DESIGN.md.
- 2026-12-01: Permissions (Layer A) built; Go, 985 tests.

## Next Steps
- **Pending build (owner approved 2026-12-04, build only on explicit request):** docs/VERSION_TEAM_DESIGN.md replaces Layer B (`VERSION_ACCESS_DESIGN.md`). Large tier. Many Layer B follow-ups below (2, 3, join banner in 1) become moot once it is built.
0. Details group follow-ups: `session.rebase` whole-add guard should be limited to `stg_vdetails` (silently drops any existing-path add); builder outline row not highlighted when an existing details field is selected.
1. First real-Chrome run from M: (folder picker, registration, template/version, two-user conflict, CSV, print, RTL, builder, list widget, iframe) including Layer B: owner opens a version, picks people, access tab, join banner, enforcement on.
2. `isGenuineDefault` exemption in permissionsRequired.js is now dead + lets a byte-identical default template skip `template.create`; consider removing (4 tests). Layer B follow-ups: template access adds still validated with `E.contentOf` (stray `entries` => damaged template list); a partly-valid malformed `restrict` can be dropped whole by a manager; `createVersion` `exact()` strips `entries` on member/manager elements.
3. Layer B gaps: damaged lists show closed in UI even with enforcement off; no "at least one manager" invariant; access rows not checked against existing user/position ids; `createVersion` metadata (`by`/history) not checked.
4. Layer A follow-ups: real-Chrome run of Initialize/enforcement; nested META_KEYS in a whole add can fake attribution (display only); archive move has no age/path check; `storage.migrate` is whole-file RMW. Draft B (device identity) needs the owner.
5. Auto-refresh redraw reloads embedded iframes when someone else saves (only full screen is protected).
6. Dashboard search doesn't cover list row content; hiding a `list_table` column drops rows that only had it; conflict dialog shows raw cell JSON/ids.
7. Permissions screen UX (viewed in Chromium only): users table has no horizontal scroll on narrow windows (wrapper overflow:visible for the menu); requests decided by others show only after a tab switch; active tab not in URL hash.
8. Older js/ large-tier reviews pending; `versionForm.refreshOnce` ignores a non-ok re-read; hash routing untested on real file://.
