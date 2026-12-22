// "My tasks" view (SPEC 5.7; only versions the user may see): open fields of active versions I am assigned to perform on the version team, open list_tasks rows assigned to me, and for managers the "לשבץ <תפקיד>" entries of unstaffed positions (opening the version on its team tab), grouped by version into cards (earliest planned release first; number, health pill, relative due date), overdue/blocked highlighted; each whole row is a link that opens the version at the field (`stage` and `field` route params), staff entries on the team tab.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const D = VT.dashboard;
  const toast = VT.ui.toast;

  const HEALTH = () => VT.ui.dashboardList.HEALTH;

  /** @param {number} n at least 1 @returns {string} */
  const tasksText = (n) => (n === 1 ? 'משימה אחת' : n + ' משימות');

  /** @param {Object} ctx @param {Object[]} entries @returns {{id:string, file:string, name:string, versionNumber:string, plannedRelease:string, health:string, tasks:Object[]}[]} my tasks grouped by version, earliest planned release first (no date last, ties in file order); health is the saved document's under its template's risk rule (compute.healthOfDoc, templateRiskRules) */
  function groupTasks(ctx, entries, prefs) {
    const split = D.splitEntries(entries);
    const byId = {};
    split.docs.forEach((d) => { byId[d.doc.id] = d; });
    const groups = [];
    D.myTasks(split.docs.map((d) => d.doc), ctx.user, ctx.now(), { settings: ctx.settings, scope: prefs ? prefs.scope : 'all', product: prefs ? prefs.product : '', isActiveUser: VT.users.activeCheck(ctx.usersDoc) }).forEach((t) => {
      let g = groups.find((x) => x.id === t.versionId);
      if (!g) {
        const d = byId[t.versionId];
        g = { id: t.versionId, status: d.doc.meta.status.value, file: d.file, name: t.versionName, versionNumber: d.doc.meta.versionNumber.value, plannedRelease: d.doc.meta.plannedRelease.value || '', health: VT.compute.healthOfDoc(d.doc, ctx.now(), VT.ui.templateRiskRules.ruleOfDoc(ctx, d.doc)), tasks: [] };
        groups.push(g);
      }
      g.tasks.push(t);
    });
    const rank = (g) => g.plannedRelease || '9999';
    return groups.sort((a, b) => rank(a).localeCompare(rank(b)));
  }

  /**
   * Where a row goes: a field or list row opens its stage at the field, a staff entry the team tab, a side-list row the version.
   * @param {{file:string}} group @param {Object} t task @returns {{file:string, stage?:string, field?:string, tab?:string}} version route params
   */
  function targetOf(group, t) {
    if (t.kind === 'staff') return { file: group.file, tab: 'team' };
    if (t.stageId && !t.sideList) return { file: group.file, stage: t.stageId, field: t.itemId };
    return { file: group.file };
  }

  /** @returns {HTMLElement} the whole row as a real link (opens in a new tab too) */
  function rowLink(ctx, group, t, cls, children) {
    const params = targetOf(group, t);
    return h('a', Object.assign({ class: 'task-row' + cls }, VT.ui.routeHash.linkProps('version', params, () => Promise.resolve(ctx.nav('version', params)).catch((e) => toast.reportError('פתיחת גירסה', e)))), children);
  }

  /** A "staff" entry (managers only): a position of the version nobody is assigned to; it opens the version on its team tab. */
  function staffRow(ctx, group, t) {
    const name = VT.settings.roleName(ctx.settings, t.positionId);
    return rowLink(ctx, group, t, ' has-alert task-staff', [
      h('span', { class: 'task-main' }, h('b', { class: 'task-label' }, 'לשבץ ' + name), h('span', { class: 'task-stage' }, 'צוות הגירסה')),
      h('span', { class: 'task-flags' }, h('span', { class: 'badge' }, 'שיבוץ'), h('span', { class: 'badge badge-blocked' }, t.lockedCount === 1 ? 'שדה אחד נעול' : t.lockedCount + ' שדות נעולים'))]);
  }

  function taskRow(ctx, group, t) {
    if (t.kind === 'staff') return staffRow(ctx, group, t);
    const due = t.dueDate ? VT.ui.dashboard.dmy(t.dueDate) : '';
    // fixed slots (SPEC 5.10 layout rule): blocked | late | reason | date always sit in the same column; an absent one leaves an empty placeholder
    const slot = (el) => el || h('span', { class: 'slot-empty', 'aria-hidden': 'true' });
    // the reason is shown only when it is not the usual one (the field is mine through the team)
    const reason = t.kind === 'row' ? 'משימה ברשימה' : t.reason === 'slot' ? 'התפקיד שלי' : '';
    const flags = [slot(t.blocked ? h('span', { class: 'badge badge-blocked' }, 'חסום') : null), slot(t.overdue ? h('span', { class: 'badge badge-overdue' }, 'באיחור') : null),
      slot(reason ? h('span', { class: 'badge' }, reason) : null), slot(due ? h('span', { class: 'task-due tabular' + (t.overdue ? ' is-late' : '') }, due) : null)];
    return rowLink(ctx, group, t, t.overdue || t.blocked ? ' has-alert' : '', [
      h('span', { class: 'task-main' }, h('b', { class: 'task-label' }, t.kind === 'row' ? t.label + ' › ' + t.rowTitle : t.label), h('span', { class: 'task-stage' }, t.stageName)),
      h('span', { class: 'task-flags' }, flags)]);
  }

  function groupEl(ctx, group) {
    const hp = HEALTH()[group.health] || HEALTH().ok;
    const due = VT.format.versionDueText(group.status, group.plannedRelease, VT.compute.todayStr(ctx.now()));
    return h('section', { class: 'card task-group' },
      h('header', { class: 'task-group-head' }, h('h3', null, group.name), h('span', { class: 'vtag ltr' }, 'v' + group.versionNumber), h('span', { class: 'hpill ' + hp.cls }, hp.label),
        h('span', { class: 'topbar-spacer' }), due ? h('span', { class: 'task-group-due' }, due) : null, h('span', { class: 'task-group-n' }, tasksText(group.tasks.length))),
      h('div', { class: 'task-list' }, group.tasks.map((t) => taskRow(ctx, group, t))));
  }

  /**
   * View renderer for 'myTasks'. Loads in the background (shared versions cache) and redraws; no timers, so nothing to clean up.
   * @param {HTMLElement} container @param {Object} ctx app context @returns {void}
   */
  function render(container, ctx) {
    const body = h('div');
    const loading = h('span', { class: 'loading-indicator' }, 'טוען…');
    const subtitle = h('p', { class: 'view-subtitle muted' }, 'שדות פתוחים בתפקידים שלך, לפי גירסה ותאריך יעד.');
    let busy = false;
    const prefs = VT.ui.dashboard.loadTaskPrefs();
    let lastEntries = null;
    const C = VT.ui.controls;
    const changed = () => { VT.ui.dashboard.saveTaskPrefs(prefs); VT.ui.dashboard.publishCounts(ctx); if (lastEntries) draw(lastEntries); };
    const scopeSeg = C.seg([{ id: 'current', label: 'בשלב הנוכחי' }, { id: 'all', label: 'כל הפתוחות' }], prefs.scope, (v) => { prefs.scope = v; changed(); }, { label: 'היקף המשימות', small: true });
    const productSel = C.select([{ id: '', label: 'כל המערכות' }].concat(VT.ui.versionOptions.productOptions(ctx, prefs.product)), prefs.product, (v) => { prefs.product = v; changed(); }, { 'aria-label': 'סינון לפי מערכת' });

    function draw(entries) {
      lastEntries = entries;
      const groups = groupTasks(ctx, entries, prefs);
      const unreadable = D.splitEntries(entries).warnings.length;
      const open = groups.reduce((n, g) => n + g.tasks.length, 0);
      const what = prefs.scope === 'current' ? 'בשלב הנוכחי (באיחור מוצג תמיד)' : open === 1 ? 'פתוחה' : 'פתוחות';
      subtitle.textContent = open ? tasksText(open) + ' ' + what + ' בתפקידים שלך, לפי גירסה ותאריך יעד.' : 'שדות פתוחים בתפקידים שלך, לפי גירסה ותאריך יעד.';
      VT.dom.mount(body,
        unreadable ? h('div', { class: 'banner banner-warn', role: 'alert' }, unreadable + ' קבצי גירסה לא נקראו ולכן לא נכללו (פרטים בשחרורים).') : null,
        groups.length ? groups.map((g) => groupEl(ctx, g))
          : h('div', { class: 'card' }, VT.ui.controls.emptyState({ icon: 'check', title: 'אין משימות פתוחות עבורך.', text: 'שדות בגירסאות פעילות שאתם משובצים לבצע בצוות הגירסה יופיעו כאן.' })));
    }

    async function load() {
      if (busy) return;
      busy = true;
      loading.hidden = false;
      try {
        draw((await Promise.all([VT.ui.dashboard.loadEntries(ctx), VT.ui.templateRiskRules.load(ctx)]))[0]);
        VT.ui.dashboard.publishCounts(ctx);
      } catch (e) {
        toast.reportError('טעינת משימות', e);
      } finally {
        busy = false;
        loading.hidden = true;
      }
    }

    VT.dom.mount(container, h('div', { class: 'view-header dash-head' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'המשימות שלי'), subtitle), loading, h('span', { class: 'topbar-spacer' }), scopeSeg, productSel,
      h('button', { type: 'button', class: 'btn', onClick: load }, 'רענון')), body);
    load();
  }

  VT.ui.myTasks = { render, groupTasks };
  VT.ui.registerView('myTasks', render);
})(window);
