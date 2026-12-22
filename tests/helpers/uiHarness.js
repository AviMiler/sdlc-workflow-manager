// UI test harness: boots tracker.html's script list in a vm over a fake DOM, served as if from the app's web host and talking to the REAL C# API over a scratch data folder (tests/helpers/apiServer.js), and offers small interaction helpers (click, type, select, find by label).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createFakeDocument, findAll, textOf, fire, byText } = require('./fakeDom.js');
const { createDataFolder, bootstrapConfig } = require('./dataFolder.js');
const AS = require('./apiServer.js');
const NET = require('./serverFetch.js');

const ROOT = path.join(__dirname, '..', '..');
const IDS = ['topbar', 'view', 'modal-root', 'toast-root', 'tour-root', 'banner-root'];
/** How long flush() waits for the page to go idle before it gives up (a hung request fails the test instead of the whole run). */
const FLUSH_LIMIT_MS = 20000;

const scriptList = () => Array.from(fs.readFileSync(path.join(ROOT, 'tracker.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)).map((m) => m[1]);

/** Lets every pending promise chain run to completion, including the page's requests to the test API. */
const flush = async () => {
  const end = Date.now() + FLUSH_LIMIT_MS;
  for (let quiet = 0; quiet < 25;) {
    await new Promise((r) => setImmediate(r));
    if (!NET.pending()) { quiet++; continue; }
    quiet = 0;
    if (Date.now() > end) throw new Error('flush: requests to the test API still pending after ' + FLUSH_LIMIT_MS + ' ms');
    await NET.someSettled();
  }
};

/**
 * Loads tracker.html's scripts into a fresh fake browser, served over http by the app's web host: the page reads vt-server.json and works against the test API (server mode, the only mode).
 * @param {{fakeFs?:Object, storage?:Object<string,string>, hash?:string, clean?:boolean, protocol?:string, fetch?:Function}} [opts] fakeFs = the world (a createDataFolder(); default: a fresh one); hash = initial location.hash;
 *   clean = start from a truly empty folder (no fixture roles/templates); protocol = location.protocol (default 'http:'); fetch = window.fetch instead of the one over the test API (then the test API is neither started nor its config bootstrapped)
 * @returns {Promise<{win:Object, doc:Object, mem:Object, store:Map, handlers:Object, logged:string[], $:Function, errorToasts:Function, VT:Object, api:string|null}>} api = the test API address (null when the caller gave its own fetch)
 */
async function boot(opts) {
  const o = opts || {};
  const doc = createFakeDocument();
  IDS.forEach((id) => doc.register(id, id === 'topbar' ? 'header' : 'div'));
  const store = new Map(Object.entries(o.storage || {}));
  const handlers = {};
  const logged = [];
  const location = { reload() { location.reloads++; }, reloads: 0, hash: o.hash || '', protocol: o.protocol || 'http:' };
  const win = {
    document: doc, setTimeout: () => 0, location,
    // pushState/replaceState only change location.hash and are logged (like a browser, they fire no hashchange)
    history: { calls: [], pushState(st, t, url) { this.calls.push(['push', url]); location.hash = url; }, replaceState(st, t, url) { this.calls.push(['replace', url]); location.hash = url; } },
    console: { error: (...a) => logged.push(a.map(String).join(' ')), log() {}, warn() {} },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } },
    addEventListener: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); }
  };
  win.window = win;
  const ctx = vm.createContext(win);
  const mem = o.fakeFs || createDataFolder();
  if (!o.clean) seedLegacyStart(mem);
  let api = null;
  if (o.fetch) win.fetch = o.fetch; // the caller's own server (or none): the test API is not started
  else {
    api = (await AS.ensureServer()).api;
    bootstrapConfig(mem);
    win.fetch = NET.createFetch(mem, api);
  }
  for (const src of scriptList()) {
    const file = path.join(ROOT, src);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  await flush();
  const $ = (id) => doc.getElementById(id);
  const errorToasts = () => findAll($('toast-root'), (n) => String(n.className).indexOf('toast-error') !== -1).map(textOf);
  return { win, doc, mem, store, handlers, logged, $, errorToasts, VT: win.VT, api };
}

/** Simulates the user changing the address-bar hash / pressing back or forward: sets location.hash and fires hashchange. */
const goHash = async (app, hash) => { app.win.location.hash = hash; (app.handlers.hashchange || []).forEach((fn) => fn({})); await flush(); };
const click = (n) => fire(n, 'click');
const typeInto = (n, v) => { n.value = v; fire(n, 'input'); };
const setSelect = (n, v) => { n.value = v; fire(n, 'change'); };
const setChecked = (n, on) => { n.checked = on; fire(n, 'change'); };
const comboOf = (root) => findAll(root, (n) => n.tag === 'input' && n.attrs.role === 'combobox')[0];
/** Opens the user picker / combo found in `root` (focus) and returns its option nodes. */
const openCombo = (root) => { fire(comboOf(root), 'focus'); return findAll(root, (n) => n.attrs.role === 'option'); };
/** Chooses user `id` in the user picker found in `root` (QA 50). */
const pickUser = (root, id) => { const o = openCombo(root).find((x) => x.dataset && x.dataset.id === id); if (!o) throw new Error('no user option ' + id); fire(o, 'click'); };
const inputs = (root) => findAll(root, (n) => n.tag === 'input');
const selects = (root) => findAll(root, (n) => n.tag === 'select');
const rowByLabel = (root, label) => findAll(root, (n) => n.tag === 'div' && n.className === 'form-row' && n.children[0] && textOf(n.children[0]).trim() === label)[0];
const checkboxOf = (root, label) => inputs(byText(root, 'label', label))[0];
const tab = (app, label) => byText(app.$('topbar'), 'button', label);
const modalOpen = (app) => app.$('modal-root').children.length > 0;
const modalBtn = (app, label) => byText(app.$('modal-root'), 'button', label);
const viewText = (app) => textOf(app.$('view'));

/** Chooses a template on the new-version screen (none is preselected when there are several). @param {Object} view @param {string} [id] */
const chooseTemplate = (view, id) => setSelect(selects(rowByLabel(view, 'תבנית'))[0], id || 'tpl_default_regular');

/** Boots the app and registers a user (default role QA) through the real registration form. */
async function bootSignedIn(roleLabels) {
  const app = await boot();
  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  (roleLabels || ['QA']).forEach((r) => setChecked(checkboxOf(view, r), true));
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();
  return app;
}

/** @returns {string|undefined} file path of the template with the given name */
const tplPathByName = (app, name) => Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/') && app.mem.peek(k).def.name === name);

// ---------- process builder finders (js/ui/structureEditor.js and its builder* parts) ----------
const hasClass = (n, cls) => n.nodeType === 1 && String(n.className).split(' ').indexOf(cls) !== -1;
const ofClass = (root, cls) => findAll(root, (n) => hasClass(n, cls));
/** A button found by its accessible name (aria-label) or its visible text. */
const btnNamed = (root, label) => findAll(root, (n) => n.tag === 'button' && (n.attrs['aria-label'] === label || textOf(n).trim() === label))[0];
const titleIn = (n, cls) => { const t = ofClass(n, cls)[0]; return t ? textOf(t).trim() : null; };
const stageCard = (app, title) => ofClass(app.$('view'), 'b-stage').find((n) => titleIn(n, 'b-stage-title') === title);
const fieldCard = (app, label) => ofClass(app.$('view'), 'b-field').find((n) => titleIn(n, 'b-field-label') === label);
const fieldLabels = (stage) => ofClass(stage, 'b-field').map((n) => titleIn(n, 'b-field-label'));
const inspectorOf = (app) => ofClass(app.$('view'), 'b-inspector')[0];
const savebarOf = (app) => ofClass(app.$('view'), 'savebar').find((n) => !hasClass(n, 'savebar-inline')); // the page's own bar, not the notebook's footer
const menuItem = (root, label) => findAll(root, (n) => n.attrs.role === 'menuitem' && textOf(n).trim() === label)[0];
/** Opens the "⋯" menu named `menuName` inside `card` and picks `label`. */
const pickMenu = (card, menuName, label) => { click(btnNamed(card, menuName)); click(menuItem(card, label)); };
/** Picks a type in the open type palette by its label. */
const pickType = (app, label) => click(ofClass(app.$('modal-root'), 'tp-tile').find((t) => titleIn(t, 'tp-label') === label));
/** The on/off switch whose label text is `label`. */
const switchNamed = (root, label) => findAll(root, (n) => n.tag === 'input' && n.attrs.role === 'switch' && n.parent && textOf(n.parent).trim() === label)[0];

/** @param {Object} app @param {string} name @returns {Object|undefined} the template card (templates tab grid) whose title is `name` */
const templateCard = (app, name) => findAll(app.$('view'), (n) => n.tag === 'article' && /(^| )tpl-card( |$)/.test(n.className) &&
  findAll(n, (x) => x.tag === 'h3' && textOf(x).trim() === name).length > 0)[0];

/** Opens a template in the process builder through the templates tab card. */
async function openTemplate(app, name) {
  click(tab(app, 'תבניות'));
  await flush();
  click(byText(templateCard(app, name), 'button', 'פתיחה בבונה'));
  await flush();
}

// ---------- permissions worlds (js/ui/permissionsAdmin.js, access.js) ----------
const SET_MODEL = require('../../js/model/settings.js');
const SCHEMA = require('../../js/core/schema.js');
const DEFAULTS_MODEL = require('../../js/model/defaults.js');

/** The eight roles older tests were written against; a clean folder now starts with none, so fixtures seed them explicitly. */
const FIXTURE_ROLES = [
  { id: 'dev', name: 'פיתוח' }, { id: 'qa', name: 'QA' }, { id: 'dba', name: 'DBA' }, { id: 'noc', name: 'NOC' },
  { id: 'security', name: 'אבטחת מידע' }, { id: 'cab', name: 'CAB' }, { id: 'docs', name: 'תיעוד' }, { id: 'support', name: 'תמיכה' }
];

/** @returns {Object} default settings carrying FIXTURE_ROLES */
function fixtureSettings() {
  const s = SET_MODEL.defaultSettings(DEFAULTS_MODEL.SYSTEM_ACTOR, '2026-11-30T09:00:00.000Z');
  s.roles.list = FIXTURE_ROLES.map((r) => Object.assign({}, r));
  return s;
}

/** Pre-seeds what a folder used to get at first start (fixture roles + the three default templates), without touching files already there. @param {Object} mem fake fs */
function seedLegacyStart(mem) {
  if (!mem.files.has('config/settings.json')) mem.put('config/settings.json', JSON.stringify(fixtureSettings()));
  DEFAULTS_MODEL.buildDefaultTemplates('2026-11-30T09:00:00.000Z').forEach((t) => { if (!mem.files.has(t.path)) mem.put(t.path, JSON.stringify(t.doc)); });
}

/**
 * Writes a tool folder into the test API's data folder before boot (append-only helper; nothing here is needed unless a test seeds a world).
 * @param {Object} mem the world (createDataFolder) @param {{users?:Object, perms?:Object, versions?:Object<string,Object>, templates?:Object<string,Object|string>, archive?:Object<string,Object>, products?:{id:string,name:string}[], settingsV2?:boolean, owners?:string[], versionManagerGrants?:string[]}} [o]
 *   users/perms: complete documents; versions: file name -> version doc (versions/<file>); templates: template id -> template doc (templates/<id>.json; a string is written as raw text, e.g. a corrupt file), replacing the seeded default of that id;
 *   archive: path under archive/ -> doc; products: written into settings (an old per-system riskRule, ignored since 2026-12-17, is kept as given); settingsV2: settings.json at schemaVersion 2 (positions + frozen roles); owners: "<prd>:<usr>" keys written as system owners; versionManagerGrants: the raw list written into settings.versionManagerGrants (garbage allowed)
 * @returns {Object} mem
 */
function seedWorld(mem, o) {
  const w = o || {};
  if (w.users) mem.put('config/users.json', JSON.stringify(w.users));
  if (w.perms) mem.put('config/permissions.json', JSON.stringify(w.perms));
  Object.keys(w.versions || {}).forEach((f) => mem.put('versions/' + f, JSON.stringify(w.versions[f])));
  Object.keys(w.templates || {}).forEach((id) => mem.put('templates/' + id + '.json', typeof w.templates[id] === 'string' ? w.templates[id] : JSON.stringify(w.templates[id])));
  Object.keys(w.archive || {}).forEach((f) => mem.put('archive/' + f, JSON.stringify(w.archive[f])));
  if (w.products || w.settingsV2 || w.owners || w.versionManagerGrants) {
    let settings = fixtureSettings();
    if (w.products) settings.products.list = w.products.map((p) => Object.assign({ id: p.id, name: p.name, hidden: false }, p.riskRule ? { riskRule: p.riskRule } : {}));
    if (w.settingsV2) settings = SCHEMA.upgrade('config/settings.json', settings);
    if (w.owners) {
      settings.owners = {};
      w.owners.forEach((k) => { settings.owners[k] = { rev: 1, by: { id: 'system', name: 'מערכת' }, at: '2026-11-30T09:00:00.000Z', note: '', history: [], hidden: false }; });
    }
    if (w.versionManagerGrants) settings.versionManagerGrants = { rev: 1, by: { id: 'system', name: 'מערכת' }, at: '2026-11-30T09:00:00.000Z', note: '', history: [], list: w.versionManagerGrants.slice() };
    mem.put('config/settings.json', JSON.stringify(settings));
  }
  return mem;
}

/**
 * Boots the app with `userId` already signed in (vt.userId set before boot), over a world seeded by `opts.world` (see seedWorld).
 * @param {string} userId @param {{world?:Object, fakeFs?:Object, hash?:string, storage?:Object<string,string>}} [opts]
 * @returns {Promise<Object>} the boot() result
 */
async function bootAs(userId, opts) {
  const o = opts || {};
  const mem = o.fakeFs || createDataFolder();
  seedWorld(mem, o.world);
  return boot(Object.assign({}, o, { fakeFs: mem, storage: Object.assign({ 'vt.userId': userId }, o.storage || {}) }));
}

module.exports = {
  seedWorld, bootAs,
  boot, bootSignedIn, flush, goHash, click, typeInto, setSelect, setChecked, comboOf, openCombo, pickUser, inputs, selects, rowByLabel, checkboxOf, tab, modalOpen, modalBtn, viewText,
  tplPathByName, templateCard, openTemplate, createDataFolder, chooseTemplate,
  hasClass, ofClass, btnNamed, titleIn, stageCard, fieldCard, fieldLabels, inspectorOf, savebarOf, menuItem, pickMenu, pickType, switchNamed
};
