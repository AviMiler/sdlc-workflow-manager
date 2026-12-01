# PROJECT_MAP

Version Tracker: single-HTML dashboard + dynamic version forms on shared drive M:, JSON files via File System Access API. Spec: `SPEC.md`. All 7 SPEC §10 steps built (logic, UI, CSS); verified by node tests only, not yet browser-tested. Classic scripts (no ES modules, because of file://); each module is an IIFE setting `window.VT.<name>` and `module.exports` for node. Run tests: `node tests/run.js`.

| Path | Purpose |
|------|---------|
| `SPEC.md` | Goal, constraints, architecture decision, functional requirements, acceptance criteria, build order. Source of truth. |
| `docs/DATA_MODEL.md` | Folder layout on M:, JSON shapes (settings, users, templates, versions), element/rev model, save + conflict algorithm, archive. |
| `docs/FIELD_TYPES.md` | Field-type catalog: common properties, config, value shape, "complete" rule per type. |
| `docs/DEFAULT_TEMPLATES.md` | Seed templates: regular release, hotfix, emergency. |
| `probe/probe.html` | Phase 0 probe page (Chrome): folder pick, read-perf test, writer/verify modes, report, cleanup. |
| `probe/probe.js` | Probe UI and File System Access logic. Writes only under `<chosen>/_probe/`. |
| `probe/probe-lib.js` | Probe pure helpers (no DOM/FS API). |
| `probe/probe-lib.test.js` | Node tests for `probe-lib.js`. |
| `tracker.html` | App entry page: loads css/ and the js/ classic scripts in dependency order. |
| `css/app.css` | Design system: tokens (palette, light + dark theme, radius, shadow, spacing, type), base typography, and shared components (buttons, inputs, seg, switch, chip, avatar, menu, empty state, save bar, progress ring/bar, cards, badges, banners, dialogs, toasts, settings tables). Shell, grid and version-form styles live in shell.css, grid.css and version.css. |
| `css/builder.css` | Process builder (template builder + version "structure" tab): toolbar, outline / canvas / sticky inspector layout, stage and field cards, type tiles, drag & drop marks, type palette, previews, template card grid. Tokens only (css/app.css). |
| `css/fields.css` | Field widgets of the version form (js/ui/fieldRenderers.js, fieldWidgets.js): big task toggle, segmented controls, toggle chips, checklist meter, decision cards, test-result tiles, link row, callouts. Colors come only from the shared tokens in app.css. |
| `css/shell.css` | App shell: line icons (inline SVG masks: UI icons and one .icon-ft-<type> per field type), top header with breadcrumb and user menu, RTL side navigation (collapses to icons on narrow widths), page header, and the folder pick and sign-in screens. |
| `css/grid.css` | Data grids and list filtering: dashboard KPI tiles, filter bar, generic filters, grid caption and legend, table rows (sticky header, hover), status chips, progress bars, stage pipeline, alert pills and the empty state inside a grid. |
| `css/print.css` | Print stylesheet: clean, always-light printable version form (no navigation, stepper or controls, one page break per stage). Dark theme tokens are screen-only (app.css), so print uses the light set. |
| `css/version.css` | Version form: header (title, status pill, key meta, progress ring, collapsible meta fields), sticky stage stepper, pivot tabs, collapsible stage cards, field rows as cards with dirty / changed-in-background marks, decision widgets and history. |
| `js/core/elements.js` | Element model: the unit of editing and conflict (rev, by, at, note, 10-entry history) and its immutable change function. |
| `js/core/ids.js` | Prefixed random identifiers (stg_, itm_, tpl_, ver_, usr_, prd_, opt_, ent_) and the 4-char file-name suffix. |
| `js/core/merge.js` | Element-level merge of a dirty map into a freshly read document: apply, conflict detection, resolutions, override notes, verification. |
| `js/core/paths.js` | Dirty-path grammar ("meta.status", "stage:<id>.def", "item:<id>.value.entries.<key>", ...) and element lookup/placement in documents; setAt/addWhole relocate an item to the stage named by its def.stageId. |
| `js/core/schema.js` | File schema handling: schemaVersion check, classification of raw file text (ok / corrupt / newer), minimal shape validation per file kind. |
| `js/core/session.js` | Editing session: holds the loaded base document, a working copy that shows pending edits, and the dirty map handed to storage.save. |
| `js/core/storage.js` | Storage layer over an injectable fs interface: classified reads, the optimistic-concurrency save algorithm (DATA_MODEL §7), directory loading with lastModified cache. |
| `js/model/archive.js` | Archive (DATA_MODEL §9): eligibility by meta.status.at, idempotent copy-verify-remove into archive/<YYYY>/, listing and restore. |
| `js/model/compute.js` | Computed state (SPEC §6): field complete/blocked/overdue, stage state, version progress and alerts, plus small date helpers. |
| `js/model/config.js` | Config bootstrap (config/settings.json, config/users.json): create-if-absent on first run, folder creation, classified loading with fatal/read-only verdicts. |
| `js/model/csv.js` | CSV export (SPEC §5.9): cell escaping with formula guard, UTF-8 BOM, per-version rows (one per field), dashboard rows. |
| `js/model/dashboard.js` | Dashboard logic (SPEC §5.7/§5.8/§5.9): row building from loaded entries with corrupt-file warnings, filter/sort/search, KPI tile counts and filters, row alerts, "my tasks", CSV rows, filter persistence, archive candidates. |
| `js/model/defaults.js` | Default templates (DEFAULT_TEMPLATES.md): regular, hotfix, emergency with deterministic ids, and install-if-absent into templates/. |
| `js/model/fieldConfig.js` | Field config editing model (FIELD_TYPES.md): per-type editor control schema, config cleaning and validation (UI renders from the schema). |
| `js/model/fieldTypes.js` | Field-type registry (FIELD_TYPES.md): per type defaults, Hebrew description (type palette), "complete", "blocked", "filled", approval role check, CSV text. Single place to add a type. |
| `js/model/identity.js` | Identity helpers (SPEC 5.1): resolve the signed-in user from users.json without the national id, Hebrew texts for registration errors, role toggling. |
| `js/model/rules.js` | Enforcement rules (SPEC §5.5): defaults/validation, release gate, status-change check, stage and field dependencies. |
| `js/model/settings.js` | Settings (config/settings.json): default document, product and role list edits (add/rename/hide; roles also `deleteRole` + `roleUsage` in-use guard), tunable parameters. |
| `js/model/structure.js` | Structure editing operations shared by the template builder and version editing: add/hide/move/duplicate/edit stages and fields, move a field to another stage, dependency candidates, field validation. |
| `js/model/templates.js` | Template/structure builders shared by templates and versions: new template/stage/field, clone, listing, reorder patches. |
| `js/model/users.js` | Users (config/users.json): Israeli national-id validation and masking, registration checks, user element construction, role edits. |
| `js/model/versionEdit.js` | Pure logic of the version form (SPEC 5.4/5.6): value-data merging, "updated by" info, history rows, stale dirty paths, new-version validation, Hebrew texts. |
| `js/model/versions.js` | Versions: template -> version copy, file naming/duplicates, status change through the release gate, approval role checks, pull-from-template, dashboard summary. |
| `js/ui/app.js` | App bootstrap and view router: folder -> fs/storage -> config + default templates -> identity -> opens the route in the URL hash (else dashboard) -> top bar tabs; owns the shared context given to every view. Writes the hash on nav (push on user nav, replace on startup/fallback), handles hashchange/back-forward with the unsaved-changes confirm, validates routes (routeProblem) and falls back to dashboard with a toast. |
| `js/ui/archiveView.js` | Archive view (SPEC 5.8): archived versions grouped by year with search, read-only open, and "restore to active". |
| `js/ui/builderCanvas.js` | Process builder canvas (center column): stage cards holding field cards (type tile, label, help, chips, disabled live preview), hover actions and "⋯" menus, "+ הוספת שדה", and field drag & drop within and across stages. |
| `js/ui/builderFieldInspector.js` | Process builder field inspector (left panel): live preview of the draft, tabs כללי / הגדרות סוג / תלויות, inline validation and Apply/Cancel; also adds a new field from a picked type. |
| `js/ui/builderInspector.js` | Process builder inspector (left, sticky): shows the field inspector, the stage inspector (title, description, owner role, stage dependencies; add or edit), or with nothing selected the process settings (host extras, enforcement rules) and summary stats. |
| `js/ui/builderKit.js` | Process builder shared bits: requirement/group texts, type label and icon tile, icon buttons, field/stage chips, and the drop-position helper used by drag & drop. |
| `js/ui/builderOutline.js` | Process builder outline (right column): numbered stage list with title, field count, state/hidden/unsaved marks; click selects and scrolls, drag reorders stages (a field dropped on a stage moves there), "+ שלב". |
| `js/ui/builderPreview.js` | Process builder previews: a field's real value editor over a throw-away item (compact and disabled on cards, live in the inspector), and the whole-process "as a filler sees it" preview; nothing is ever saved. |
| `js/ui/configEditors.js` | Per-field-type config editors: renders the controls described by VT.fieldConfig.schemaFor(type) and edits a draft config object in place; removed saved options/entries are hidden, not deleted. |
| `js/ui/conflictDialog.js` | Conflict dialogs for saveFlow: per-conflict "theirs vs mine" choice (who/when/why) and the override-note prompt. |
| `js/ui/controls.js` | Small form-control and shared component builders on top of h(): select, checkbox, text/textarea, validated number, labelled row, plus icon, segmented control, switch, chip, progress ring, dropdown menu and empty state (styles in css/app.css). |
| `js/ui/dashboard.js` | Dashboard view (SPEC 5.7/5.9): KPI tiles that filter, versions grid with a stage pipeline and alerts, filter bar, sorting, empty state, CSV export, auto-refresh, and the archive sweep on each load. |
| `js/ui/dashboardFilters.js` | Dashboard filter bar (SPEC 5.7): keyword search, product/status/type/manager/assignee pill filters, date range and a clear link, persisted in localStorage; also the shared status and type labels. |
| `js/ui/depsEditor.js` | Dependency editor (SPEC 5.5): pick the stages/fields something depends on, each as "blocks" or "warns". |
| `js/ui/dom.js` | DOM helper: h(tag, props, ...children) builds elements with text-only children (no innerHTML), svg() does the same for SVG elements, plus clear/mount. |
| `js/ui/download.js` | File download from text (Blob + temporary link), used for CSV export; kept separate so tests can replace it. |
| `js/ui/fieldRenderers.js` | Value editors of the version form: one renderer per field type from FIELD_TYPES (render(item, env) -> Node), plus approval / go-no-go decision cards. |
| `js/ui/fieldRow.js` | One field row of the version form: label, type editor, "not relevant" with reason, due date / assignee, "updated by X, Y ago", history popup, dirty / locked state. |
| `js/ui/fieldWidgets.js` | Small shared widgets of the value editors: segmented control (radio buttons), toggle chip, and a thin progress bar; each keeps its own state so editors never redraw. |
| `js/ui/folderGate.js` | Folder gate: restores the saved tool folder (one click to re-grant permission) or shows the pick screen. |
| `js/ui/format.js` | Pure display helpers (no DOM): Hebrew relative time, date-time text, readable element content, labels for dirty paths. |
| `js/ui/fs-access.js` | File System Access layer: folder picking, IndexedDB handle persistence, and an fs adapter over a DirectoryHandle. |
| `js/ui/identity.js` | Identity UI (SPEC 5.1): first-run registration or picking an existing user, userId in localStorage, switch user, edit own roles; ids masked. |
| `js/ui/modal.js` | Modal dialogs (VT.ui.modal): open() with validated buttons, plus confirm() and prompt(); resolve null on Esc/cancel. |
| `js/ui/myTasks.js` | "My tasks" view (SPEC 5.7): open fields of active versions matching my roles or naming me assignee, overdue/blocked highlighted. |
| `js/ui/pullDialog.js` | "Pull new fields from the template" dialog (SPEC 5.4): shows what the template gained and adds the chosen items. |
| `js/ui/router.js` | View registry for the tab router and tracking of editing sessions with unsaved changes (beforeunload / leave guard); `VT.ui.routeHash` formatHash/parseHash for the URL hash route (`#/<view>?k=v`). |
| `js/ui/rulesEditor.js` | Enforcement rules editor (SPEC 5.5, version/template level): release gate mode and note-on-override. |
| `js/ui/saveFlow.js` | Save flow shared by every editing screen: storage.save, conflict choices and override notes via injected dialogs, visible failures. |
| `js/ui/settings.js` | Settings tab: products and roles as tables (roles: delete with confirm and in-use block), archive-after-days and refresh seconds, saved via saveFlow. |
| `js/ui/stageStepper.js` | Stage stepper of the version form (SPEC 5.10): one numbered step per visible stage, colored by its computed state; clicking a step asks the host to show that stage. |
| `js/ui/structureEditor.js` | StructureEditor component (the process builder, SPEC §5.3): outline / canvas / inspector layout, selection and inspector drafts, edit vs preview mode, show-hidden, and the sticky save bar; used by the template builder and the version "structure" tab. |
| `js/ui/templateBuilder.js` | Templates tab (SPEC 5.3): card grid (name, version type, description, stage/field counts, rev, last updated) with "פתח בבונה" and a "⋯" menu (clone, rename, hide), a new-template card and a show-hidden switch; plus the template editor hosting the process builder with save via saveFlow. |
| `js/ui/theme.js` | Color theme (SPEC 5.10): light / dark / system choice kept in localStorage "vt.theme" and applied as data-theme on <html> as soon as this script runs. |
| `js/ui/toast.js` | Toasts (VT.ui.toast): visible, never-silent messages; errors stay until dismissed. reportError logs to console and shows the message. |
| `js/ui/topbar.js` | App shell: top header (logo, app name, breadcrumb, user avatar menu with roles / theme switch / switch-user / change-folder) and the side navigation tabs (dashboard, my tasks, templates, archive, settings); `render(ctx, viewName, params)` highlights the Archive tab for an archived version. |
| `js/ui/typePalette.js` | Field type palette of the process builder: a dialog with a search box and grouped tiles (icon, name, one-line description) from VT.fieldTypes.catalog(); resolves the picked type. |
| `js/ui/versionCreate.js` | View 'versionNew' (SPEC 5.4): choose product + template, fill the version details, check for a duplicate, create the file from the template and open it. |
| `js/ui/versionForm.js` | View 'version' (SPEC 5.4-5.6, 5.9, 5.10): loads one version file, shows header + stage stepper + stages/fields + structure tab, saves, auto-refreshes, prints and exports CSV. |
| `js/ui/versionHeader.js` | Version form header: title, status pill, progress ring, key meta line and alert badges, plus the collapsible editable meta fields (SPEC 5.4) with the status select through the release gate. |
| `js/ui/versionOptions.js` | Option lists shared by version screens: types, statuses, product / user pickers (no national ids). |
| `tests/run.js` | Test runner: loads every tests/*.test.js, runs them, prints a summary. Usage: node tests/run.js [filter] |
| `tests/helpers/harness.js` | Minimal dependency-free test harness: test(name, fn) registers async-capable tests; run.js executes them. |
| `tests/helpers/fakeFs.js` | In-memory fake of the storage fs interface with fault-injection hooks. |
| `tests/helpers/fakeDom.js` | Minimal fake DOM for UI tests in node. |
| `tests/helpers/uiHarness.js` | UI test harness: loads classic scripts into a fake window with fake DOM, fs and storage; fake `location.hash`, `history` and `goHash` for route tests. |
| `tests/helpers/fixtures.js` | Shared test fixtures: actors, a hand-built version document, small builders. |
| `tests/routeHash.test.js` | formatHash/parseHash round trips (Hebrew, spaces, slashes, flags) and invalid-hash handling. `tests/router.test.js` also covers hash navigation in app.js. |
| `tests/*.test.js` | One node test file per module (core, model, ui), plus acceptance.test.js (criteria 1-9, two-client simulation) and browserload.test.js (classic-script load in a bare window). Design round adds builder, theme, controls, dom, dashboardKpi, versionDesign, paths, structure, fieldRenderers and configEditors tests. |
