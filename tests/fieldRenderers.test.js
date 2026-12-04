// Tests for js/ui/fieldRenderers.js + fieldWidgets.js: the 26 value editors keep the env contract (setData/setEntry/decide) and reflect state in their own widgets.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { boot, flush, click, typeInto, modalBtn, modalOpen } = H;

// objects built inside the app's vm realm have another prototype: copy them before deepStrictEqual
const plain = (x) => JSON.parse(JSON.stringify(x));

/** Boots the app scripts and returns a renderer entry point over a mutable fake item; env calls are recorded. */
async function setup(type, config, data, entries, envOver) {
  const app = await boot();
  const VT = app.VT;
  const item = { id: 'itm_x', def: { type, label: 'L', config: config || {} }, value: { data: data || {}, entries: entries || {}, na: null } };
  // who approves is the field's performers (its access element): the fixtures name them with config.role / config.roles, moved out of the config here
  const performers = config && config.role ? [config.role] : (config && config.roles) || [];
  if (config) { delete config.role; delete config.roles; }
  if (performers.length) item.access = { rev: 1, performers };
  const calls = [];
  const env = Object.assign({
    ctx: { settings: { roles: { list: [{ id: 'qa', name: 'QA' }, { id: 'dba', name: 'DBA' }] } }, usersDoc: { users: {} } },
    item: () => item,
    setData(partial, note) { calls.push(['data', plain(partial), note]); item.value.data = VT.versionEdit.mergeData(item.value.data, partial); },
    setEntry(key, partial, note) {
      calls.push(['entry', key, plain(partial), note]);
      const cur = (item.value.entries[key] && item.value.entries[key].data) || {};
      item.value.entries[key] = { data: VT.versionEdit.mergeData(cur, partial) };
    },
    decide(input) { calls.push(['decide', plain(input)]); return { ok: true }; },
    performReadOnly: false,
    canActForSlot: () => true
  }, envOver || {});
  const el = VT.ui.fieldRenderers.render(item, env);
  return { app, el, item, env, calls };
}

const buttons = (el) => findAll(el, (n) => n.tag === 'button');
const checks = (el) => findAll(el, (n) => n.tag === 'input' && n.attrs.type === 'checkbox');
const withClass = (el, cls) => findAll(el, (n) => n.nodeType === 1 && String(n.className).split(' ').indexOf(cls) !== -1);

test('task renders a real checkbox that reflects the saved value and reports changes through setData', async () => {
  const off = await setup('task', {}, {});
  assert.strictEqual(checks(off.el).length, 1);
  assert.strictEqual(checks(off.el)[0].checked, false);
  const box = checks(off.el)[0];
  box.checked = true;
  fire(box, 'change');
  assert.deepStrictEqual(off.calls, [['data', { done: true }, undefined]]);
  const on = await setup('task', {}, { done: true });
  assert.strictEqual(checks(on.el)[0].checked, true);
  assert.match(textOf(on.el), /בוצע/);
});

test('status is a segmented control with one pressed segment; picking another sets the status and moves the mark', async () => {
  const r = await setup('status', { requireNoteOnBlocked: true }, { status: 'in_progress' });
  const seg = (label) => byText(r.el, 'button', label);
  assert.strictEqual(buttons(r.el).length, 4);
  assert.strictEqual(seg('בתהליך').attrs['aria-checked'], 'true');
  assert.strictEqual(seg('הושלם').attrs['aria-checked'], 'false');
  click(seg('הושלם'));
  assert.deepStrictEqual(r.calls, [['data', { status: 'done' }, undefined]]);
  assert.strictEqual(seg('הושלם').attrs['aria-checked'], 'true');
  assert.strictEqual(seg('בתהליך').attrs['aria-checked'], 'false');
});

test('status defaults to "not started" when empty, and each state has its own tone class', async () => {
  const r = await setup('status', {}, {});
  assert.strictEqual(byText(r.el, 'button', 'לא התחיל').attrs['aria-checked'], 'true');
  const tones = buttons(r.el).map((b) => String(b.className).split(' ').find((c) => c.indexOf('tone-') === 0));
  assert.deepStrictEqual(tones, ['tone-muted', 'tone-primary', 'tone-danger', 'tone-ok']);
});

test('status "blocked" with requireNoteOnBlocked asks for a reason: confirming saves it as the note, cancelling keeps the old state', async () => {
  const r = await setup('status', { requireNoteOnBlocked: true }, { status: 'in_progress' });
  click(byText(r.el, 'button', 'חסום'));
  assert.strictEqual(modalOpen(r.app), true);
  assert.deepStrictEqual(r.calls, []);
  click(modalBtn(r.app, 'ביטול'));
  await flush();
  assert.deepStrictEqual(r.calls, []);
  assert.strictEqual(byText(r.el, 'button', 'בתהליך').attrs['aria-checked'], 'true');

  click(byText(r.el, 'button', 'חסום'));
  typeInto(findAll(r.app.$('modal-root'), (n) => n.tag === 'input')[0], 'ממתין לסביבה');
  click(modalBtn(r.app, 'אישור'));
  await flush();
  assert.deepStrictEqual(r.calls, [['data', { status: 'blocked' }, 'ממתין לסביבה']]);
  assert.strictEqual(byText(r.el, 'button', 'חסום').attrs['aria-checked'], 'true');
});

test('status "blocked" without requireNoteOnBlocked is applied immediately', async () => {
  const r = await setup('status', { requireNoteOnBlocked: false }, {});
  click(byText(r.el, 'button', 'חסום'));
  assert.deepStrictEqual(r.calls, [['data', { status: 'blocked' }, undefined]]);
  assert.strictEqual(modalOpen(r.app), false);
});

const CHK = { entries: [{ id: 'ent_a', label: 'כניסה' }, { id: 'ent_b', label: 'לוגים' }] };

test('checklist: each entry is a checkbox bound to setEntry, and the "n/m" progress follows the clicks', async () => {
  const r = await setup('checklist', CHK, {}, { ent_a: { data: { checked: true } } });
  const [a, b] = checks(r.el);
  assert.strictEqual(a.checked, true);
  assert.strictEqual(b.checked, false);
  assert.strictEqual(textOf(withClass(r.el, 'check-progress')[0]).trim(), '1/2');
  b.checked = true;
  fire(b, 'change');
  assert.deepStrictEqual(r.calls, [['entry', 'ent_b', { checked: true }, undefined]]);
  assert.strictEqual(textOf(withClass(r.el, 'check-progress')[0]).trim(), '2/2');
  a.checked = false;
  fire(a, 'change');
  assert.strictEqual(textOf(withClass(r.el, 'check-progress')[0]).trim(), '1/2');
  assert.strictEqual(withClass(r.el, 'check-fill')[0].style.width, '50%');
});

test('multiselect shows toggle chips: pressed state from the value, a click adds or removes that option through setData', async () => {
  const cfg = { options: [{ id: 'o1', label: 'א' }, { id: 'o2', label: 'ב' }, { id: 'o3', label: 'ג' }] };
  const r = await setup('multiselect', cfg, { selected: ['o1'] });
  const chip = (l) => byText(r.el, 'button', l);
  assert.strictEqual(chip('א').attrs['aria-pressed'], 'true');
  assert.strictEqual(chip('ב').attrs['aria-pressed'], 'false');
  click(chip('ג'));
  assert.deepStrictEqual(r.calls[0], ['data', { selected: ['o1', 'o3'] }, undefined]);
  assert.strictEqual(chip('ג').attrs['aria-pressed'], 'true');
  click(chip('א'));
  assert.deepStrictEqual(r.calls[1], ['data', { selected: ['o3'] }, undefined]);
  assert.strictEqual(chip('א').attrs['aria-pressed'], 'false');
  click(chip('ג'));
  assert.deepStrictEqual(r.calls[2], ['data', { selected: [] }, undefined]);
});

test('testResults: four number inputs write their own key; the stacked bar and summary follow the numbers', async () => {
  const r = await setup('testResults', { maxFailed: 0 }, { passed: 8, failed: 2, blocked: 0, total: 10 });
  const inputsOf = findAll(r.el, (n) => n.tag === 'input');
  assert.strictEqual(inputsOf.length, 4);
  const widths = () => ['tr-pass', 'tr-fail', 'tr-block'].map((c) => withClass(r.el, c).filter((n) => n.tag === 'span' && n.style.width !== undefined)[0].style.width);
  assert.deepStrictEqual(Array.from(widths()), ['80%', '20%', '0%']);
  assert.match(textOf(withClass(r.el, 'tr-summary')[0]), /80%/);
  const failed = inputsOf[1];
  failed.value = '0';
  fire(failed, 'change');
  assert.deepStrictEqual(r.calls, [['data', { failed: 0 }, undefined]]);
  assert.deepStrictEqual(Array.from(widths()), ['80%', '0%', '0%']);
});

test('testResults with nothing entered shows an empty bar and a neutral summary instead of NaN', async () => {
  const r = await setup('testResults', {}, {});
  assert.doesNotMatch(textOf(r.el), /NaN/);
  assert.match(textOf(withClass(r.el, 'tr-summary')[0]), /טרם/);
});

test('link: the "open" anchor appears only for http(s) addresses and follows typing; drive paths never become links', async () => {
  const r = await setup('link', {}, { url: 'M:\\docs\\x.docx' });
  const anchor = findAll(r.el, (n) => n.tag === 'a')[0];
  assert.strictEqual(anchor.hidden, true);
  const url = findAll(r.el, (n) => n.tag === 'input')[0];
  typeInto(url, 'https://wiki/x');
  assert.deepStrictEqual(r.calls, [['data', { url: 'https://wiki/x' }, undefined]]);
  assert.strictEqual(anchor.hidden, false);
  assert.strictEqual(anchor.attrs.href, 'https://wiki/x');
  assert.strictEqual(anchor.attrs.rel, 'noopener noreferrer');
  typeInto(url, 'javascript:alert(1)');
  assert.strictEqual(anchor.hidden, true);
  assert.strictEqual(anchor.attrs.href, undefined, 'a stale web href must not survive an invalid url');
});

test('number shows its unit next to the input', async () => {
  const r = await setup('number', { unit: 'ms' }, { number: 5 });
  assert.match(textOf(r.el), /ms/);
  assert.strictEqual(findAll(r.el, (n) => n.tag === 'input')[0].value, '5');
});

test('approval card: shows the pending state and the role hint; a refused decision shows the reason and leaves the state alone', async () => {
  const r = await setup('approval', { role: 'qa', requireCommentOnReject: true }, {}, {}, { decide: () => ({ ok: false, reason: 'role' }) });
  assert.match(textOf(r.el), /ממתין/);
  assert.match(textOf(r.el), /נדרש אישור של אחד מ: QA/);
  click(byText(r.el, 'button', 'אשר'));
  assert.match(textOf(r.el), /אינך משובץ לתפקיד שמבצע את השדה/);
  assert.match(textOf(r.el), /ממתין/);
});

test('approval card: after an accepted decision the card shows the new state with the matching badge and keeps the comment', async () => {
  const r = await setup('approval', { role: 'qa' }, {});
  r.env.decide = (input) => { r.item.value.data = { decision: input.decision, comment: input.comment }; return { ok: true }; };
  typeInto(findAll(r.el, (n) => n.tag === 'input')[0], 'נבדק');
  click(byText(r.el, 'button', 'דחה'));
  assert.match(textOf(r.el), /נדחה/);
  assert.strictEqual(withClass(r.el, 'badge-rejected').length, 1);
  assert.strictEqual(withClass(r.el, 'badge-ok').length, 0);
  assert.strictEqual(findAll(r.el, (n) => n.tag === 'input')[0].value, 'נבדק');
});

test('approval of kind "all": one row per position with "אושר על ידי <name>", enabled only for the slots the user may act for; the hint says every position must approve', async () => {
  const r = await setup('approval', { roles: ['qa', 'dba'], approvalMode: 'all' }, {}, { qa: { by: { id: 'u1', name: 'דנה' }, data: { decision: 'approved' } } },
    { canActForSlot: (key) => key === 'dba' });
  assert.match(textOf(r.el), /נדרש אישור של כל התפקידים: QA, DBA/);
  const rows = withClass(r.el, 'approval-slot');
  assert.strictEqual(rows.length, 2);
  assert.match(textOf(rows[0]), /אושר על ידי דנה/);
  assert.ok(buttons(rows[0]).every((b) => b.disabled), 'the QA slot is not one of the user slots');
  assert.ok(buttons(rows[1]).every((b) => !b.disabled));
  click(byText(rows[1], 'button', 'אשר'));
  assert.deepStrictEqual(r.calls, [['decide', { entryKey: 'dba', decision: 'approved', comment: '' }]]);
});

test('approval of kind "any" is one box with the hint; it is disabled while the user is not a performer (performReadOnly)', async () => {
  const r = await setup('approval', { roles: ['qa', 'dba'] }, {}, {}, { performReadOnly: true });
  assert.strictEqual(withClass(r.el, 'approval-slot').length, 0);
  assert.match(textOf(r.el), /נדרש אישור של אחד מ: QA, DBA/);
  assert.ok(buttons(r.el).filter((b) => /אשר|דחה|אפס/.test(textOf(b))).every((b) => b.disabled));
});

test('go/no-go: one row per position of the field, each voting through decide with its own entryKey; a slot the user may not act for is disabled', async () => {
  const r = await setup('gonogo', { roles: ['qa', 'dba'] }, {}, {}, { canActForSlot: (key) => key === 'dba' });
  const rows = withClass(r.el, 'list-row');
  assert.strictEqual(rows.length, 2);
  assert.ok(buttons(rows[0]).every((b) => b.disabled));
  click(byText(rows[1], 'button', 'No-Go'));
  assert.deepStrictEqual(r.calls, [['decide', { entryKey: 'dba', vote: 'no_go', comment: '' }]]);
});

test('heading and info render their text; a warning info gets the warning style', async () => {
  const h = await setup('heading', { text: 'שלב ההכנה' }, {});
  assert.match(textOf(h.el), /שלב ההכנה/);
  const info = await setup('info', { text: 'שימו לב', tone: 'info' }, {});
  const warn = await setup('info', { text: 'סכנה', tone: 'warning' }, {});
  assert.strictEqual(String(info.el.className).indexOf('callout-warning'), -1);
  assert.ok(String(warn.el.className).indexOf('callout-warning') !== -1);
  assert.match(textOf(warn.el), /סכנה/);
});

test('every catalog type still has a renderer and an unknown type gets an explanatory note', async () => {
  const app = await boot();
  const ids = Array.from(app.VT.fieldTypes.catalog().map((t) => t.id)).sort();
  assert.deepStrictEqual(Object.keys(app.VT.ui.fieldRenderers.RENDERERS).sort(), ids);
  const el = app.VT.ui.fieldRenderers.render({ id: 'i', def: { type: 'mystery', config: {} } }, {});
  assert.match(textOf(el), /סוג שדה לא מוכר/);
});

test('hidden options and checklist entries are not offered, except one that is already chosen (its value stays readable)', async () => {
  const opts = [{ id: 'o1', label: 'גלוי' }, { id: 'o2', label: 'מוסתר', hidden: true }, { id: 'o3', label: 'מוסתר ונבחר', hidden: true }];
  const sel = await setup('select', { options: opts }, { selected: 'o3' });
  assert.deepStrictEqual(findAll(sel.el, (n) => n.tag === 'option').map(textOf), ['— בחרו —', 'גלוי', 'מוסתר ונבחר']);
  const multi = await setup('multiselect', { options: opts, min: 1 }, { selected: ['o3'] });
  assert.deepStrictEqual(buttons(multi.el).map(textOf), ['גלוי', 'מוסתר ונבחר']);
  const entries = [{ id: 'ent_a', label: 'גלוי' }, { id: 'ent_b', label: 'מוסתר', hidden: true }, { id: 'ent_c', label: 'מוסתר ומסומן', hidden: true }];
  const chk = await setup('checklist', { entries }, {}, { ent_c: { data: { checked: true } } });
  assert.deepStrictEqual(withClass(chk.el, 'check-text').map(textOf), ['גלוי', 'מוסתר ומסומן']);
  assert.strictEqual(checks(chk.el).length, 2);
});
