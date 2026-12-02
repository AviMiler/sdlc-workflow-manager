# AGENT_CONTEXT

## Project
Version Tracker: static `tracker.html` (Chrome only) on shared drive M:, ~200 users, tens of active versions, up to ~10 editors per version. JSON files written via File System Access API, no server. Spec: `SPEC.md` + `docs/DATA_MODEL.md`, `docs/FIELD_TYPES.md`, `docs/DEFAULT_TEMPLATES.md`. Layout: `PROJECT_MAP.md`. Git repo: https://github.com/AviMiler/sdlc-workflow-manager (branch main, pushed).

## Current State
All 7 SPEC §10 steps built (2026-11-30), plus dynamic list fields and embedded/linked screens (2026-12-01): `js/core`, `js/model` (pure logic), `js/ui` (views), `css/`. 26 field types (15 data, 3 display-only incl. `embed`, 8 `list_*`). Permissions built (2026-12-01): SPEC §5.2א, DATA_MODEL §10, `docs/PERMISSIONS_DESIGN.md`. `node tests/run.js` passes 985 tests (logic + fake-DOM UI). Verify: Go; security review blocking findings closed. Never opened in a real Chrome on M:. Draft B device-id identity and one-active-version-per-system are still draft.

## Standing Facts
- One JSON file per version; field-level optimistic concurrency (`rev` per element) + verify-after-write. Owner accepted the sub-second race risk.
- Nothing is deleted: removing a stage/field/option/entry/list row/linked screen sets `hidden: true`. Exception: a role can be deleted (`deleteRole`), blocked while in use; deleted ids are not re-added.
- A field's parent stage is `item.def.stageId` (moves are def edits; `paths.setAt` relocates the item on merge).
- List-field rows are elements at `item.value.entries.<row_id>` (own rev/history, `hidden`, `order`); `value.noContent` is valid only with no counted rows.
- `linkedScreens` is a top-level map of the version file (`scr_`+8 base36, element per screen, not in templates); `embed` is display-only, its URL lives in `item.def.config.url`. Damaged entries are skipped with a visible warning.
- `js/core/urls.js` is the single http/https guard for every user-supplied link (rejects `user:pass@`); link fields keep drive paths but make them non-clickable.
- CSS: colors only from tokens in `css/app.css` (light/dark via `data-theme`). One builder (`structureEditor.js`) serves templates and the version structure tab.
- Permissions: the ONLY enforcement point is the authorizer injected into storage (`js/model/authorize.js` -> `permissionsRequired.requiredObjects/requiredForDocument`); UI (`VT.ui.access`) only hides/disables. Exemptions are recognised by path/content shape, never caller flags. No `permissions.json` or `enforcement: off` => everything open, as before. Identity is still a localStorage id (weak by design).
- Settings/users are schemaVersion 2 after Initialize (Permissions tab): `positions` replaces `roles` (settings keeps a frozen legacy `roles` mirror); read either key via `U.positionsOf` / `SET.positionsOf`.
- Permissions decisions (2026-12-01): the code owns only the object catalog; roles, object-to-role, role-to-position are admin-managed data. Role is global, membership (system/version, inherited downward) filters where it applies. `ownerRole` stays a label (only approval/gonogo check position). Templates stay global. Seed role is named "מנהל הרשאות" (not "מנהל מערכת": "מערכת" will mean ex-"product").
- Self-registration stores name + national ID + roles in `config/users.json` (owner's decision); UI masks the ID, version files store only user id + name.
- Enforcement is set per template and overridable per version.
- Pick a subfolder of M:, not the drive root.
- Scripts are classic (no ES modules, file://); each sets `window.VT.<name>` with a `module.exports` guard. Script order in `tracker.html` matters; `tests/helpers/uiHarness.js` loads that exact list.
- UI builds DOM only via `VT.dom.h` (no innerHTML). Views register with `VT.ui.registerView`.
- Start flow: folder gate -> identity -> view from `location.hash`, else dashboard; invalid route -> dashboard + toast.

## Last Changes
- 2026-12-01: Permissions built (authorizer in storage, admin tab, memberships, requests, gating, "מערכת" rename); Go, 985 tests.
- 2026-12-01: Permissions design written into SPEC §5.2א, DATA_MODEL §10, docs/PERMISSIONS_DESIGN.md.
- 2026-12-02: Layer B (in-version permissions) designed in docs/VERSION_ACCESS_DESIGN.md, ready to build in a separate session; PERMISSIONS_DESIGN body still has stale viewing text overridden by its top note; build step 7 cleans SPEC/DATA_MODEL.
- 2026-12-01: Embedded screens (`embed` field + "מסכים מקושרים" panel) + URL guard rejecting credentials; spec updated; Go, 704 tests.
- 2026-12-01: Dynamic list fields (8 `list_*` types); spec §5.3א; Go, 613 tests.
- 2026-11-30: Refresh-safe navigation via URL hash; spec §5.6 updated; Go, 525 tests.

## Next Steps
1. First real run in Chrome from M:: folder picker, registration, template/version, two-user conflict, CSV in Excel, print, RTL; builder drag & drop + dark theme; the list widget; iframe, full screen and the screens panel (does the org's Azure DevOps allow framing?).
2. Permissions follow-ups: real-Chrome run of Initialize/enforcement; nested META_KEYS in a whole add can fake attribution (display only); archive move has no age/path check; `storage.migrate` is a whole-file RMW (Initialize only). Draft B (device identity, one active version per system) still needs the owner.
3. Auto-refresh redraw reloads embedded iframes when someone else saves (only full screen is protected).
4. Dashboard free-text search over list row content is not implemented.
5. Hiding a `list_table` column makes rows that only had that column stop counting; conflict dialog shows raw cell JSON/ids; non-object whole-map `linkedScreens` shows no banner.
6. Run remaining large-tier reviews on older js/; `versionForm.refreshOnce` ignores a non-ok re-read; dashboard has its own `downloadText` (opposite arg order to `VT.ui.download`).
7. With enforcement off, approval/go-no-go buttons stay enabled without the role (refused on click); builder move ops renumber all siblings' `order`; planned-release change doesn't recompute dueDate.
8. Hash routing limits: untested on real file://; Back after a declined leave is off by one; a version opened from My Tasks restores under Dashboard after F5.
