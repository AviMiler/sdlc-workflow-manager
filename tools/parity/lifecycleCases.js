// Lifecycle parity fixture generator (docs/MCP_STAGE4_PLAN.md §4): runs compute.lifecycleMoves for every kind of stored status and versions.changeStatus (status change through the release gate, over a real editing session) on versions with the gate in every mode, blocking / warning / complete / hidden fields, with and without the user's confirmation; writes input + JS result to server/tests/parity/lifecycle.json. Usage: TZ=Asia/Jerusalem node tools/parity/lifecycleCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'lifecycle.json');
const C = require(path.join(ROOT, 'js/model/compute.js'));
const V = require(path.join(ROOT, 'js/model/versions.js'));
const S = require(path.join(ROOT, 'js/core/session.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const { DANA, T0, T1, makeVersionDoc } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

if (new Date('2026-12-19T22:30:00.000Z').getDate() !== 20) throw new Error('Run with TZ=Asia/Jerusalem (the C# tests run in that zone)');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

const items = (doc) => doc.stages.reduce((all, st) => all.concat(st.items), []);
const byId = (doc, id) => items(doc).find((i) => i.id === id);
const setDef = (doc, id, patch) => { const it = byId(doc, id); it.def = E.applyChange(it.def, Object.assign({}, E.contentOf(it.def), patch), DANA, T0, ''); };
const setValue = (doc, id, content) => { byId(doc, id).value = E.newElement(content, DANA, T0); };

/** The sample version with the gate mode and edits of one variant. */
function variant(name) {
  const doc = makeVersionDoc();
  const gate = (mode) => { doc.rules = E.newElement({ releaseGate: mode, requireNoteOnOverride: true }, DANA, T0); };
  const completeAll = () => {
    setValue(doc, 'itm_task0001', { data: { done: true }, na: null });
    setValue(doc, 'itm_text0001', { data: { text: 'main' }, na: null });
    setValue(doc, 'itm_appr0001', { data: { decision: 'approved', comment: '' }, na: null });
    setValue(doc, 'itm_chk00001', { data: {}, na: null });
    byId(doc, 'itm_chk00001').value.entries = { ent_login001: E.newElement({ data: { checked: true } }, DANA, T0), ent_logs0001: E.newElement({ data: { checked: true } }, DANA, T0) };
    setDef(doc, 'itm_gng00001', { requirement: 'optional' });
  };
  switch (name) {
    case 'warn-incomplete': break;
    case 'enforce-incomplete': gate('enforce'); break;
    case 'enforce-only-warn-level': gate('enforce'); setValue(doc, 'itm_task0001', { data: { done: true }, na: null }); setValue(doc, 'itm_appr0001', { data: { decision: 'approved', comment: '' }, na: null }); setDef(doc, 'itm_gng00001', { requirement: 'optional' }); break;
    case 'off-incomplete': gate('off'); break;
    case 'no-rules-element': delete doc.rules; break;
    case 'warn-complete': completeAll(); break;
    case 'enforce-complete': gate('enforce'); completeAll(); break;
    case 'enforce-hidden-blockers': gate('enforce'); setDef(doc, 'itm_task0001', { hidden: true }); setDef(doc, 'itm_appr0001', { hidden: true }); setDef(doc, 'itm_gng00001', { hidden: true }); break;
    case 'enforce-hidden-stage': gate('enforce'); doc.stages[1].def = E.applyChange(doc.stages[1].def, Object.assign({}, E.contentOf(doc.stages[1].def), { hidden: true }), DANA, T0, ''); break;
    case 'enforce-na-complete': gate('enforce'); setDef(doc, 'itm_task0001', { allowNA: true }); setValue(doc, 'itm_task0001', { data: {}, na: { reason: 'not needed' } }); break;
    case 'enforce-na-blank': gate('enforce'); setDef(doc, 'itm_task0001', { allowNA: true }); setValue(doc, 'itm_task0001', { data: {}, na: { reason: '  ' } }); break;
    case 'released-already': doc.meta.status = E.newElement({ value: 'released' }, DANA, T0); break;
    default: throw new Error(name);
  }
  return doc;
}

const VARIANTS = ['warn-incomplete', 'enforce-incomplete', 'enforce-only-warn-level', 'off-incomplete', 'no-rules-element', 'warn-complete', 'enforce-complete', 'enforce-hidden-blockers', 'enforce-hidden-stage', 'enforce-na-complete', 'enforce-na-blank', 'released-already'];
const STATUSES = ['released', 'on_hold', 'planning', 'cancelled', 'development', 'whatever'];

function moveCases() {
  return ['planning', 'development', 'testing', 'ready', 'on_hold', 'released', 'cancelled', 'whatever', '', null, undefined, 5]
    .map((status) => Object.assign({ fn: 'lifecycleMoves', status }, capture(() => C.lifecycleMoves(status))));
}

function changeCases() {
  const out = [];
  VARIANTS.forEach((docName) => STATUSES.forEach((to) => [false, true].forEach((confirmed) => [undefined, 'because'].forEach((note) => {
    if (note && (confirmed || docName !== 'warn-incomplete')) return; // the note only needs one pass per status
    out.push(Object.assign({ fn: 'changeStatus', docName, to, confirmed, note }, capture(() => {
      const session = S.createSession(variant(docName), { actor: DANA, now: () => T1 });
      const opts = { confirmed };
      if (note) opts.note = note;
      const result = V.changeStatus(session, to, opts);
      return { result, dirty: session.dirty, status: session.working.meta.status.value };
    })));
  }))));
  return out;
}

function main() {
  const cases = [].concat(moveCases(), changeCases());
  const docs = {};
  VARIANTS.forEach((n) => { docs[n] = variant(n); });
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/lifecycleCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to compute.lifecycleMoves, versions.changeStatus or rules.releaseGate)') + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('lifecycle.json: ' + cases.length + ' cases');
}

main();
