// Version-creation parity fixture generator (docs/MCP_STAGE2_PLAN.md §4): runs createVersionFromTemplate, versionFileName, findDuplicate, validateNewVersion, pullDiff and applyPull (over a real editing session) and the team-holder filter of teamChips.holders over fixed cases (random ids drawn from a recorded sequence) and writes input + JS result to server/tests/parity/versions.json. Usage: TZ=Asia/Jerusalem node tools/parity/versionCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'versions.json');
const V = require(path.join(ROOT, 'js/model/versions.js'));
const VE = require(path.join(ROOT, 'js/model/versionEdit.js'));
const T = require(path.join(ROOT, 'js/model/templates.js'));
const S = require(path.join(ROOT, 'js/core/session.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const { DANA, T0, T1 } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));
const H = require(path.join(ROOT, 'tests/helpers/uiHarness.js'));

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

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** Runs fn(rng) with a recorded random source; returns {value|throws, rand}. */
function seeded(seed, fn) {
  const rec = recorder(seed);
  return Object.assign(capture(() => fn(rec.next)), { rand: rec.used });
}

// ---------- fixtures ----------

let counter = 0;
const id = (p) => p + '_' + String(++counter).padStart(8, '0');

/** A stage with fields: spec = [type, props]. */
function stageOf(title, order, specs, over) {
  const st = T.newStage(Object.assign({ title, order }, over || {}), DANA, T0, { id: id('stg') });
  specs.forEach(([type, props]) => st.items.push(T.newItem(type, props, DANA, T0, { id: id('itm') })));
  return st;
}

function makeTemplates() {
  counter = 0;
  const plain = T.newTemplate({ name: 'רגיל', description: 'תיאור' }, DANA, T0, { id: 'tpl_plain001' });
  plain.stages = [
    stageOf('תכנון', 10, [
      ['text', { label: 'ענף', order: 10, access: { performers: ['dev'] } }],
      ['approval', { label: 'אישור', order: 20, config: { approvalMode: 'all' }, access: { performers: ['qa', 'dev'] } }],
      ['heading', { label: '', order: 5, config: { text: 'כותרת' } }],
      ['number', { label: 'כמות', order: 30, access: { performers: 'all' } }]
    ]),
    stageOf('שחרור', 20, [
      ['gonogo', { label: 'החלטה', order: 10, requirement: 'block', access: { performers: ['qa', 'dev'] } }],
      ['date', { label: 'מוסתר', order: 20, hidden: true, access: { performers: ['dev'] } }],
      ['list_table', { label: 'טבלה', order: 30, config: { columns: [{ id: 'col_a', label: 'A', kind: 'text' }] }, access: { performers: 'all' } }]
    ], { dependsOn: [{ stageId: 'stg_00000001', mode: 'warn' }] })
  ];
  plain.components = { cmp_bbbbbbbb: E.newElement({ order: 20, hidden: false }, DANA, T0), cmp_aaaaaaaa: E.newElement({ order: 10, hidden: false }, DANA, T0), cmp_cccccccc: E.newElement({ order: 5, hidden: true }, DANA, T0) };
  plain.rev = 4;

  const bare = T.newTemplate({ name: 'ריק' }, DANA, T0, { id: 'tpl_bare0001' });
  bare.stages = [stageOf('אחד', 10, [['textarea', { label: 'הערות', access: { performers: ['ops'] } }]])];
  delete bare.rev;

  const damaged = clone(plain);
  damaged.id = 'tpl_damaged1';
  damaged.stages[0].items.push(T.newItem('task', { label: 'פגום', order: 40, access: { performers: 'oops' } }, DANA, T0, { id: id('itm') }));
  const noAccess = T.newItem('status', { label: 'בלי מבצעים', order: 50 }, DANA, T0, { id: id('itm') });
  damaged.stages[1].items.push(noAccess);
  damaged.stages.push(stageOf('מוסתר', 30, [['text', { label: 'x', access: { performers: ['dev'] } }]], { hidden: true }));
  damaged.stages[1].items.push(T.newItem('text', { label: 'תצוגה בלבד חריג', order: 60, access: { performers: ['qa'] } }, DANA, T0, { id: id('itm') }));

  // the plain template after it grew: a new stage (one damaged and one hidden field), new fields in existing stages (one hidden), a new hidden stage, one stage-less-field changed label
  const grown = clone(plain);
  grown.id = 'tpl_grown0001';
  grown.stages[0].items.push(T.newItem('link', { label: 'קישור חדש', order: 40, access: { performers: ['dev'] } }, DANA, T0, { id: id('itm') }));
  grown.stages[0].items.push(T.newItem('text', { label: 'חדש מוסתר', order: 50, hidden: true, access: { performers: ['dev'] } }, DANA, T0, { id: id('itm') }));
  grown.stages[1].items.push(T.newItem('info', { label: '', order: 40, config: { text: 'מידע' } }, DANA, T0, { id: id('itm') }));
  grown.stages.push(stageOf('בדיקות', 30, [
    ['text', { label: 'מה נבדק', order: 10, access: { performers: ['qa'] } }],
    ['task', { label: 'פגום חדש', order: 20, access: { performers: 'oops' } }],
    ['date', { label: 'מוסתר חדש', order: 30, hidden: true, access: { performers: ['qa'] } }],
    ['heading', { label: '', order: 5, config: { text: 'בדיקות' } }]
  ]));
  grown.stages.push(stageOf('ארכיון פנימי', 40, [['text', { label: 'נסתר', access: { performers: ['dev'] } }]], { hidden: true }));
  return { plain, bare, damaged, grown };
}

/** A version made from a template by the JS, then reshaped by `edit`. */
function versionFrom(tpl, edit) {
  const doc = V.createVersionFromTemplate(clone(tpl), { name: 'גירסה', productId: 'prd_aaaa0001', versionNumber: '1.0', plannedRelease: '2026-12-20' }, DANA, T0, { rng: () => 0.123456, picks: { dev: ['usr_dev00001'] } });
  if (edit) edit(doc);
  return doc;
}

function makeVersions(t) {
  const full = versionFrom(t.plain);
  const noSecondStage = versionFrom(t.plain, (d) => { d.stages.pop(); });
  const missingItems = versionFrom(t.plain, (d) => { d.stages[0].items.splice(0, 2); d.stages[1].items = []; });
  const hiddenStage = versionFrom(t.plain, (d) => { d.stages[1].def.hidden = true; d.stages.push({ id: 'stg_extra0001', def: E.newElement({ title: 'פנימי', order: 99, description: '', dependsOn: [], hidden: false }, DANA, T0), items: [] }); });
  const moved = versionFrom(t.plain, (d) => { d.stages[1].items.push(d.stages[0].items.shift()); });
  const fromGrownPartial = versionFrom(t.grown, (d) => { d.stages.splice(2); d.stages[0].items.pop(); });
  return { full, noSecondStage, missingItems, hiddenStage, moved, fromGrownPartial };
}

// ---------- cases ----------

function createCases(t) {
  const metas = {
    full: { name: 'גבייה 4.2', versionNumber: '4.2.0', productId: 'prd_a1b2c3d4', tags: ['tag_aaaaaaaa'], plannedRelease: '2026-12-24', jiraLink: 'https://j/EPIC-1', notes: 'הערה', status: 'planning' },
    minimal: { name: 'מינימלי', versionNumber: '1', productId: 'prd_a1b2c3d4' },
    odd: { name: 'עם ערכים מוזרים', versionNumber: '2', productId: 'prd_a1b2c3d4', plannedRelease: null, notes: 5, tags: 'x', status: 'on_hold', ignored: 'x' },
    empty: {}
  };
  const picksList = [
    {},
    { dev: ['usr_dev00001'], qa: ['usr_qa000001', 'usr_qa000002'] },
    { dev: ['usr_dev00001', 'usr_dev00001', 'bad key', 'a:b', 5, null, '', 'UPPER'], ops: ['usr_ops00001'], nope: ['usr_x0000001'], qa: 'usr_qa000001' },
    { qa: [], dev: ['usr_dev00002'] },
    { ops: ['usr_ops00001'], dev: ['usr_dev00001'], qa: ['usr_qa000001'] }
  ];
  const out = [];
  let seed = 1000;
  [['plain', 'full'], ['plain', 'minimal'], ['plain', 'odd'], ['plain', 'empty'], ['bare', 'full'], ['damaged', 'minimal'], ['grown', 'full']].forEach(([tpl, meta]) => {
    picksList.forEach((picks, k) => {
      const actor = k === 3 ? { id: 'usr_noname001' } : DANA;
      out.push(Object.assign({ fn: 'createVersion', docName: tpl, meta: metas[meta], picks, actor, now: T1 },
        seeded(seed++, (rng) => V.createVersionFromTemplate(clone(t[tpl]), clone(metas[meta]), actor, T1, { rng, picks: clone(picks) }))));
    });
  });
  // no options at all
  out.push(Object.assign({ fn: 'createVersion', docName: 'plain', meta: metas.minimal, noPicks: true, actor: DANA, now: T1 }, seeded(seed++, (rng) => V.createVersionFromTemplate(clone(t.plain), clone(metas.minimal), DANA, T1, { rng }))));
  return out;
}

function nameCases() {
  const pairs = [
    ['prd_a1b2c3d4', '4.2.0'], ['prd_a1b2c3d4', ' 1 2\t3 '], ['prd:x', 'a/b\\c*d?e"f<g>h|i'], ['prd', 'tab\tnl\ncr\r'], ['prd', 'nbsp\u00a0ideo\u3000bom\ufeffnel\u0085z'],
    ['prd', 'ctl\u0001\u001f\u007f'], ['', ''], ['prd', 'עברית 1.0'], ['prd', 'ls\u2028ps\u2029nn\u202fmm\u205fen\u2003hair\u200a\u200bzw'], ['p r d', 'v 1']
  ];
  return pairs.map(([productId, versionNumber], k) => Object.assign({ fn: 'versionFileName', productId, versionNumber }, seeded(2000 + k, (rng) => V.versionFileName(productId, versionNumber, rng))));
}

function dupCases() {
  const mk = (file, state, productId, number) => (state === 'ok' ? { file, state, doc: { meta: { productId: { value: productId }, versionNumber: { value: number } } } } : { file, state });
  const entries = [mk('a.json', 'ok', 'prd_1', '1.0'), mk('b.json', 'corrupt', 'prd_1', '2.0'), mk('c.json', 'ok', 'prd_2', '2.0'), mk('d.json', 'ok', 'prd_1', '2.0'), mk('e.json', 'ok', 'prd_1', '2.0'), mk('f.json', 'newer')];
  return [['prd_1', '1.0'], ['prd_1', '2.0'], ['prd_2', '2.0'], ['prd_2', '1.0'], ['prd_1', ' 2.0'], ['prd_9', '9']]
    .map(([p, n]) => Object.assign({ fn: 'findDuplicate', entries, productId: p, versionNumber: n }, capture(() => V.findDuplicate(clone(entries), p, n))))
    .concat([Object.assign({ fn: 'findDuplicate', entries: [], productId: 'p', versionNumber: '1' }, capture(() => V.findDuplicate([], 'p', '1')))]);
}

function validateCases() {
  const ok = { name: 'x', versionNumber: '1', productId: 'prd_a', templateId: 'tpl_a' };
  const inputs = [
    ok, Object.assign({}, ok, { plannedRelease: '2026-12-24' }), {}, { name: '  ', versionNumber: '\t', productId: '', templateId: '' }, Object.assign({}, ok, { plannedRelease: '2026-02-29' }),
    Object.assign({}, ok, { plannedRelease: '2024-02-29' }), Object.assign({}, ok, { plannedRelease: '2100-02-29' }), Object.assign({}, ok, { plannedRelease: '2000-02-29' }), Object.assign({}, ok, { plannedRelease: '2026-13-01' }),
    Object.assign({}, ok, { plannedRelease: '2026-00-10' }), Object.assign({}, ok, { plannedRelease: '2026-04-31' }), Object.assign({}, ok, { plannedRelease: '2026-4-3' }), Object.assign({}, ok, { plannedRelease: '2026-12-24\n' }),
    Object.assign({}, ok, { plannedRelease: '2026-12-24T00:00:00Z' }), Object.assign({}, ok, { plannedRelease: '٢٠٢٦-١٢-٢٤' }), Object.assign({}, ok, { plannedRelease: '0000-01-01' }), Object.assign({}, ok, { plannedRelease: '9999-12-31' }),
    Object.assign({}, ok, { plannedRelease: '2026-12-32' }), Object.assign({}, ok, { plannedRelease: '2026-12-00' }), Object.assign({}, ok, { plannedRelease: 'soon' }), Object.assign({}, ok, { plannedRelease: '' }), Object.assign({}, ok, { plannedRelease: null }),
    { name: 5, versionNumber: 0, productId: 'p', templateId: 't' }, { name: 'a\u00a0', versionNumber: '\u3000', productId: 'p', templateId: 't' }
  ];
  return inputs.map((input) => Object.assign({ fn: 'validateNewVersion', input }, capture(() => VE.validateNewVersion(clone(input)))));
}

function pullCases(t, v) {
  const out = [];
  const pairs = [['full', 'plain'], ['noSecondStage', 'plain'], ['missingItems', 'plain'], ['hiddenStage', 'plain'], ['moved', 'plain'], ['full', 'grown'], ['noSecondStage', 'grown'], ['missingItems', 'grown'], ['fromGrownPartial', 'grown'], ['full', 'damaged'], ['missingItems', 'damaged'], ['full', 'bare']];
  pairs.forEach(([vn, tn]) => [false, true].forEach((includeHidden) => {
    out.push(Object.assign({ fn: 'pullDiff', versionName: vn, templateName: tn, includeHidden }, capture(() => V.pullDiff(clone(v[vn]), clone(t[tn]), includeHidden ? { includeHidden: true } : undefined))));
  }));
  out.push(Object.assign({ fn: 'pullDiff', versionName: 'full', templateName: 'grown', noOpts: true }, capture(() => V.pullDiff(clone(v.full), clone(t.grown)))));

  const g = { item: (s, i) => t.grown.stages[s].items[i].id };
  const gs = t.grown.stages;
  const selections = [
    { name: 'empty object', sel: {} },
    { name: 'empty arrays', sel: { stageIds: [], itemIds: [] } },
    { name: 'new stage only', sel: { stageIds: [gs[2].id] } },
    { name: 'new stage + explicit fields', sel: { stageIds: [gs[2].id], itemIds: [gs[2].items[0].id, gs[2].items[1].id] } },
    { name: 'new stage + hidden + damaged fields', sel: { stageIds: [gs[2].id], itemIds: gs[2].items.map((i) => i.id) } },
    { name: 'fields without their stage', sel: { itemIds: gs[2].items.map((i) => i.id) } },
    { name: 'new fields of existing stages', sel: { itemIds: [g.item(0, 4), g.item(0, 5), g.item(1, 3)] } },
    { name: 'everything', sel: { stageIds: [gs[2].id, gs[3].id], itemIds: [].concat(gs[0].items.map((i) => i.id), gs[1].items.map((i) => i.id), gs[2].items.map((i) => i.id), gs[3].items.map((i) => i.id)) } },
    { name: 'hidden stage', sel: { stageIds: [gs[3].id] } },
    { name: 'unknown ids', sel: { stageIds: ['stg_nope0000'], itemIds: ['itm_nope0000'] } },
    { name: 'stageIds only empty', sel: { stageIds: [] } },
    { name: 'itemIds only empty', sel: { itemIds: [] } }
  ];
  [['full', 'grown'], ['noSecondStage', 'grown'], ['missingItems', 'grown'], ['fromGrownPartial', 'grown'], ['noSecondStage', 'plain'], ['missingItems', 'plain'], ['moved', 'plain'], ['hiddenStage', 'plain']].forEach(([vn, tn]) => {
    selections.forEach(({ name, sel }) => {
      out.push(Object.assign({ fn: 'applyPull', versionName: vn, templateName: tn, selName: name, selection: sel, rand: [] }, capture(() => {
        const session = S.createSession(clone(v[vn]), { actor: DANA, now: () => T1 });
        const result = V.applyPull(session, clone(t[tn]), clone(sel), DANA, T1);
        return { result, dirty: session.dirty };
      })));
    });
  });
  return out;
}

/** A version whose stage א was made to wait for stage ב, and its template after it grew a field in ב that waits for א's field (and one that does not). */
function loopedDocs(templates, versions) {
  const tpl = T.newTemplate({ name: 'מעגל' }, DANA, T0, { id: 'tpl_looped01' });
  const task = (itemId, label, order, deps) => T.newItem('task', { label, order, requirement: 'block', dependsOn: deps || [], access: { performers: ['qa'] } }, DANA, T0, { id: itemId });
  const stage = (stageId, title, order, items) => Object.assign(T.newStage({ title, order }, DANA, T0, { id: stageId }), { items });
  tpl.stages = [stage('stg_loopa001', 'א', 10, [task('itm_loopa001', 'אחד', 10)]), stage('stg_loopb001', 'ב', 20, [task('itm_loopb001', 'שתיים', 10)])];
  const version = seeded(1900, (rng) => V.createVersionFromTemplate(clone(tpl), { name: 'ג', versionNumber: '1', productId: 'prd_a1b2c3d4' }, DANA, T0, { rng })).value;
  version.stages[0].def.dependsOn = [{ stageId: 'stg_loopb001', mode: 'block' }];
  const grownLoop = clone(tpl);
  const onOne = [{ itemId: 'itm_loopa001', mode: 'block' }];
  grownLoop.stages[1].items.push(task('itm_loopc001', 'סוגר', 20, onOne), task('itm_loopd001', 'אחרי', 30, [{ itemId: 'itm_loopc001', mode: 'warn' }]));
  grownLoop.stages.push(stage('stg_loopc001', 'ג', 30, [task('itm_loope001', 'חדש', 10, onOne)]));
  templates.looped = grownLoop;
  versions.looped = version;
}

/** applyPull over the looped pair: the offending field is skipped with 'dependency-cycle'. */
function loopCases(t, v) {
  const sel = { stageIds: ['stg_loopc001'], itemIds: ['itm_loopc001', 'itm_loopd001', 'itm_loope001'] };
  return [Object.assign({ fn: 'applyPull', versionName: 'looped', templateName: 'looped', selName: 'loop', selection: sel, rand: [] }, capture(() => {
    const session = S.createSession(clone(v.looped), { actor: DANA, now: () => T1 });
    const result = V.applyPull(session, clone(t.looped), clone(sel), DANA, T1);
    return { result, dirty: session.dirty };
  }))];
}

function holderCases(app) {
  const users = {
    schemaVersion: 1,
    users: {
      usr_a0000001: E.newElement({ name: 'א', nationalId: '1', roles: ['qa'], hidden: false }, DANA, T0),
      usr_b0000001: E.newElement({ name: 'ב', nationalId: '2', roles: ['qa', 'dev'], hidden: true }, DANA, T0),
      usr_c0000001: E.newElement({ name: 'ג', nationalId: '3', roles: ['dev'], hidden: false, status: 'pending' }, DANA, T0),
      usr_d0000001: E.newElement({ name: 'ד', nationalId: '4', positions: ['dev', 'qa'], roles: ['ops'], hidden: false, status: 'active' }, DANA, T0),
      usr_e0000001: E.newElement({ name: 'ה', nationalId: '5', roles: [], hidden: false, status: 'rejected' }, DANA, T0),
      usr_f0000001: E.newElement({ name: 'ו', nationalId: '6', hidden: false, status: 'provisioned' }, DANA, T0),
      usr_g0000001: E.newElement({ name: 'ז', nationalId: '7', roles: ['dev'], hidden: false, status: 'weird' }, DANA, T0),
      usr_h0000001: E.newElement({ name: 'ח', nationalId: '8', roles: ['ops', 'qa'], hidden: false }, DANA, T0)
    }
  };
  const chips = app.VT.ui.teamChips;
  const ctx = { usersDoc: users, settings: {} };
  const out = [];
  ['qa', 'dev', 'ops', 'nope'].forEach((pos) => out.push(Object.assign({ fn: 'holders', usersDoc: users, positionId: pos }, capture(() => chips.holders(ctx, pos)))));
  // managerPicker computes its choices inline (not callable without the dialog): the same filter over the same model functions
  const pickerChoices = (skip) => Object.keys(users.users).filter((uid) => !users.users[uid].hidden && app.VT.users.statusOf(users.users[uid]) === 'active' && skip.indexOf(uid) === -1).map((uid) => ({ id: uid, label: users.users[uid].name }));
  [[], ['usr_a0000001', 'usr_h0000001'], ['usr_nobody001']].forEach((skip) => out.push(Object.assign({ fn: 'managerCandidates', usersDoc: users, skip }, capture(() => pickerChoices(skip)))));
  out.push({ fn: 'holdsCheck', usersDoc: users, checks: [['usr_a0000001', 'qa'], ['usr_a0000001', 'dev'], ['usr_d0000001', 'dev'], ['usr_d0000001', 'ops'], ['usr_zzzz0001', 'qa']], value: [['usr_a0000001', 'qa'], ['usr_a0000001', 'dev'], ['usr_d0000001', 'dev'], ['usr_d0000001', 'ops'], ['usr_zzzz0001', 'qa']].map(([u, p]) => chips.holds(ctx, u, p)) });
  return out;
}

async function main() {
  const templates = makeTemplates();
  const versions = makeVersions(templates);
  loopedDocs(templates, versions);
  const app = await H.boot({});
  const docs = Object.assign({ env: { actor: DANA, t0: T0, t1: T1 } }, templates, { versions });
  const cases = [].concat(createCases(templates), nameCases(), dupCases(), validateCases(), pullCases(templates, versions), loopCases(templates, versions), holderCases(app));
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/versionCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to versions.js createVersionFromTemplate/versionFileName/findDuplicate/pullDiff/applyPull, versionEdit.validateNewVersion, teamChips.holders, templates/versionComponents copy)') + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('versions.json: ' + cases.length + ' cases');
}

main().catch((e) => { console.error(e); process.exit(1); });
