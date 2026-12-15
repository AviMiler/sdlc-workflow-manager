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
  fire(failed, 'input');
  assert.deepStrictEqual(r.calls, [['data', { failed: 0 }, undefined]]);
  assert.deepStrictEqual(Array.from(widths()), ['80%', '0%', '0%']);
});

test('testResults with nothing entered shows an empty bar and a neutral summary instead of NaN', async () => {
  const r = await setup('testResults', {}, {});
  assert.doesNotMatch(textOf(r.el), /NaN/);
  assert.match(textOf(withClass(r.el, 'tr-summary')[0]), /טרם/);
});

const anchorsOf = (el) => findAll(el, (n) => n.tag === 'a');
const hiddenUp = (n, top) => { for (let x = n; x && x !== top; x = x.parent) if (x.hidden) return true; return false; };
const shownInputs = (el) => findAll(el, (n) => n.tag === 'input' && !hiddenUp(n, el));
const copyOf = (el) => withClass(el, 'link-copy')[0];

test('link: a valid url is a button labelled with the caption (else the host) that opens in a new window', async () => {
  const noCaption = await setup('link', {}, { url: 'https://jira.corp:8443/X-1' });
  const a = anchorsOf(noCaption.el)[0];
  assert.strictEqual(textOf(a).trim(), 'jira.corp');
  assert.strictEqual(a.attrs.href, 'https://jira.corp:8443/X-1');
  assert.strictEqual(a.attrs.target, '_blank');
  assert.strictEqual(a.attrs.rel, 'noopener noreferrer');
  assert.ok(String(a.className).split(' ').indexOf('btn') !== -1, 'styled as a button');
  assert.strictEqual(shownInputs(noCaption.el).length, 0, 'no typing inside the button: the inputs are hidden');
  assert.match(textOf(withClass(noCaption.el, 'link-print')[0]), /https:\/\/jira\.corp:8443\/X-1/, 'print shows the url text');
  const caption = await setup('link', {}, { url: 'https://wiki/x', label: 'הוויקי' });
  assert.strictEqual(textOf(anchorsOf(caption.el)[0]).trim(), 'הוויקי');
});

test('link: "שינוי" exists only for editors and reveals url + caption inputs; typing is saved as typed through setData; "סיום" returns to the button', async () => {
  const ro = await setup('link', {}, { url: 'https://wiki/x' }, {}, { performReadOnly: true });
  assert.strictEqual(byText(ro.el, 'button', 'שינוי'), undefined);
  assert.strictEqual(anchorsOf(ro.el).length, 1);
  const ro2 = await setup('link', {}, { url: 'https://wiki/x' }, {}, { readOnly: true });
  assert.strictEqual(byText(ro2.el, 'button', 'שינוי'), undefined);

  const r = await setup('link', {}, { url: 'https://wiki/x' });
  click(byText(r.el, 'button', 'שינוי'));
  assert.strictEqual(shownInputs(r.el).length, 2);
  const url = shownInputs(r.el)[0];
  typeInto(url, ' https://wiki/y ');
  assert.deepStrictEqual(r.calls, [['data', { url: ' https://wiki/y ' }, undefined]]);
  click(byText(r.el, 'button', 'סיום'));
  assert.strictEqual(shownInputs(r.el).length, 0);
  assert.strictEqual(anchorsOf(r.el)[0].attrs.href, 'https://wiki/y');
});

test('link: "ביטול" restores the value saved before "שינוי"', async () => {
  const r = await setup('link', {}, { url: 'https://wiki/x', label: 'א' });
  click(byText(r.el, 'button', 'שינוי'));
  typeInto(shownInputs(r.el)[0], 'M:\\other');
  click(byText(r.el, 'button', 'ביטול'));
  assert.strictEqual(r.item.value.data.url, 'https://wiki/x');
  assert.strictEqual(anchorsOf(r.el)[0].attrs.href, 'https://wiki/x');
});

test('link: an empty value is a plain pair of inputs for editors, and "—" with no inputs for a read-only user', async () => {
  const r = await setup('link', {}, {});
  assert.strictEqual(shownInputs(r.el).length, 2);
  assert.strictEqual(anchorsOf(r.el).length, 0);
  typeInto(shownInputs(r.el)[0], 'https://wiki/x');
  assert.strictEqual(shownInputs(r.el).length, 2, 'typing never swaps the input for the button under the cursor');
  const ro = await setup('link', {}, {}, {}, { performReadOnly: true });
  assert.strictEqual(shownInputs(ro.el).length, 0);
  assert.strictEqual(byText(ro.el, 'button', 'שינוי'), undefined);
  assert.match(textOf(withClass(ro.el, 'link-view')[0]), /—/);
});

test('link: a drive path or UNC path is text with "העתק", never an anchor; javascript: and user:pass@ urls are not links', async () => {
  for (const bad of ['M:\\docs\\x.docx', '\\\\server\\share\\f', 'javascript:alert(1)', 'https://trusted.com@evil.com/x', 'file:///c:/x']) {
    const r = await setup('link', {}, { url: bad });
    assert.strictEqual(anchorsOf(r.el).length, 0, bad);
    assert.ok(copyOf(r.el), bad);
    assert.strictEqual(textOf(copyOf(r.el)).trim(), 'העתק');
    assert.strictEqual(findAll(r.el, (n) => n.attrs && n.attrs.href !== undefined).length, 0, 'no href anywhere');
    assert.match(textOf(withClass(r.el, 'link-text')[0]), new RegExp(bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  const ro = await setup('link', {}, { url: 'M:\\docs\\x.docx' }, {}, { performReadOnly: true });
  assert.ok(copyOf(ro.el));
  assert.strictEqual(byText(ro.el, 'button', 'שינוי'), undefined);
  const editor = await setup('link', {}, { url: 'M:\\docs\\x.docx' });
  assert.ok(byText(editor.el, 'button', 'שינוי'), 'an editor can fix a bad value');
});

test('link: "העתק" writes the stored text to the clipboard, falls back safely and never throws when no clipboard exists', async () => {
  const r = await setup('link', {}, { url: 'M:\\docs\\x.docx' });
  const written = [];
  r.app.win.navigator = { clipboard: { writeText: (t) => { written.push(t); return Promise.resolve(); } } };
  click(copyOf(r.el));
  await flush();
  assert.deepStrictEqual(written, ['M:\\docs\\x.docx']);
  assert.ok(findAll(r.app.$('toast-root'), (n) => String(n.className).indexOf('toast-success') !== -1).length >= 1);
  r.app.win.navigator = { clipboard: { writeText: () => Promise.reject(new Error('denied')) } };
  click(copyOf(r.el));
  await flush();
  r.app.win.navigator = undefined;
  click(copyOf(r.el));
  await flush();
  assert.ok(findAll(r.app.$('toast-root'), (n) => String(n.className).indexOf('toast-warn') !== -1).length >= 2, 'a visible warning instead of a crash');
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

test('approval card: after an accepted decision the whole card is the result (QA 49): big badge, who and when, the comment as text, one undo link back to pending', async () => {
  const r = await setup('approval', { role: 'qa' }, {});
  r.env.decide = (input) => {
    r.item.value.data = { decision: input.decision, comment: input.comment };
    r.item.value.by = input.decision === 'pending' ? undefined : { id: 'u1', name: 'דנה' };
    r.item.value.at = '2026-12-14T09:30:00';
    return { ok: true };
  };
  typeInto(findAll(r.el, (n) => n.tag === 'textarea')[0], 'נבדק');
  click(byText(r.el, 'button', 'דחה'));
  assert.match(textOf(r.el), /✕ נדחה/);
  assert.match(textOf(r.el), /על ידי דנה · 14\/12\/2026 09:30/);
  assert.match(textOf(r.el), /נבדק/);
  assert.strictEqual(withClass(r.el, 'badge-rejected').length, 1);
  assert.strictEqual(withClass(r.el, 'badge-ok').length, 0);
  assert.strictEqual(withClass(r.el, 'decided').length, 1, 'the card carries the decided class (green / red frame)');
  assert.strictEqual(findAll(r.el, (n) => n.tag === 'textarea').length, 0, 'no comment box once decided');
  assert.deepStrictEqual(buttons(r.el).map((b) => textOf(b)), ['ביטול הדחייה'], 'a single undo link, no decision buttons');
  click(buttons(r.el)[0]);
  assert.match(textOf(r.el), /ממתין/);
  assert.ok(byText(r.el, 'button', 'אשר'), 'back to pending: the buttons return');
  click(byText(r.el, 'button', 'אשר'));
  assert.deepStrictEqual(buttons(r.el).map((b) => textOf(b)), ['ביטול האישור']);
  assert.match(textOf(r.el), /✓ אושר/);
});

test('approval of kind "all": one row per position with "אושר על ידי <name>", enabled only for the slots the user may act for; the hint says every position must approve', async () => {
  const r = await setup('approval', { roles: ['qa', 'dba'], approvalMode: 'all' }, {}, { qa: { by: { id: 'u1', name: 'דנה' }, data: { decision: 'approved' } } },
    { canActForSlot: (key) => key === 'dba' });
  assert.match(textOf(r.el), /נדרש אישור של כל התפקידים: QA, DBA/);
  const rows = withClass(r.el, 'approval-slot');
  assert.strictEqual(rows.length, 2);
  assert.match(textOf(rows[0]), /✓ אושר/);
  assert.match(textOf(rows[0]), /על ידי דנה/);
  assert.strictEqual(buttons(rows[0]).length, 0, 'the QA slot is not one of the user slots: its result is text, no buttons');
  assert.ok(buttons(rows[1]).every((b) => !b.disabled));
  click(byText(rows[1], 'button', 'אשר'));
  assert.deepStrictEqual(r.calls, [['decide', { entryKey: 'dba', decision: 'approved', comment: '' }]]);
});

test('approval of kind "any" is one box with the hint; it shows only the result while the user is not a performer (performReadOnly)', async () => {
  const r = await setup('approval', { roles: ['qa', 'dba'] }, {}, {}, { performReadOnly: true });
  assert.strictEqual(withClass(r.el, 'approval-slot').length, 0);
  assert.match(textOf(r.el), /נדרש אישור של אחד מ: QA, DBA/);
  assert.strictEqual(buttons(r.el).filter((b) => /אשר|דחה|אפס/.test(textOf(b))).length, 0, 'the result only, no buttons');
});

test('go/no-go: one row per position of the field, each voting through decide with its own entryKey; a slot the user may not act for shows its vote as text', async () => {
  const r = await setup('gonogo', { roles: ['qa', 'dba'] }, {}, {}, { canActForSlot: (key) => key === 'dba' });
  const rows = withClass(r.el, 'list-row');
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(buttons(rows[0]).length, 0);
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

// QA 9/10: a value that is saved but does not complete the field explains why, under the field
const problemOf = (r) => { const m = findAll(r.el, (n) => n.tag === 'div' && /field-problem/.test(n.className || ''))[0]; return { text: textOf(m), hidden: !!m.hidden || !!m.attrs.hidden }; };
const typeNum = (r, v) => { const i = findAll(r.el, (n) => n.tag === 'input')[0]; i.value = v; fire(i, 'input'); };

test('number: out of range shows the range message, still saves; valid or empty hides it', async () => {
  const r = await setup('number', { min: 1, max: 10 }, {});
  assert.strictEqual(problemOf(r).hidden, true);
  typeNum(r, '11');
  assert.deepStrictEqual(r.calls[r.calls.length - 1], ['data', { number: 11 }, undefined]);
  assert.strictEqual(problemOf(r).hidden, false);
  assert.match(problemOf(r).text, /הערך מחוץ לטווח 1–10, ולכן השדה לא הושלם/);
  typeNum(r, '5');
  assert.strictEqual(problemOf(r).hidden, true);
  typeNum(r, '0');
  assert.strictEqual(problemOf(r).hidden, false);
  typeNum(r, '');
  assert.strictEqual(problemOf(r).hidden, true);
});

test('number: mustEqual message; an already stored bad value shows it on first render', async () => {
  const r = await setup('number', { mustEqual: 5 }, { number: 3 });
  assert.strictEqual(problemOf(r).text, 'הערך חייב להיות 5');
  typeNum(r, '5');
  assert.strictEqual(problemOf(r).hidden, true);
});

test('text: pattern mismatch shows a message, a match or blank hides it; no pattern never shows one', async () => {
  const r = await setup('text', { pattern: '^v\\d+$' }, {});
  const type = (v) => { const i = findAll(r.el, (n) => n.tag === 'input')[0]; i.value = v; fire(i, 'input'); };
  type('abc');
  assert.strictEqual(problemOf(r).text, 'הטקסט לא תואם לתבנית הנדרשת');
  assert.strictEqual(problemOf(r).hidden, false);
  type('v12');
  assert.strictEqual(problemOf(r).hidden, true);
  type('x'); type('');
  assert.strictEqual(problemOf(r).hidden, true);
  const free = await setup('text', {}, { text: 'anything' });
  assert.strictEqual(problemOf(free).hidden, true);
});

test('fieldTypes.valueProblem: shares the complete rules (min only, max only, valid, other types)', async () => {
  const { VT } = await boot();
  const F = VT.fieldTypes;
  const num = (cfg, n) => F.valueProblem({ def: { type: 'number', config: cfg }, value: { data: { number: n } } });
  assert.match(num({ min: 3 }, 2), /המינימום 3/);
  assert.match(num({ max: 3 }, 4), /המקסימום 3/);
  assert.strictEqual(num({ min: 1, max: 3 }, 3), '');
  assert.strictEqual(F.valueProblem({ def: { type: 'date', config: {} }, value: { data: {} } }), '');
});
// ---- QA 11-16 (docs/QA_DECISIONS_2026-12-14.md) ----
const keydown = (n, key) => { const e = { key, preventDefault() {}, stopPropagation() {} }; (n.listeners.keydown || []).forEach((fn) => fn(e)); };

test('QA 11: approval in "all" mode uses the same card layout as go/no-go (CSS covers both)', async () => {
  const fs = require('node:fs');
  const css = fs.readFileSync(require('node:path').join(__dirname, '..', 'css', 'fields.css'), 'utf8');
  assert.match(css, /\.gonogo > \.list-row, \.approval-all > \.list-row \{/);
  const r = await setup('approval', { roles: ['qa', 'dba'], approvalMode: 'all' }, {});
  assert.ok(withClass(r.el, 'approval-all').length >= 1 || String(r.el.className).indexOf('approval-all') !== -1);
});

test('QA 12: test results warn when total < passed+failed+blocked and when failed exceeds maxFailed; tiles are wide', async () => {
  const r = await setup('testResults', { maxFailed: 1 }, { passed: 8, failed: 2, blocked: 1, total: 5 });
  const warn = withClass(r.el, 'tr-warn')[0];
  assert.strictEqual(warn.hidden, false);
  assert.match(textOf(warn), /סה"כ \(5\) קטן מסכום.*\(11\)/);
  assert.match(textOf(warn), /הנכשלים \(2\) עובר את המותר \(1\)/);
  const total = findAll(r.el, (n) => n.tag === 'input')[3];
  total.value = '11';
  fire(total, 'input');
  assert.doesNotMatch(textOf(warn), /קטן מסכום/);
  const ok = await setup('testResults', { maxFailed: 5 }, { passed: 8, failed: 2, total: 10 });
  assert.strictEqual(withClass(ok.el, 'tr-warn')[0].hidden, true);
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'css', 'fields.css'), 'utf8');
  assert.match(css, /\.tr-tiles \{[^}]*minmax\(128px/);
});

test('QA 14: text field is a wide input carrying its full text as tooltip, kept in sync while typing', async () => {
  const r = await setup('text', {}, { text: 'טקסט ארוך מאוד' });
  const input = findAll(r.el, (n) => n.tag === 'input')[0];
  assert.match(String(input.className), /field-text/);
  assert.strictEqual(input.attrs.title || input.title, 'טקסט ארוך מאוד');
  typeInto(input, 'חדש');
  assert.strictEqual(input.title, 'חדש');
});

test('QA 15: link inputs: Enter finishes, Escape cancels back to the old value; a non-clickable link explains itself; the button tooltip is caption + url', async () => {
  const r = await setup('link', {}, { url: 'https://wiki/x', label: 'הוויקי' });
  assert.strictEqual(anchorsOf(r.el)[0].attrs.title || anchorsOf(r.el)[0].title, 'הוויקי\nhttps://wiki/x');
  click(byText(r.el, 'button', 'שינוי'));
  const urlIn = findAll(r.el, (n) => n.tag === 'input')[0];
  typeInto(urlIn, 'https://other/y');
  keydown(urlIn, 'Escape');
  assert.strictEqual(r.calls[r.calls.length - 1][1].url, 'https://wiki/x');
  assert.strictEqual(anchorsOf(r.el)[0].attrs.href, 'https://wiki/x');
  click(byText(r.el, 'button', 'שינוי'));
  typeInto(findAll(r.el, (n) => n.tag === 'input')[0], 'M:\\docs\\a.txt');
  keydown(findAll(r.el, (n) => n.tag === 'input')[0], 'Enter');
  assert.strictEqual(withClass(r.el, 'link-note').length, 1, 'a drive path says why it is not a link');
  assert.match(textOf(withClass(r.el, 'link-note')[0]), /לא לחיץ/);
});

test('QA 16: a blocked status shows "סיבה: …" from the note of the change (also past later edits); the approval comment is an auto-growing textarea', async () => {
  const VE = require('../js/model/versionEdit.js');
  const el = (status, note, rev, history) => ({ rev, note, data: { status }, history: history || [] });
  const item = { value: Object.assign(el('blocked', '', 3, [{ rev: 2, value: { data: { status: 'blocked' } }, note: 'ממתין לסביבה' }, { rev: 1, value: { data: { status: 'in_progress' } }, note: 'x' }])) };
  assert.strictEqual(VE.blockedReason(item), 'ממתין לסביבה');
  assert.strictEqual(VE.blockedReason({ value: el('done', 'y', 2) }), '', 'only a blocked status has a reason');
  const r = await setup('status', {}, { status: 'blocked' });
  r.item.value.note = 'ממתין לסביבה';
  const again = VT_render(r);
  assert.match(textOf(again), /סיבה: ממתין לסביבה/);
  const a = await setup('approval', { role: 'qa' }, { decision: 'pending', comment: 'הערה ארוכה מאוד' });
  assert.strictEqual(findAll(a.el, (n) => n.tag === 'textarea').length, 1);
  assert.strictEqual(findAll(a.el, (n) => n.tag === 'textarea')[0].value, 'הערה ארוכה מאוד');
});

/** Renders the item of a setup() result again (the status editor reads its reason when built). */
function VT_render(r) { return r.app.VT.ui.fieldRenderers.render(r.item, r.env); }

test('go/no-go and "all" approval slots: a decided slot is the result card with who/when and one undo link (QA 49)', async () => {
  const stamp = { by: { id: 'u1', name: 'דנה' }, at: '2026-12-14T09:30:00' };
  const g = await setup('gonogo', { roles: ['qa'] }, {}, { qa: Object.assign({ data: { vote: 'no_go', comment: 'חסר' } }, stamp) });
  assert.match(textOf(g.el), /✕ No-Go/);
  assert.match(textOf(g.el), /על ידי דנה · 14\/12\/2026 09:30/);
  assert.deepStrictEqual(buttons(g.el).map((b) => textOf(b)), ['ביטול ההצבעה']);
  click(buttons(g.el)[0]);
  assert.deepStrictEqual(g.calls, [['decide', { entryKey: 'qa', vote: 'pending', comment: '' }]]);
  const a = await setup('approval', { roles: ['qa'], approvalMode: 'all' }, {}, { qa: Object.assign({ data: { decision: 'approved' } }, stamp) });
  assert.deepStrictEqual(buttons(a.el).map((b) => textOf(b)), ['ביטול האישור']);
  assert.strictEqual(withClass(a.el, 'decided').length, 1);
});
