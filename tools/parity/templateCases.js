// Template parity fixture generator (docs/MCP_PLAN.md §9): runs the JS field-type catalog, config cleaning/validation, riskRuleOrDefault, template builders, session and structure operations over fixed cases (random ids drawn from a recorded sequence) and writes input + JS result to server/tests/parity/templates.json. Usage: node tools/parity/templateCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'templates.json');
const F = require(path.join(ROOT, 'js/model/fieldTypes.js'));
const FC = require(path.join(ROOT, 'js/model/fieldConfig.js'));
const R = require(path.join(ROOT, 'js/model/rules.js'));
const T = require(path.join(ROOT, 'js/model/templates.js'));
const ST = require(path.join(ROOT, 'js/model/structure.js'));
const DC = require(path.join(ROOT, 'js/model/dependencyCycles.js'));
const S = require(path.join(ROOT, 'js/core/session.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const C = require(path.join(ROOT, 'js/model/compute.js'));
const V = require(path.join(ROOT, 'js/model/versions.js'));
const { DANA, T0, T1, makeVersionDoc } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** A deterministic [0,1) source (mulberry32) that records every value it hands out. */
function recorder(seed) {
  let a = seed >>> 0;
  const used = [];
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    used.push(v);
    return v;
  };
  return { next, used };
}

/** Runs fn with Math.random replaced by a recorder; returns {value|throws, rand}. */
function seeded(seed, fn) {
  const rec = recorder(seed);
  const orig = Math.random;
  Math.random = rec.next;
  try {
    return Object.assign(capture(() => fn(rec.next)), { rand: rec.used });
  } finally {
    Math.random = orig;
  }
}

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

// ---------- catalog and config rules ----------

function catalogCases() {
  const out = [];
  out.push(Object.assign({ fn: 'catalog' }, capture(() => F.catalog())));
  out.push(Object.assign({ fn: 'requirements' }, capture(() => F.REQUIREMENTS)));
  F.catalog().forEach((t) => {
    out.push(Object.assign({ fn: 'defaultConfig', type: t.id }, capture(() => F.defaultConfig(t.id))));
    out.push(Object.assign({ fn: 'flags', type: t.id }, capture(() => ({ displayOnly: F.isDisplayOnly(t.id), hasEntries: F.hasEntries(t.id), isList: F.isList(t.id) }))));
  });
  out.push(Object.assign({ fn: 'defaultConfig', type: 'nope' }, capture(() => F.defaultConfig('nope'))));
  return out;
}

const CONFIGS = {
  task: [{}, { extra: 1 }],
  status: [{ requireNoteOnBlocked: true }, {}],
  checklist: [{ entries: [] }, { entries: [{ id: 'ent_a', label: ' one ' }, { id: 'ent_b', label: '  ' }, { id: 'ent_c', label: 'gone', hidden: true }] }, { entries: [{ id: 'ent_c', label: 'gone', hidden: true }] }, { entries: [{ id: 'ent_n', label: 5 }] }],
  approval: [{ requireCommentOnReject: true, role: 'qa', roles: ['qa'] }, { approvalMode: 'all' }, { approvalMode: 'any' }, { approvalMode: 'some' }],
  gonogo: [{ rule: 'all', role: 'x' }],
  text: [{ placeholder: '', pattern: '' }, { pattern: '^[0-9]+$' }, { pattern: '(' }, { pattern: 'a|b' }, { pattern: '[' }],
  textarea: [{ rows: 4 }],
  number: [{ min: null, max: null }, { min: 5, max: 1 }, { min: 1, max: 5 }, { min: '5', max: 1 }],
  date: [{}], datetime: [{}],
  select: [{ options: [], doneOptions: [] }, { options: [{ id: 'opt_a', label: 'A' }, { id: 'opt_b', label: ' ' }], doneOptions: ['opt_a', 'opt_b', 'opt_x'] }, { options: [{ id: 'opt_a', label: 'A', hidden: true }] }, { options: [{ id: 'opt_a', label: 'A' }] }],
  multiselect: [{ options: [{ id: 'opt_a', label: 'A' }], min: 1 }, { options: [] }],
  person: [{ role: null }, { role: 'qa' }],
  link: [{}],
  testResults: [{ maxFailed: 0 }],
  list_table: [{ minRows: 1, allowNoContent: 0, columns: [] }, { minRows: 1, columns: [{ id: 'col_a', label: ' Name ', kind: 'text', extra: 1 }, { id: 'col_b', label: '', kind: 'number' }] },
    { minRows: 2, columns: [{ id: 'col_a', label: 'S', kind: 'select', options: [{ id: 'opt_a', label: ' ' }] }] }, { minRows: 2, columns: [{ id: 'col_a', label: 'S', kind: 'select', options: [{ id: 'opt_a', label: 'x' }] }, { id: 'col_h', label: '', kind: 'bad', hidden: true }] },
    { minRows: 1, columns: [{ id: 'col_a', label: 'Z', kind: 'weird' }] }],
  list_checklist: [{ minRows: 1, allowNoContent: false }, { minRows: 0 }, { minRows: 1.5 }, { minRows: '2' }, {}],
  list_links: [{ minRows: 3, allowNoContent: 'yes' }], list_text: [{ minRows: 1 }], list_tasks: [{ minRows: 1 }], list_runbook: [{ minRows: 1 }], list_kv: [{ minRows: 1 }], list_risks: [{ minRows: 1 }],
  heading: [{ text: '' }, { text: 'כותרת' }, { text: 5 }],
  info: [{ text: ' ', tone: 'info' }, { text: 'שימו לב', tone: 'warning' }]
};

function configCases() {
  const out = [];
  Object.keys(CONFIGS).forEach((type) => CONFIGS[type].forEach((config) => {
    out.push(Object.assign({ fn: 'clean', type, config: clone(config) }, capture(() => FC.clean(type, config))));
    out.push(Object.assign({ fn: 'validate', type, config: clone(config) }, capture(() => FC.validate(type, config))));
    out.push(Object.assign({ fn: 'validateItemDef', def: { type, label: 'שם', config: clone(config) } }, capture(() => ST.validateItemDef({ type, label: 'שם', config }))));
  }));
  [{ type: 'text', label: '  ' }, { type: 'heading', label: '', config: { text: 'x' } }, { type: 'text' }, { type: 'list_table', label: 'x' }].forEach((def) => {
    out.push(Object.assign({ fn: 'validateItemDef', def: clone(def) }, capture(() => ST.validateItemDef(def))));
  });
  [{ type: 'text' }, { type: 'nope' }, { type: 'text', requirement: 'block' }, { type: 'text', requirement: 'must' }, { type: 'date', requirement: null }].forEach((def) => {
    out.push(Object.assign({ fn: 'validateDef', def: clone(def) }, capture(() => F.validateDef(def))));
  });
  [undefined, null, { blocked: false, soonRules: [] }, { blocked: true, soonRules: [{ stage: 'last', days: 3 }, { stage: 'stg_00000001', days: 60 }] }, { blocked: 'x', soonRules: [] },
    { blocked: true, soonRules: [{ stage: 'last', days: 61 }] }, { blocked: true, soonRules: [], extra: 1 }].forEach((rule) => {
    out.push(Object.assign({ fn: 'riskRuleOrDefault', rule: clone(rule) }, capture(() => C.riskRuleOrDefault(rule))));
  });
  [{ releaseGate: 'warn', requireNoteOnOverride: true }, { releaseGate: 'x', requireNoteOnOverride: 1 }, {}].forEach((rules) => {
    out.push(Object.assign({ fn: 'validateRules', rules: clone(rules) }, capture(() => R.validateRules(rules))));
  });
  return out;
}

// ---------- builders ----------

/** A template built with the JS builders: three stages, dependencies, performers, a risk rule and a component list. */
function sampleTemplate() {
  let n = 0;
  const id = (p) => p + '_' + String(++n).padStart(8, '0');
  const tpl = T.newTemplate({ name: 'שחרור רגיל', description: 'תיאור' }, DANA, T0, { id: 'tpl_sample01' });
  const s1 = T.newStage({ title: 'תכנון', order: 10 }, DANA, T0, { id: id('stg') });
  const s2 = T.newStage({ title: 'פיתוח', order: 20, dependsOn: [{ stageId: s1.id, mode: 'warn' }] }, DANA, T0, { id: id('stg') });
  const s3 = T.newStage({ title: 'מוסתר', order: 30, hidden: true }, DANA, T0, { id: id('stg') });
  const a = T.newItem('text', { label: 'ענף', order: 10, access: { performers: ['dev'] } }, DANA, T0, { id: id('itm') });
  const b = T.newItem('approval', { label: 'אישור', order: 20, config: { approvalMode: 'all', role: 'old' }, access: { performers: ['qa', 'dev'] }, dependsOn: [{ itemId: a.id, mode: 'block' }] }, DANA, T0, { id: id('itm') });
  const c = T.newItem('heading', { label: '', order: 5, config: { text: 'כותרת' } }, DANA, T0, { id: id('itm') });
  const d = T.newItem('list_table', { label: 'טבלה', order: 10, config: { columns: [{ id: 'col_a', label: 'A', kind: 'text' }] }, access: { performers: 'all' } }, DANA, T0, { id: id('itm') });
  const e = T.newItem('date', { label: 'מוסתר', order: 20, hidden: true, access: { performers: ['dev'] }, dependsOn: [{ itemId: d.id, mode: 'warn' }] }, DANA, T0, { id: id('itm') });
  const f = T.newItem('select', { label: 'בחירה', order: 30, config: { options: [{ id: 'opt_a', label: 'A' }] }, access: { performers: ['qa'] }, dependsOn: [{ itemId: a.id, mode: 'warn' }, { itemId: d.id, mode: 'block' }] }, DANA, T0, { id: id('itm') });
  const g = T.newItem('task', { label: 'פגום', order: 40, access: { performers: 'oops' } }, DANA, T0, { id: id('itm') });
  s1.items.push(a, b, c);
  s2.items.push(d, e, f, g);
  tpl.stages = [s2, s1, s3]; // stored out of order on purpose
  tpl.riskRule = E.newElement({ blocked: true, soonRules: [{ stage: 'last', days: 7 }, { stage: s1.id, days: 3 }] }, DANA, T0);
  tpl.components = { cmp_bbbbbbbb: E.newElement({ order: 20, hidden: false }, DANA, T0), cmp_aaaaaaaa: E.newElement({ order: 10, hidden: false }, DANA, T0), cmp_cccccccc: E.newElement({ order: 5, hidden: true }, DANA, T0) };
  return tpl;
}


/** A live version made by the JS builder from the sample template (origins, empty values, rules), then lived in: a value, a target date, a hidden stage and a hidden field, a team entry. */
function richVersion(sample) {
  const doc = V.createVersionFromTemplate(clone(sample), { name: 'גבייה 4.2', versionNumber: '4.2.0', productId: 'prd_a1b2c3d4', plannedRelease: '2026-12-20' }, DANA, T0, { rng: () => 0.123456, picks: { dev: ['usr_eli00001'], qa: ['usr_dana0001'] } });
  doc.id = 'ver_rich0001';
  const stages = doc.stages.slice().sort((a, b) => a.def.order - b.def.order);
  stages[0].def.targetDate = '2026-12-30';
  const withValue = stages.reduce((all, st) => all.concat(st.items), []).filter((i) => i.value);
  withValue[0].value.data = { text: 'main' };
  withValue[0].value.rev = 3;
  return doc;
}

function builderCases(docs) {
  const out = [];
  [{ name: 'x' }, { name: 'y', description: 'd' }, {}].forEach((props, k) => out.push(Object.assign({ fn: 'newTemplate', props }, seeded(100 + k, (rng) => T.newTemplate(props, DANA, T0, { rng })))));
  [{ title: 'a' }, { title: 'b', order: 30, description: 'x', dependsOn: [{ stageId: 'stg_00000001', mode: 'warn' }], hidden: 1 }, { title: 'c', order: null }].forEach((props, k) => out.push(Object.assign({ fn: 'newStage', props }, seeded(200 + k, (rng) => T.newStage(props, DANA, T0, { rng })))));
  const items = [
    ['text', { label: 'a' }, false], ['text', { label: 'a', requirement: 'block', allowNA: 1, help: 'h', config: { pattern: '^x' }, access: { performers: ['qa'] } }, true],
    ['heading', { label: 'h', requirement: 'block', access: { performers: ['qa'] }, config: { text: 't' } }, true], ['list_table', { order: 7, config: { minRows: 2 } }, false],
    ['approval', { label: 'ap', config: { approvalMode: 'all' }, access: { performers: ['qa'] } }, true], ['nope', {}, false]
  ];
  items.forEach(([type, props, withValue], k) => out.push(Object.assign({ fn: 'newItem', type, props, withValue }, seeded(300 + k, (rng) => T.newItem(type, props, DANA, T0, { rng, withValue })))));
  [[], [{ order: 5 }, { order: 30 }, { order: 20 }]].forEach((list) => out.push(Object.assign({ fn: 'nextOrder', list }, capture(() => T.nextOrder(list)))));
  out.push(Object.assign({ fn: 'cloneTemplate', docName: 'sample' }, seeded(400, (rng) => T.cloneTemplate(clone(docs.sample), DANA, T1, rng))));
  const bad = clone(docs.sample);
  bad.riskRule.blocked = 'yes';
  docs.badRisk = bad;
  out.push(Object.assign({ fn: 'cloneTemplate', docName: 'badRisk' }, seeded(401, (rng) => T.cloneTemplate(clone(docs.badRisk), DANA, T1, rng))));
  return out;
}

// ---------- structure operations over a session ----------

const OPS = {
  addStage: (s, a) => ST.addStage(s, a.props, DANA, T1),
  addField: (s, a) => ST.addField(s, a.stageId, a.type, a.props, DANA, T1),
  patchDef: (s, a) => ST.patchDef(s, a.kind, a.id, a.partial, a.note),
  setHidden: (s, a) => ST.setHidden(s, a.kind, a.id, a.hidden),
  deleteField: (s, a) => ST.deleteField(s, a.id),
  deleteStage: (s, a) => ST.deleteStage(s, a.id),
  moveStageTo: (s, a) => ST.moveStageTo(s, a.id, a.index),
  moveFieldToStage: (s, a) => ST.moveFieldToStage(s, a.id, a.stageId, a.index),
  duplicateField: (s, a) => ST.duplicateField(s, a.id, DANA, T1),
  duplicateStage: (s, a) => ST.duplicateStage(s, a.id, DANA, T1),
  stageCandidates: (s, a) => ST.stageCandidates(s.working, a.id),
  itemCandidates: (s, a) => ST.itemCandidates(s.working, a.id),
  newDeadlock: (s) => DC.newDeadlock(s.base, s.working),
  set: (s, a) => s.set(a.path, a.content, a.note),
  patch: (s, a) => s.patch(a.path, a.partial, a.note),
  remove: (s, a) => s.remove(a.path)
};

function runOps(doc, steps, seed) {
  return seeded(seed, () => {
    const session = S.createSession(doc, { actor: DANA, now: () => T1 });
    const results = steps.map((st) => {
      const r = capture(() => OPS[st.op](session, st.args));
      return r;
    });
    return { results, dirty: session.dirty, working: session.working };
  });
}

function opCases(docs) {
  const s = docs.sample;
  const [s2, s1, s3] = s.stages;
  const [a, b, c] = s1.items;
  const [d, e, f, g] = s2.items;
  const scripts = [
    [{ op: 'addStage', args: { props: { title: 'חדש', description: 'x' } } }],
    [{ op: 'addStage', args: { props: { title: 'חדש' } } }, { op: 'patchDef', args: { kind: 'stage', id: null, partial: { title: 'x' } } }],
    [{ op: 'addField', args: { stageId: s1.id, type: 'text', props: { label: 'שדה', access: { performers: ['qa'] } } } }],
    [{ op: 'addField', args: { stageId: 'stg_nope0000', type: 'text', props: {} } }, { op: 'addField', args: { stageId: s1.id, type: 'nope', props: {} } }],
    [{ op: 'patchDef', args: { kind: 'item', id: a.id, partial: { label: 'חדש', help: 'h' }, note: 'למה' } }, { op: 'patchDef', args: { kind: 'item', id: a.id, partial: { label: 'ענף' } } }],
    [{ op: 'setHidden', args: { kind: 'stage', id: s1.id, hidden: true } }, { op: 'setHidden', args: { kind: 'item', id: d.id, hidden: 1 } }],
    [{ op: 'deleteField', args: { id: a.id } }],
    [{ op: 'deleteField', args: { id: 'itm_nope0000' } }],
    [{ op: 'deleteStage', args: { id: s1.id } }],
    [{ op: 'deleteStage', args: { id: s2.id } }, { op: 'deleteStage', args: { id: 'stg_nope0000' } }],
    [{ op: 'moveStageTo', args: { id: s3.id, index: 0 } }, { op: 'moveStageTo', args: { id: s1.id, index: 99 } }, { op: 'moveStageTo', args: { id: s1.id, index: 99 } }],
    [{ op: 'moveFieldToStage', args: { id: a.id, stageId: s1.id, index: 2 } }],
    [{ op: 'moveFieldToStage', args: { id: a.id, stageId: s2.id, index: 1 } }, { op: 'moveFieldToStage', args: { id: f.id, stageId: s1.id, index: -3 } }],
    [{ op: 'duplicateField', args: { id: b.id } }, { op: 'duplicateField', args: { id: c.id } }, { op: 'duplicateField', args: { id: g.id } }],
    [{ op: 'duplicateStage', args: { id: s2.id } }],
    [{ op: 'duplicateStage', args: { id: s1.id } }, { op: 'deleteStage', args: { id: s3.id } }],
    [{ op: 'addStage', args: { props: { title: 'חדש' } } }, { op: 'stageCandidates', args: { id: s1.id } }, { op: 'itemCandidates', args: { id: a.id } }, { op: 'itemCandidates', args: { id: d.id } }, { op: 'stageCandidates', args: { id: s2.id } }],
    [{ op: 'set', args: { path: 'rules', content: { releaseGate: 'enforce', requireNoteOnOverride: false } } }, { op: 'set', args: { path: 'riskRule', content: { blocked: false, soonRules: [] } } },
      { op: 'patch', args: { path: 'def', partial: { name: 'שם חדש' } } }, { op: 'set', args: { path: 'component:cmp_dddddddd', content: { order: 30, hidden: false } } }, { op: 'patch', args: { path: 'component:cmp_aaaaaaaa', partial: { hidden: true } } }],
    [{ op: 'set', args: { path: 'item:' + a.id + '.access', content: { performers: 'all' } } }, { op: 'set', args: { path: 'stage:' + s1.id, content: {} } }],
    [{ op: 'remove', args: { path: 'def' } }, { op: 'deleteField', args: { id: e.id } }, { op: 'deleteField', args: { id: d.id } }],
    // cycles through both stages and fields are refused as candidates too
    [{ op: 'patchDef', args: { kind: 'stage', id: s1.id, partial: { dependsOn: [{ stageId: s2.id, mode: 'block' }] } } }, { op: 'patchDef', args: { kind: 'stage', id: s2.id, partial: { dependsOn: [] } } },
      { op: 'itemCandidates', args: { id: d.id } }, { op: 'itemCandidates', args: { id: e.id } }],
    [{ op: 'patchDef', args: { kind: 'stage', id: s1.id, partial: { dependsOn: [] } } }, { op: 'patchDef', args: { kind: 'stage', id: s2.id, partial: { dependsOn: [] } } },
      { op: 'patchDef', args: { kind: 'item', id: d.id, partial: { dependsOn: [{ itemId: a.id, mode: 'block' }] } } }, { op: 'stageCandidates', args: { id: s1.id } }, { op: 'stageCandidates', args: { id: s2.id } }]
  ];
  // a field added in this session, then edited, moved and deleted (pending-add folding)
  scripts.push([{ op: 'addField', args: { stageId: s1.id, type: 'number', props: { label: 'n', access: { performers: ['dev'] } } } }]);
  const out = scripts.map((steps, k) => Object.assign({ fn: 'ops', docName: 'sample', steps }, runOps(clone(docs.sample), steps, 500 + k)));
  // chained: the id of the added field is known only after the run, so re-run with it
  const first = runOps(clone(docs.sample), scripts[scripts.length - 1], 900);
  const newId = first.value.results[0].value;
  const chain = [{ op: 'addField', args: { stageId: s1.id, type: 'number', props: { label: 'n', access: { performers: ['dev'] } } } },
    { op: 'patchDef', args: { kind: 'item', id: newId, partial: { label: 'm' } } }, { op: 'moveFieldToStage', args: { id: newId, stageId: s2.id, index: 0 } },
    { op: 'set', args: { path: 'item:' + newId + '.access', content: { performers: ['qa'] } } }, { op: 'deleteField', args: { id: newId } }];
  out.push(Object.assign({ fn: 'ops', docName: 'sample', steps: chain }, runOps(clone(docs.sample), chain, 900)));
  // a version: new fields get a value element, deletion is refused
  const v = docs.version;
  const vs = v.stages[0];
  const vsteps = [{ op: 'addField', args: { stageId: vs.id, type: 'text', props: { label: 'x', access: { performers: ['qa'] } } } }, { op: 'deleteField', args: { id: vs.items[0].id } },
    { op: 'remove', args: { path: 'stage:' + vs.id } }, { op: 'duplicateStage', args: { id: vs.id } }];
  out.push(Object.assign({ fn: 'ops', docName: 'version', steps: vsteps }, runOps(clone(v), vsteps, 950)));

  // a lived-in version: the same operations (new fields get a value, copies carry no origin or value, deletion is refused, hidden things stay)
  const rv = docs.versionRich;
  const byTitle = (t) => rv.stages.find((x) => x.def.title === t);
  const plan = byTitle('תכנון');
  const dev = byTitle('פיתוח');
  const hid = byTitle('מוסתר');
  const itemOf = (st, label) => st.items.find((x) => x.def.label === label);
  const branch = itemOf(plan, 'ענף');
  const approve = itemOf(plan, 'אישור');
  const table = itemOf(dev, 'טבלה');
  const select = itemOf(dev, 'בחירה');
  const rvScripts = [
    [{ op: 'addStage', args: { props: { title: 'שלב חדש בגירסה', dependsOn: [{ stageId: plan.id, mode: 'block' }] } } }],
    [{ op: 'addField', args: { stageId: plan.id, type: 'text', props: { label: 'שדה חדש', access: { performers: ['qa'] } } } }, { op: 'addField', args: { stageId: plan.id, type: 'heading', props: { label: '', config: { text: 't' } } } }],
    [{ op: 'patchDef', args: { kind: 'item', id: branch.id, partial: { label: 'ענף ראשי', requirement: 'block' } } }, { op: 'patchDef', args: { kind: 'stage', id: plan.id, partial: { title: 'תכנון מעודכן' } } }],
    [{ op: 'set', args: { path: 'item:' + branch.id + '.access', content: { performers: 'all' } } }],
    [{ op: 'setHidden', args: { kind: 'item', id: branch.id, hidden: true } }, { op: 'setHidden', args: { kind: 'stage', id: dev.id, hidden: true } }, { op: 'setHidden', args: { kind: 'stage', id: hid.id, hidden: false } }],
    [{ op: 'moveFieldToStage', args: { id: branch.id, stageId: dev.id, index: 1 } }, { op: 'moveFieldToStage', args: { id: select.id, stageId: plan.id, index: 0 } }],
    [{ op: 'moveStageTo', args: { id: dev.id, index: 0 } }, { op: 'moveStageTo', args: { id: hid.id, index: 1 } }],
    [{ op: 'duplicateField', args: { id: branch.id } }, { op: 'duplicateField', args: { id: approve.id } }, { op: 'duplicateField', args: { id: table.id } }],
    [{ op: 'duplicateStage', args: { id: plan.id } }, { op: 'duplicateStage', args: { id: dev.id } }],
    [{ op: 'deleteField', args: { id: branch.id } }, { op: 'deleteStage', args: { id: plan.id } }, { op: 'remove', args: { path: 'item:' + branch.id } }, { op: 'remove', args: { path: 'stage:' + plan.id } }],
    [{ op: 'stageCandidates', args: { id: plan.id } }, { op: 'stageCandidates', args: { id: dev.id } }, { op: 'itemCandidates', args: { id: branch.id } }, { op: 'itemCandidates', args: { id: select.id } }, { op: 'itemCandidates', args: { id: table.id } }]
  ];
  rvScripts.forEach((steps, k) => out.push(Object.assign({ fn: 'ops', docName: 'versionRich', steps }, runOps(clone(rv), steps, 1000 + k))));
  return out.concat(deadlockCases(docs));
}

/** Stage א depends on stage ב; stage ג holds a field waiting for א's field. Edits that bring that field into ב close a mixed cycle. */
function waitingTemplate(deps) {
  const tpl = T.newTemplate({ name: 'מעגלים' }, DANA, T0, { id: 'tpl_cycle001' });
  const stage = (id, title, order, items, props) => {
    const s = T.newStage(Object.assign({ title, order }, props), DANA, T0, { id });
    items.forEach(([itemId, label, extra], k) => s.items.push(T.newItem('task', Object.assign({ label, order: (k + 1) * 10, requirement: 'block' }, extra), DANA, T0, { id: itemId })));
    return s;
  };
  const onOne = [{ itemId: 'itm_one00001', mode: 'block' }];
  tpl.stages.push(
    stage('stg_aaaaaaaa', 'א', 10, [['itm_one00001', 'אחד']], { dependsOn: [{ stageId: 'stg_bbbbbbbb', mode: 'block' }] }),
    stage('stg_bbbbbbbb', 'ב', 20, [['itm_two00001', 'שתיים', deps && deps.two], ['itm_opt00001', 'רשות', { requirement: 'optional', dependsOn: onOne }], ['itm_hid00001', 'מוסתר', { hidden: true, dependsOn: onOne }]]),
    stage('stg_cccccccc', 'ג', 30, [['itm_three001', 'שלוש', { dependsOn: onOne }], ['itm_four0001', 'ארבע']]));
  return tpl;
}

function deadlockCases(docs) {
  docs.waiting = waitingTemplate();
  docs.cyclic = waitingTemplate({ two: { dependsOn: [{ itemId: 'itm_one00001', mode: 'warn' }] } });
  const move = (id, stageId) => ({ op: 'moveFieldToStage', args: { id, stageId, index: 0 } });
  const patch = (kind, id, partial) => ({ op: 'patchDef', args: { kind, id, partial } });
  const scripts = [
    ['waiting', [move('itm_three001', 'stg_bbbbbbbb')]],
    ['waiting', [move('itm_four0001', 'stg_bbbbbbbb')]],
    ['waiting', [patch('item', 'itm_opt00001', { requirement: 'warn' })]],
    ['waiting', [patch('item', 'itm_hid00001', { hidden: false })]],
    ['waiting', [{ op: 'duplicateField', args: { id: 'itm_hid00001' } }]],
    ['waiting', [{ op: 'duplicateStage', args: { id: 'stg_bbbbbbbb' } }]],
    ['waiting', [patch('stage', 'stg_aaaaaaaa', { hidden: true }), patch('item', 'itm_opt00001', { requirement: 'block' })]],
    ['cyclic', [patch('item', 'itm_one00001', { label: 'x' })]],
    ['cyclic', [{ op: 'addField', args: { stageId: 'stg_bbbbbbbb', type: 'task', props: { label: 'y' } } }]],
    ['cyclic', [{ op: 'duplicateField', args: { id: 'itm_two00001' } }]],
    ['cyclic', [move('itm_two00001', 'stg_cccccccc')]],
    ['cyclic', [move('itm_four0001', 'stg_aaaaaaaa')]],
    ['cyclic', [patch('item', 'itm_opt00001', { requirement: 'block' })]],
    ['cyclic', [patch('item', 'itm_three001', { dependsOn: [{ itemId: 'itm_three001', mode: 'block' }] })]]
  ];
  return scripts.map(([docName, steps], k) => {
    const all = steps.concat([{ op: 'newDeadlock', args: {} }]);
    return Object.assign({ fn: 'ops', docName, steps: all }, runOps(clone(docs[docName]), all, 1100 + k));
  });
}

function main() {
  const sample = sampleTemplate();
  const docs = { env: { actor: DANA, t0: T0, t1: T1 }, sample, version: makeVersionDoc(), versionRich: richVersion(sample) };
  const cases = [].concat(catalogCases(), configCases(), builderCases(docs), opCases(docs));
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/templateCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to fieldTypes/fieldConfig/listTypes/rules/templates/structure/dependencyCycles/session/compute.riskRuleOrDefault)') + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('templates.json: ' + cases.length + ' cases');
}

main();
