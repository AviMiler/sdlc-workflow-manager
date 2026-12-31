// Value editors of the version form: one renderer per field type from FIELD_TYPES (render(item, env) -> Node), plus approval / go-no-go decision cards.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const W = root.VT.ui.fieldWidgets;
  const VE = root.VT.versionEdit;
  const SET = root.VT.settings;
  const L = root.VT.listTypes;
  const TEAM = root.VT.team;
  const E = root.VT.elements;

  /**
   * What a renderer may use. All edits go through the session; the host updates its chrome after each one.
   * Editors are built once and are not redrawn by the host, so every widget keeps its own state in sync after an edit.
   * @typedef {Object} FieldEnv
   * @property {Object} ctx app context
   * @property {()=>Object} item the current item (live view of session.working)
   * @property {(partial:Object, note?:string)=>void} setData merge keys into value.data (empty values remove the key)
   * @property {(key:string, partial:Object, note?:string)=>void} setEntry same for value.entries[key].data (checklist entries, go-no-go roles)
   * @property {(input:Object)=>{ok:boolean, reason?:string}} decide versions.applyDecision for the current user
   * @property {(entryKey:string|null)=>(Object|undefined)} [savedElement] the value element (or slot entry) as last saved; absent = the shown one is the saved one
   * Dynamic list types (listWidget.js) also use:
   * @property {(rowId:string, content:{hidden:boolean,order:number,data:Object}, note?:string)=>void} setRow replace one row's whole content (adding a row never touches item.value)
   * @property {(partial:Object, note?:string)=>void} patchValue merge keys into the item.value element itself (noContent)
   * @property {(rowId:string)=>void} discardRow drop a row that was never saved
   * @property {(rowId:string)=>void} [deleteRow] permanently delete a saved row (applies at save)
   * @property {(rowId:string)=>boolean} isSavedRow true if the row exists in the saved document
   * @property {()=>Date|string} now current time
   */

  const STATUS_OPTIONS = [
    { id: 'not_started', label: 'לא התחיל', tone: 'muted' }, { id: 'in_progress', label: 'בתהליך', tone: 'primary' },
    { id: 'blocked', label: 'חסום', tone: 'danger' }, { id: 'done', label: 'הושלם', tone: 'ok' }
  ];
  const DECISION_TEXT = root.VT.fieldTypes.DECISION_TEXT;
  const VOTE_TEXT = root.VT.fieldTypes.VOTE_TEXT;

  const dataOf = (item) => (item.value && item.value.data) || {};
  const entryData = (item, key) => ((item.value && item.value.entries && item.value.entries[key]) || {}).data || {};
  const cfgOf = (item) => item.def.config || {};
  const ltr = (props) => Object.assign({ class: 'ltr' }, props);
  /** Options/entries removed in the builder are hidden, not deleted: offer only visible ones, plus any hidden one that is already chosen. */
  const offered = (list, chosen) => (list || []).filter((o) => !o.hidden || chosen(o.id));
  const btn = (label, onClick, cls) => h('button', { type: 'button', class: 'btn btn-small' + (cls ? ' ' + cls : ''), onClick }, label);

  /** Big check toggle: a real checkbox (keyboard + screen reader) drawn as a large box with the label "בוצע". */
  function task(item, env) {
    const input = h('input', { type: 'checkbox', class: 'task-input', onChange: (e) => env.setData({ done: e.target.checked }) });
    input.checked = dataOf(item).done === true;
    return h('label', { class: 'task-toggle' }, input, h('span', { class: 'task-box', 'aria-hidden': 'true' }), h('span', { class: 'task-text' }, 'בוצע'));
  }

  /** Segmented control in the state colors; "blocked" may first ask for a reason (config.requireNoteOnBlocked), cancelling keeps the old state. */
  function status(item, env) {
    let prev = dataOf(item).status || 'not_started';
    const seg = W.segmented(STATUS_OPTIONS, prev, (v) => {
      if (v === prev) return;
      if (v === 'blocked' && cfgOf(item).requireNoteOnBlocked) {
        root.VT.ui.modal.prompt('סיבת החסימה', 'למה השדה חסום?').then((reason) => {
          if (reason) { prev = v; seg.set(v); env.setData({ status: v }, reason); paintReason(); }
        }).catch((e) => root.VT.ui.toast.reportError('עדכון סטטוס', e));
        return;
      }
      prev = v;
      seg.set(v);
      env.setData({ status: v });
      paintReason();
    }, { label: 'מצב העבודה' });
    const reason = h('div', { class: 'field-note status-reason', hidden: true });
    /** "סיבה: …" under a blocked status, taken from the history (the note of the change to blocked). */
    function paintReason() {
      const r = dataOf(env.item()).status === 'blocked' ? VE.blockedReason(env.item()) : '';
      reason.textContent = r ? 'סיבה: ' + r : '';
      reason.hidden = !r;
    }
    paintReason();
    return h('div', { class: 'status-field' }, seg.el, reason);
  }

  /** @param {string} text @returns {HTMLElement} shown instead of an empty control when the template defined nothing to choose from */
  const emptyChoice = (text) => h('p', { class: 'muted field-empty' }, text);

  /** Toggle rows (real checkboxes) with an "n/m" progress meter. */
  function checklist(item, env) {
    const entries = offered(cfgOf(item).entries, (id) => entryData(item, id).checked === true);
    const meter = W.miniProgress();
    const refresh = () => meter.update(entries.filter((e) => entryData(env.item(), e.id).checked === true).length, entries.length);
    if (!entries.length) return emptyChoice('לא הוגדרו פריטים לצ׳קליסט.');
    const rows = entries.map((e) => {
      const input = h('input', { type: 'checkbox', class: 'check-input', onChange: (ev) => { env.setEntry(e.id, { checked: ev.target.checked }); refresh(); } });
      input.checked = entryData(item, e.id).checked === true;
      return h('label', { class: 'check-item' }, input, h('span', { class: 'check-mark', 'aria-hidden': 'true' }), h('span', { class: 'check-text' }, e.label));
    });
    refresh();
    return h('div', { class: 'checklist' }, meter.el, h('div', { class: 'check-list' }, rows));
  }

  /** Auto-growing textarea: the box follows its text (the CSS `field-sizing` does the same on load; this keeps it growing where unsupported). */
  function growToFit(el) {
    if (!el.style || !(el.scrollHeight > 0)) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 2 + 'px';
  }

  /**
   * Decision card: state badge, optional hint, comment box and tone-colored buttons; redraws itself after each recorded decision.
   * @param {()=>{text:string, comment?:string, badge:string, tone:string}} current @param {{label:string, value:string, tone:string}[]} buttons
   * @param {string} roleLabel role name used in the refusal message @param {(value:string, comment:string)=>{ok:boolean, reason?:string}} decideWith
   * @param {{hint?:string, flat?:boolean}} [o] hint = line under the badge; flat = no own border (inside another card)
   */
  function decisionBox(current, buttons, roleLabel, decideWith, o) {
    const opts = o || {};
    const box = h('div', { class: 'decision' });
    function draw() {
      const state = current();
      box.className = 'decision decision-card state-' + state.tone + (opts.flat ? ' decision-flat' : '');
      const comment = h('textarea', { class: 'decision-comment', rows: '1', placeholder: 'הערה', 'aria-label': 'הערה להחלטה', value: state.comment || '', onInput: (e) => growToFit(e.target) });
      const msg = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const act = (value) => () => {
        const r = decideWith(value, comment.value);
        if (r.ok) { draw(); return; }
        msg.textContent = VE.decisionError(r.reason, roleLabel);
        msg.hidden = false;
      };
      // a recorded approve/reject/go/no-go: the whole card takes the result colour (SPEC 5.10), one big badge, who/when, the comment as text and one undo link
      if (state.decided) {
        const who = state.by ? 'על ידי ' + state.by + (state.at ? ' · ' + root.VT.format.formatDateTime(state.at) : '') : '';
        const undo = opts.blocked && opts.blocked() ? null : h('button', { type: 'button', class: 'decision-undo', onClick: () => { const r = decideWith('pending', ''); if (r.ok) draw(); } }, state.undoLabel);
        root.VT.dom.mount(box, h('div', { class: 'decision-head' }, h('span', { class: 'badge decision-badge ' + state.badge }, state.text)),
          who ? h('div', { class: 'decision-by' }, who) : null, state.comment ? h('div', { class: 'decision-comment-text' }, state.comment) : null, undo);
        box.className += ' decided';
        return;
      }
      const head = h('div', { class: 'decision-head' }, h('span', { class: 'badge ' + state.badge }, state.text), opts.hint ? h('span', { class: 'decision-hint' }, opts.hint) : null);
      // a decision the user may not make is shown as a result only (SPEC 5.10): no comment box, no buttons
      if (opts.blocked && opts.blocked()) { root.VT.dom.mount(box, head, state.comment ? h('div', { class: 'decision-comment-text' }, state.comment) : null); return; }
      root.VT.dom.mount(box, head, comment, h('div', { class: 'decision-actions' }, buttons.map((b) => btn(b.label, act(b.value), 'decision-btn tone-' + b.tone))), msg);
    }
    draw();
    return box;
  }

  /** @param {Object} env @param {string|null} entryKey the position of an "all" approval / go-no-go slot (null: the single decision of an ordinary approval) @returns {boolean} the decision buttons are disabled (the user is not a performer; for a slot, not assigned to that position) */
  const blockedFor = (env, entryKey) => !!env.performReadOnly || (!!entryKey && !env.canActForSlot(entryKey));

  /** @param {Object} env @param {string|null} entryKey slot position (null: the value element) @returns {{by:string, at:string}} who/when of the saved decision; empty while the shown one is not saved */
  function stampOf(env, entryKey) {
    const value = env.item().value;
    const shown = entryKey ? value && value.entries && value.entries[entryKey] : value;
    const saved = env.savedElement ? env.savedElement(entryKey) : shown;
    const same = !!shown && !!saved && E.contentEquals(saved.data || {}, shown.data || {});
    return { by: same && saved.by && saved.by.name ? saved.by.name : '', at: (same && saved.at) || '' };
  }
  const APPROVAL_TEXT = { approved: '✓ אושר', rejected: '✕ נדחה' };
  const undoLabelOf = (decision) => (decision === 'rejected' ? 'ביטול הדחייה' : 'ביטול האישור');

  function approval(item, env) {
    const hint = root.VT.ui.teamChips.approvalHint(env.ctx, item);
    const names = TEAM.performersSpec(item).positions.map((p) => SET.roleName(env.ctx.settings, p)).join(', ');
    const buttons = [{ label: 'אשר', value: 'approved', tone: 'ok' }, { label: 'דחה', value: 'rejected', tone: 'danger' }, { label: 'אפס', value: 'pending', tone: 'ghost' }];
    const toneOf = (decision) => (decision === 'approved' ? 'ok' : decision === 'rejected' ? 'danger' : 'muted');
    const badgeOf = (decision) => (decision === 'approved' ? 'badge-ok' : decision === 'rejected' ? 'badge-rejected' : '');
    if (TEAM.approvalModeOf(item) !== 'all') {
      const stateOf = () => {
        const d = dataOf(env.item());
        const decision = d.decision || 'pending';
        const done = decision === 'approved' || decision === 'rejected';
        return Object.assign({ text: done ? APPROVAL_TEXT[decision] : DECISION_TEXT[decision] || decision, comment: d.comment, badge: badgeOf(decision), tone: toneOf(decision), decided: done, undoLabel: undoLabelOf(decision) }, done ? stampOf(env, null) : {});
      };
      return decisionBox(stateOf, buttons, names, (decision, comment) => env.decide({ decision, comment }), { hint: hint || 'אישור של מבצע אחד', blocked: () => blockedFor(env, null) });
    }
    const wrap = h('div', { class: 'approval-all' }, h('div', { class: 'decision-hint' }, hint || 'נדרש אישור של כל התפקידים'));
    const keys = TEAM.slotKeys(item);
    if (!keys.length) wrap.appendChild(h('div', { class: 'muted' }, 'לא הוגדרו תפקידים מאשרים'));
    keys.forEach((key) => {
      const stateOf = () => {
        const d = entryData(env.item(), key);
        const decision = d.decision || 'pending';
        const done = decision === 'approved' || decision === 'rejected';
        return Object.assign({ text: done ? APPROVAL_TEXT[decision] : DECISION_TEXT[decision] || decision, comment: d.comment, badge: badgeOf(decision), tone: toneOf(decision), decided: done, undoLabel: undoLabelOf(decision) }, done ? stampOf(env, key) : {});
      };
      const label = SET.roleName(env.ctx.settings, key);
      wrap.appendChild(h('div', { class: 'list-row approval-slot', dataset: { position: key } }, h('strong', null, label),
        decisionBox(stateOf, buttons, label, (decision, comment) => env.decide({ entryKey: key, decision, comment }), { flat: true, blocked: () => blockedFor(env, key) })));
    });
    return wrap;
  }

  function gonogo(item, env) {
    const wrap = h('div', { class: 'gonogo' });
    const keys = TEAM.slotKeys(item);
    if (!keys.length) wrap.appendChild(h('div', { class: 'muted' }, 'לא הוגדרו תפקידים מצביעים'));
    keys.forEach((role) => {
      const stateOf = () => {
        const d = entryData(env.item(), role);
        const vote = d.vote || 'pending';
        const done = vote === 'go' || vote === 'no_go';
        return Object.assign({
          text: done ? (vote === 'go' ? '✓ ' : '✕ ') + VOTE_TEXT[vote] : VOTE_TEXT[vote] || vote, comment: d.comment,
          badge: vote === 'go' ? 'badge-ok' : vote === 'no_go' ? 'badge-rejected' : '', tone: vote === 'go' ? 'ok' : vote === 'no_go' ? 'danger' : 'muted',
          decided: done, undoLabel: 'ביטול ההצבעה'
        }, done ? stampOf(env, role) : {});
      };
      const label = SET.roleName(env.ctx.settings, role);
      wrap.appendChild(h('div', { class: 'list-row', dataset: { position: role } }, h('strong', null, label),
        decisionBox(stateOf, [{ label: 'Go', value: 'go', tone: 'ok' }, { label: 'No-Go', value: 'no_go', tone: 'danger' }, { label: 'אפס', value: 'pending', tone: 'ghost' }], label,
          (vote, comment) => env.decide({ entryKey: role, vote, comment }), { flat: true, blocked: () => blockedFor(env, role) })));
    });
    return wrap;
  }

  /** Wraps an input with a form-error line (model rule: fieldTypes.valueProblem) that follows the typed value; the value is saved as before. */
  function withProblem(item, input, key, read) {
    const msg = h('div', { class: 'form-error field-problem', role: 'status', hidden: true });
    const show = (v) => {
      const problem = root.VT.fieldTypes.valueProblem({ def: item.def, value: { data: v === undefined || v === null || v === '' ? {} : { [key]: v } } });
      msg.textContent = problem;
      msg.hidden = !problem;
    };
    show(read);
    return { msg, show, input };
  }

  /** Single-line text up to ~640px wide (stylesheet); the full text is also its tooltip, so a long value that does not fit stays readable. */
  function text(item, env) {
    let ref;
    const input = C.text(dataOf(item).text, (v) => { env.setData({ text: v }); input.title = v; ref.show(v); }, { class: 'field-text', placeholder: cfgOf(item).placeholder || '', title: dataOf(item).text || null });
    ref = withProblem(item, input, 'text', dataOf(item).text);
    return h('div', { class: 'field-with-problem' }, input, ref.msg);
  }
  const textarea = (item, env) => C.textarea(dataOf(item).text, (v) => env.setData({ text: v }), { rows: String(cfgOf(item).rows || 4) });

  /** Number input with its unit attached as a suffix. */
  function number(item, env) {
    let ref;
    const input = C.numberInput(dataOf(item).number, (n) => { env.setData({ number: n }); ref.show(n); });
    ref = withProblem(item, input, 'number', dataOf(item).number);
    return h('div', { class: 'field-with-problem' }, h('span', { class: 'unit-input' }, input, cfgOf(item).unit ? h('span', { class: 'unit' }, cfgOf(item).unit) : null), ref.msg);
  }

  const dateInput = (type, key) => (item, env) => h('input', { type, value: dataOf(item)[key] || '', onChange: (e) => env.setData({ [key]: e.target.value }) });

  function select(item, env) {
    const picked = dataOf(item).selected || '';
    return C.select([{ id: '', label: '— בחרו —' }].concat(offered(cfgOf(item).options, (id) => id === picked)), picked, (v) => env.setData({ selected: v }));
  }

  /** Toggle chips, one per option. */
  function multiselect(item, env) {
    const chosen = () => (dataOf(env.item()).selected || []).slice();
    const start = (dataOf(item).selected || []);
    const options = offered(cfgOf(item).options, (id) => start.indexOf(id) !== -1);
    if (!options.length) return emptyChoice('לא הוגדרו אפשרויות לבחירה.');
    return h('div', { class: 'chip-group', role: 'group' }, options.map((o) =>
      W.chipToggle(o.label, start.indexOf(o.id) !== -1, (on) => env.setData({ selected: chosen().filter((x) => x !== o.id).concat(on ? [o.id] : []) }))));
  }

  function person(item, env) {
    return root.VT.ui.userPicker.create(O.userOptions(env.ctx, dataOf(item).userId, cfgOf(item).role), dataOf(item).userId || '', (v) => env.setData({ userId: v }), { clearLabel: '— ללא —' });
  }

  /** URL (or drive path) + description. A web address shows as a button (caption or host) that opens in a new window; "שינוי" (editors only) reveals the inputs; a drive path is text with "העתק" and is never a link. */
  function link(item, env) {
    const d = dataOf(item);
    return root.VT.ui.linkButton.create({
      url: d.url, label: d.label, withLabel: true, canEdit: !env.readOnly && !env.performReadOnly,
      onUrl: (v) => env.setData({ url: v }), onLabel: (v) => env.setData({ label: v })
    }).el;
  }

  /** Four stat tiles (passed / failed / blocked / total) over a stacked result bar and a pass-rate summary. */
  function testResults(item, env) {
    const seg = (cls) => h('span', { class: 'tr-seg ' + cls });
    const pass = seg('tr-pass');
    const fail = seg('tr-fail');
    const block = seg('tr-block');
    const summary = h('span', { class: 'tr-summary' });
    const warn = h('div', { class: 'tr-warn form-error', role: 'status', hidden: true });
    function paint() {
      const d = dataOf(env.item());
      const n = (k) => (typeof d[k] === 'number' && isFinite(d[k]) && d[k] > 0 ? d[k] : 0);
      const base = Math.max(n('total'), n('passed') + n('failed') + n('blocked'));
      pass.style.width = W.percentOf(n('passed'), base) + '%';
      fail.style.width = W.percentOf(n('failed'), base) + '%';
      block.style.width = W.percentOf(n('blocked'), base) + '%';
      const over = n('failed') > (typeof cfgOf(item).maxFailed === 'number' ? cfgOf(item).maxFailed : 0);
      summary.textContent = base > 0 ? W.percentOf(n('passed'), base) + '% עברו' : 'טרם הוזנו תוצאות';
      summary.className = 'tr-summary' + (base > 0 && over ? ' is-bad' : '');
      const sum = n('passed') + n('failed') + n('blocked');
      const problems = [];
      if (n('total') > 0 && n('total') < sum) problems.push('סה"כ (' + n('total') + ') קטן מסכום עברו, נכשלו וחסומים (' + sum + ')');
      if (over) problems.push('מספר הנכשלים (' + n('failed') + ') עובר את המותר (' + (typeof cfgOf(item).maxFailed === 'number' ? cfgOf(item).maxFailed : 0) + ')');
      warn.textContent = problems.join('. ');
      warn.hidden = !problems.length;
    }
    const tile = (key, label, cls) => h('label', { class: 'tr-tile tile-' + cls }, h('span', { class: 'tr-tile-label' }, label),
      C.numberInput(dataOf(item)[key], (n) => { env.setData({ [key]: n }); paint(); }, { int: true, min: 0 }));
    paint();
    return h('div', { class: 'test-results' },
      h('div', { class: 'tr-tiles' }, tile('passed', 'עברו', 'pass'), tile('failed', 'נכשלו', 'fail'), tile('blocked', 'חסומים', 'block'), tile('total', 'סה"כ', 'total')),
      h('div', { class: 'tr-bar', 'aria-hidden': 'true' }, pass, fail, block), summary, warn);
  }

  const heading = (item) => h('h4', { class: 'field-heading' }, cfgOf(item).text || item.def.label);
  const info = (item) => h('div', { class: 'callout ' + (cfgOf(item).tone === 'warning' ? 'callout-warning' : 'callout-info') },
    h('span', { class: 'callout-icon', 'aria-hidden': 'true' }), h('span', { class: 'callout-text' }, cfgOf(item).text || item.def.label));

  /** One renderer per type id of VT.fieldTypes.catalog(). */
  const RENDERERS = {
    task, status, checklist, approval, gonogo, text, textarea, number, date: dateInput('date', 'date'), datetime: dateInput('datetime-local', 'datetime'),
    select, multiselect, person, link, testResults, heading, info
  };

  L.LIST_TYPES.forEach((t) => { RENDERERS[t] = (item, env) => root.VT.ui.listWidget.render(item, env); });

  /**
   * @param {Object} item version item (def + value) @param {FieldEnv} env
   * @returns {HTMLElement} the editor for the item's type; an explanatory note for a type this build does not know
   */
  function render(item, env) {
    const r = RENDERERS[item.def.type];
    return r ? r(item, env) : h('div', { class: 'muted' }, 'סוג שדה לא מוכר: ' + item.def.type);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.fieldRenderers = { RENDERERS, render, TEXTS: { DECISION_TEXT, VOTE_TEXT } };
})(window);
