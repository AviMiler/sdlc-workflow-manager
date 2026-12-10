// "My tasks" view (SPEC 5.7; only versions the user may see): open fields of active versions I am assigned to perform on the version team (or named assignee), open list_tasks rows assigned to me, and for managers the "לשבץ <תפקיד>" entries of unstaffed positions (opening the version on its team tab), grouped by version, overdue/blocked highlighted.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const D = VT.dashboard;
  const toast = VT.ui.toast;

  /** @param {Object} ctx @param {Object[]} entries @returns {{file:string, name:string, tasks:Object[]}[]} my tasks grouped by version, in file order */
  function groupTasks(ctx, entries) {
    const split = D.splitEntries(entries);
    const fileOf = {};
    split.docs.forEach((d) => { fileOf[d.doc.id] = d.file; });
    const groups = [];
    D.myTasks(split.docs.map((d) => d.doc), ctx.user, ctx.now(), { settings: ctx.settings }).forEach((t) => {
      let g = groups.find((x) => x.id === t.versionId);
      if (!g) { g = { id: t.versionId, file: fileOf[t.versionId], name: t.versionName, tasks: [] }; groups.push(g); }
      g.tasks.push(t);
    });
    return groups;
  }

  const REASON_TEXT = { assignee: 'אני האחראי', performer: 'לפי הצוות', slot: 'התפקיד שלי' };

  /** A "staff" entry (managers only): a position of the version nobody is assigned to; it opens the version on its team tab. */
  function staffRow(ctx, group, t) {
    const open = () => Promise.resolve(ctx.nav('version', { file: group.file, tab: 'team' })).catch((e) => toast.reportError('פתיחת גירסה', e));
    const name = VT.settings.roleName(ctx.settings, t.positionId);
    return h('tr', { class: 'clickable has-alert task-staff', tabindex: '0', onClick: open, onKeydown: (e) => { if (e.key === 'Enter') open(); } },
      h('td', null, 'צוות הגירסה'), h('td', null, 'לשבץ ' + name), h('td', null, ''),
      h('td', null, h('span', { class: 'badge' }, 'שיבוץ')),
      h('td', null, h('span', { class: 'badge badge-blocked' }, t.lockedCount === 1 ? 'שדה אחד נעול' : t.lockedCount + ' שדות נעולים')));
  }

  function taskRow(ctx, group, t) {
    if (t.kind === 'staff') return staffRow(ctx, group, t);
    const open = () => Promise.resolve(ctx.nav('version', { file: group.file })).catch((e) => toast.reportError('פתיחת גירסה', e));
    const flags = [t.blocked ? h('span', { class: 'badge badge-blocked' }, 'חסום') : null, t.overdue ? h('span', { class: 'badge badge-overdue' }, 'באיחור') : null];
    return h('tr', { class: 'clickable' + (t.overdue || t.blocked ? ' has-alert' : ''), tabindex: '0', onClick: open, onKeydown: (e) => { if (e.key === 'Enter') open(); } },
      h('td', null, t.stageName), h('td', null, t.kind === 'row' ? t.label + ' › ' + t.rowTitle : t.label), h('td', null, VT.ui.dashboard.dmy(t.dueDate || '')),
      h('td', null, h('span', { class: 'badge' }, t.kind === 'row' ? 'משימה ברשימה' : REASON_TEXT[t.reason] || 'לפי הצוות')), h('td', null, flags));
  }

  function groupEl(ctx, group) {
    return h('div', { class: 'card' },
      h('h3', null, group.name, ' ', h('span', { class: 'muted' }, '(' + group.tasks.length + ')')),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
        h('thead', null, h('tr', null, ['שלב', 'שדה', 'תאריך יעד', 'סיבה', 'מצב'].map((t) => h('th', null, t)))),
        h('tbody', null, group.tasks.map((t) => taskRow(ctx, group, t))))));
  }

  /**
   * View renderer for 'myTasks'. Loads in the background (shared versions cache) and redraws; no timers, so nothing to clean up.
   * @param {HTMLElement} container @param {Object} ctx app context @returns {void}
   */
  function render(container, ctx) {
    const body = h('div');
    const loading = h('span', { class: 'loading-indicator' }, 'טוען…');
    let busy = false;

    function draw(entries) {
      const groups = groupTasks(ctx, entries);
      const unreadable = D.splitEntries(entries).warnings.length;
      VT.dom.mount(body,
        unreadable ? h('div', { class: 'banner banner-warn', role: 'alert' }, unreadable + ' קבצי גירסה לא נקראו ולכן לא נכללו (פרטים בדשבורד).') : null,
        groups.length ? groups.map((g) => groupEl(ctx, g))
          : h('div', { class: 'card' }, VT.ui.controls.emptyState({ icon: 'check', title: 'אין משימות פתוחות עבורך.', text: 'שדות בגירסאות פעילות שאתם משובצים לבצע, או שאתם האחראים בהם, יופיעו כאן.' })));
    }

    async function load() {
      if (busy) return;
      busy = true;
      loading.hidden = false;
      try {
        draw(await VT.ui.dashboard.loadEntries(ctx));
        VT.ui.dashboard.publishCounts(ctx);
      } catch (e) {
        toast.reportError('טעינת משימות', e);
      } finally {
        busy = false;
        loading.hidden = true;
      }
    }

    VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'המשימות שלי'), loading, h('span', { class: 'topbar-spacer' }),
      h('button', { type: 'button', class: 'btn', onClick: load }, 'רענון')), body);
    load();
  }

  VT.ui.myTasks = { render, groupTasks };
  VT.ui.registerView('myTasks', render);
})(window);
