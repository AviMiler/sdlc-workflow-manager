// View 'component' (SPEC 5.13): the editor of one library component. Kind "plan": name and description, the statuses (label, "done" mark, order, hide / restore; the first visible one is the default), and the sections, each with its table columns (the list_table columns editor). Kind "form": name and description, the fixed base and the extra fields (js/ui/componentFormEditor.js). Its own save bar (Ctrl+S); read-only without components.manage.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const CL = VT.componentLibrary;
  const K = VT.componentKinds;
  const L = VT.listTypes;
  const E = VT.elements;
  const S = VT.session;
  const toast = VT.ui.toast;
  const modal = VT.ui.modal;

  /** @param {Object[]} columns @returns {string[]} Hebrew problems of a section's columns (a section may have no column at all: #, responsible and statuses are always there) */
  const columnProblems = (columns) => (columns.some((c) => !c.hidden) ? L.validateConfig('list_table', { minRows: 1, columns }).filter((x) => x.indexOf('לפחות עמודה אחת') === -1) : []);

  async function render(container, ctx, params) {
    const id = params && params.id;
    const path = CL.pathOf(id);
    const back = () => ctx.nav('components');
    const r = await ctx.store.readJson(path);
    const crumb = (current) => h('div', { class: 'view-header' }, C.crumb([{ label: 'ספריית רכיבים', onClick: back }], current));
    if (r.state !== 'ok' && r.state !== 'newer') {
      VT.dom.mount(container, crumb('רכיב'), h('div', { class: 'banner banner-error', role: 'alert' }, (r.state === 'missing' ? 'הרכיב לא נמצא: ' : 'קובץ הרכיב פגום או לא קריא ולא נדרס: ') + path));
      return undefined;
    }
    if (!CL.normalize(r.doc) || !K.isKnown(r.doc.def.kind)) {
      VT.dom.mount(container, crumb('רכיב'), h('div', { class: 'banner banner-warn', role: 'alert' }, 'סוג הרכיב אינו מוכר בגירסה זו של הכלי, ולכן אי אפשר לערוך אותו כאן.'));
      return undefined;
    }
    const readOnly = r.state === 'newer' || !!ctx.readOnly || !VT.ui.access.can(ctx, 'components.manage');
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session, () => save());
    const view = { errors: {}, saveBar: null };
    const savedSection = (secId) => !!(session.base.sections && session.base.sections[secId]);
    const savedStatus = (stsId) => !!(session.base.statuses && session.base.statuses.list.some((x) => x.id === stsId));

    async function save() {
      const problems = Object.keys(view.errors).filter((k) => view.errors[k]);
      if (problems.length) { toast.show('error', 'יש לתקן את השדות המסומנים לפני השמירה.'); return; }
      const out = await ctx.save(path, session);
      if (out && out.status === 'saved') { await VT.ui.componentLibrary.load(ctx); draw(); }
    }
    const guard = (label, fn) => () => { Promise.resolve().then(fn).catch((e) => toast.reportError(label, e)); };
    const touched = () => { if (view.saveBar) view.saveBar.update(!readOnly); };
    const def = () => E.contentOf(session.working.def);

    /** @param {string} key error slot @param {HTMLElement} msg @param {string} text '' clears */
    function setError(key, msg, text) {
      view.errors[key] = text;
      msg.textContent = text;
      msg.hidden = !text;
    }

    function detailsCard() {
      const d = def();
      const nameMsg = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const name = C.text(d.name, (v) => {
        if (!v.trim()) { setError('name', nameMsg, 'יש לתת לרכיב שם'); return; }
        setError('name', nameMsg, '');
        session.patch('def', { name: v.trim() });
        touched();
      }, { 'aria-label': 'שם הרכיב', disabled: readOnly });
      const desc = C.textarea(d.description, (v) => { session.patch('def', { description: v }); touched(); }, { 'aria-label': 'תיאור', rows: 2, disabled: readOnly });
      return h('section', { class: 'card cmp-ed-card' }, h('h3', null, 'פרטים'),
        h('div', { class: 'form-row' }, h('label', null, 'שם'), name, nameMsg),
        h('div', { class: 'form-row' }, h('label', null, 'תיאור'), desc));
    }

    function statusesCard() {
      const list = () => E.contentOf(session.working.statuses).list;
      const msg = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const write = (next, redraw) => {
        if (!next.some((x) => !x.hidden)) { setError('statuses', msg, 'חייב להישאר לפחות סטטוס אחד גלוי'); return; }
        if (next.some((x) => !x.label.trim())) { setError('statuses', msg, 'לכל סטטוס חייב להיות שם'); session.set('statuses', { list: next }); touched(); return; }
        setError('statuses', msg, '');
        session.set('statuses', { list: next });
        touched();
        if (redraw) draw();
      };
      const edit = (i, patch, redraw) => write(list().map((x, j) => (j === i ? Object.assign({}, x, patch) : x)), redraw);
      const swap = (i, j) => { const l = list(); if (j < 0 || j >= l.length) return; const t = l[i]; l[i] = l[j]; l[j] = t; write(l, true); };
      const firstVisible = list().findIndex((x) => !x.hidden);
      const rows = list().map((s, i) => h('li', { class: 'sts-row' + (s.hidden ? ' is-hidden' : '') },
        C.text(s.label, (v) => edit(i, { label: v }, false), { 'aria-label': 'שם הסטטוס', disabled: readOnly || s.hidden }),
        C.checkbox('בוצע', s.done, (on) => edit(i, { done: on }, false), readOnly || s.hidden),
        i === firstVisible ? C.chip('ברירת מחדל', 'primary') : null,
        s.hidden ? C.chip('מוסתר', 'neutral') : null,
        readOnly ? null : h('span', { class: 'sts-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזה למעלה', disabled: i === 0, onClick: () => swap(i, i - 1) }, '↑'),
          h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזה למטה', disabled: i === list().length - 1, onClick: () => swap(i, i + 1) }, '↓'),
          savedStatus(s.id)
            ? h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: () => edit(i, { hidden: !s.hidden }, true) }, s.hidden ? 'שחזור' : 'הסתרה')
            : C.removeButton({ onClick: () => write(list().filter((x, j) => j !== i), true) }))));
      return h('section', { class: 'card cmp-ed-card' }, h('h3', null, 'סטטוסים'),
        h('p', { class: 'muted' }, 'הסטטוסים שאפשר לבחור לכל רשומה בכל סביבה. הראשון הוא ברירת המחדל של רשומה חדשה, וסטטוס שמסומן "בוצע" נספר בהתקדמות.'),
        h('ol', { class: 'sts-list' }, rows), msg,
        readOnly ? null : h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => write(list().concat([CL.newStatus('סטטוס חדש', false)]), true) }, C.icon('add'), 'סטטוס'));
    }

    function sectionCard(sec, i, all) {
      const cur = () => E.contentOf(session.get('section:' + sec.id));
      const draft = { columns: E.deepClone(sec.columns) };
      const msg = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const labelMsg = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const check = () => setError('cols:' + sec.id, msg, columnProblems(draft.columns).join('. '));
      const push = (patch) => { session.set('section:' + sec.id, Object.assign(cur(), patch)); touched(); };
      const isSaved = (cid) => !!(savedSection(sec.id) && (E.contentOf(session.base.sections[sec.id]).columns || []).some((c) => c.id === cid || (c.options || []).some((o) => o.id === cid)));
      const columns = VT.ui.configEditors.renderColumns(draft, { roles: [], isSaved }, () => { push({ columns: E.deepClone(draft.columns) }); check(); });
      check();
      const swapWith = (other) => { const a = cur().order; const b = E.contentOf(session.get('section:' + other.id)).order; session.patch('section:' + sec.id, { order: a === b ? b + (all.indexOf(other) > i ? 1 : -1) : b }); session.patch('section:' + other.id, { order: a }); touched(); draw(); };
      const remove = () => {
        if (savedSection(sec.id)) { push({ hidden: !sec.hidden }); draw(); return; }
        session.discard('section:' + sec.id); touched(); draw();
      };
      return h('section', { class: 'card cmp-ed-section' + (sec.hidden ? ' is-hidden' : '') },
        h('div', { class: 'cmp-ed-section-head' },
          C.text(sec.label, (v) => { if (!v.trim()) { setError('label:' + sec.id, labelMsg, 'לחלק חייב להיות שם'); return; } setError('label:' + sec.id, labelMsg, ''); push({ label: v.trim() }); }, { 'aria-label': 'שם החלק', disabled: readOnly || sec.hidden, class: 'cmp-ed-section-name' }),
          sec.hidden ? C.chip('מוסתר', 'neutral') : null,
          readOnly ? null : h('span', { class: 'cmp-ed-section-actions' },
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת החלק למעלה', disabled: sec.hidden || i === 0 || all[i - 1].hidden, onClick: () => swapWith(all[i - 1]) }, '↑'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת החלק למטה', disabled: sec.hidden || i === all.length - 1 || all[i + 1].hidden, onClick: () => swapWith(all[i + 1]) }, '↓'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: remove }, savedSection(sec.id) ? (sec.hidden ? 'שחזור' : 'הסתרה') : 'הסרה'))),
        labelMsg,
        sec.hidden ? h('p', { class: 'muted' }, 'החלק מוסתר: הוא והרשומות שלו לא מוצגים בגירסאות. הנתונים נשמרים.') : readOnly ? h('p', { class: 'muted' }, sec.columns.filter((c) => !c.hidden).map((c) => c.label).join(' · ') || 'אין עמודות') : columns,
        msg);
    }

    function sectionsCard() {
      const all = CL.normalize(session.working).sections;
      const add = guard('חלק חדש', async () => {
        const label = await modal.prompt('חלק חדש', 'שם החלק', { okLabel: 'הוספה', help: 'למשל: הכנות, פריסה, בדיקות אחרי עלייה' });
        if (!label) return;
        const n = CL.newSection(session.working, label);
        session.set('section:' + n.id, n.content);
        touched();
        draw();
      });
      return h('section', { class: 'cmp-ed-sections', 'aria-labelledby': 'cmp-sections-title' },
        h('div', { class: 'cmp-ed-sections-head' }, h('h3', { id: 'cmp-sections-title' }, 'חלקים'),
          readOnly ? null : h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: add }, C.icon('add'), 'חלק')),
        h('p', { class: 'muted' }, 'כל חלק הוא טבלה משלו בתוכנית: מספר לפי סדר הביצוע, העמודות שמוגדרות כאן, אחראי, ועמודת סטטוס לכל סביבה. המספור מתחיל מחדש בכל חלק.'),
        all.length ? all.map((s, i) => sectionCard(s, i, all)) : h('div', { class: 'card' }, C.emptyState({ icon: 'components', title: 'עדיין אין חלקים', text: 'הוסיפו חלק ראשון, למשל "הכנות".' })));
    }

    function draw() {
      view.errors = {};
      const d = def();
      if (view.saveBar && view.saveBar.el.remove) view.saveBar.el.remove();
      view.saveBar = readOnly ? null : VT.ui.versionSaveBar.create({ session, onSave: guard('שמירה', save), onDiscard: () => { session.accept(session.base); draw(); } });
      const n = VT.ui.componentLibrary.templateUseCount(ctx, id);
      VT.dom.mount(container,
        h('div', { class: 'view-header' }, C.crumb([{ label: 'ספריית רכיבים', onClick: back }], d.name || 'רכיב'),
          h('span', { class: 'topbar-spacer' }), C.chip(K.labelOf(d.kind), 'primary'), d.hidden ? C.chip('מוסתר', 'neutral') : null),
        r.state === 'newer' ? h('div', { class: 'banner banner-readonly' }, 'הרכיב נשמר בגירסה חדשה יותר של הכלי ונפתח לקריאה בלבד.') : null,
        readOnly && r.state !== 'newer' ? h('div', { class: 'banner banner-readonly' }, 'לקריאה בלבד: עריכת רכיבים דורשת הרשאת "ניהול ספריית רכיבים".') : null,
        h('p', { class: 'muted cmp-ed-usage' }, n ? (n === 1 ? 'תבנית אחת משתמשת ברכיב.' : n + ' תבניות משתמשות ברכיב.') + ' שינוי כאן מופיע בכל הגירסאות שהרכיב מצורף אליהן.' : 'אף תבנית עדיין לא משתמשת ברכיב.'),
        d.kind === 'form'
          ? h('div', { class: 'cmp-ed' }, h('div', { class: 'cmp-ed-side' }, detailsCard()),
            h('div', { class: 'cmp-ed-sections' }, VT.ui.componentFormEditor.baseCard(), VT.ui.componentFormEditor.fieldsCard({ session, readOnly, setError, touched, draw, guard })))
          : h('div', { class: 'cmp-ed' }, h('div', { class: 'cmp-ed-side' }, detailsCard(), statusesCard()), sectionsCard()),
        view.saveBar ? view.saveBar.el : null);
      touched();
    }

    draw();
    return undefined;
  }

  VT.ui.componentEditor = { render };
  VT.ui.registerView('component', render);
})(window);
