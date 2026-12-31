// Dashboard list (SPEC 5.7): the versions grouped by system - a header row with sortable columns, a group header per system, and a row per version (name, health pill, current stage with its track, relative due date, team avatars, the note that explains the alerts).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const F = VT.ui.dashboardFilters;
  const FMT = VT.format;
  const CMP = VT.compute;
  const toast = VT.ui.toast;

  const STAGE_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם', hidden: 'מוסתר' };
  const ALERT_TEXT = { blocked: 'חסום', rejected: 'אישור נדחה', overdue: 'באיחור', pastDue: 'תאריך יעד עבר', unstaffed: 'תפקידים לא משובצים', teamDamaged: 'צוות פגום' };
  const ALERT_TITLE = { teamDamaged: 'רשימת הצוות בקובץ פגומה. פרטים בלשונית "צוות" של הגירסה' };
  /** Health -> pill class and Hebrew label (released/cancelled are neutral). */
  const HEALTH = {
    ok: { cls: 'h-ok', label: 'בזמן' }, risk: { cls: 'h-risk', label: 'בסיכון' }, late: { cls: 'h-late', label: 'באיחור' }, on_hold: { cls: 'h-hold', label: 'מושהה' },
    released: { cls: 'h-neutral', label: 'שוחרר' }, cancelled: { cls: 'h-neutral', label: 'בוטל' }
  };
  /** Alert kinds in the order the note picks from. */
  const NOTE_ORDER = ['teamDamaged', 'unstaffed', 'rejected', 'blocked', 'overdue', 'pastDue'];
  /** Columns: key = the row field a click sorts by (none = not sortable). */
  const COLUMNS = [
    { cls: 'vrow-name', label: 'גירסה', key: 'versionNumber' }, { cls: 'vrow-health', label: 'מצב' }, { cls: 'vrow-stage', label: 'שלב נוכחי', key: 'progressPercent' },
    { cls: 'vrow-due', label: 'יעד', key: 'plannedRelease' }, { cls: 'vrow-team', label: 'צוות' }, { cls: 'vrow-note', label: 'הערה' }
  ];
  const MAX_AVATARS = 4;

  /** @param {string} ymd "YYYY-MM-DD" @returns {string} "dd/mm/yyyy" (string split: no time zone shifts) */
  const dmy = (ymd) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? ymd.slice(8) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4) : ymd || '');

  /** @param {Object} row @returns {HTMLElement[]} one badge per alert kind (kept for assistive technology and tests; visually hidden - the note shows the gist) */
  function alertBadges(row) {
    const groups = {};
    (row.alertList || []).forEach((a) => { (groups[a.kind] = groups[a.kind] || []).push(a.label || ''); });
    return Object.keys(groups).map((kind) => {
      const labels = groups[kind].filter(Boolean);
      return h('span', { class: 'badge badge-' + (kind === 'pastDue' ? 'warn' : kind), title: ALERT_TITLE[kind] || labels.join(', ') },
        ALERT_TEXT[kind] + (groups[kind].length > 1 ? ' ×' + groups[kind].length : ''));
    });
  }

  /**
   * The one-line note of a row: the most important alert in words (team damaged > unstaffed > rejected > blocked > overdue > date passed), plus "ועוד N" for the other kinds.
   * @param {Object} row dashboard row (alertList, unstaffedPositions) @param {(positionId:string)=>string} positionName
   * @returns {{text:string, title:string}} title = every alert, for the tooltip
   */
  function noteOf(row, positionName) {
    const groups = {};
    (row.alertList || []).forEach((a) => { (groups[a.kind] = groups[a.kind] || []).push(a); });
    const say = (kind) => {
      const list = groups[kind];
      const one = list.length === 1 ? list[0] : null;
      if (kind === 'teamDamaged') return 'צוות פגום';
      if (kind === 'unstaffed') {
        const names = Array.isArray(row.unstaffedPositions) ? row.unstaffedPositions : [];
        return list[0].count === 1 && names.length === 1 ? 'אין משובץ: ' + positionName(names[0]) : list[0].count === 1 ? 'תפקיד אחד לא משובץ' : list[0].count + ' תפקידים לא משובצים';
      }
      if (kind === 'pastDue') return 'תאריך יעד עבר';
      const word = { rejected: ['אישור נדחה', 'אישורים נדחו'], blocked: ['חסום', 'שדות חסומים'], overdue: ['שלב באיחור', 'שלבים באיחור'] }[kind];
      return one ? word[0] + (one.label ? ': ' + one.label : '') : list.length + ' ' + word[1];
    };
    const kinds = NOTE_ORDER.filter((k) => groups[k]);
    if (!kinds.length) return { text: '', title: '' };
    return { text: say(kinds[0]) + (kinds.length > 1 ? ' ועוד ' + (kinds.length - 1) : ''), title: kinds.map(say).join('\n') };
  }

  /** @param {Object} row @param {string} today "YYYY-MM-DD" @returns {HTMLElement} the due cell: relative wording (red when the date passed, amber within 3 days; none once released/cancelled or while on hold) over the full date */
  function dueCell(row, today) {
    const active = CMP.isActiveStatus(row.status);
    const days = /^\d{4}-\d{2}-\d{2}$/.test(row.plannedRelease || '') ? FMT.dayDiff(row.plannedRelease, today) : null;
    const tone = active && !CMP.isOnHold(row.status) && days !== null ? (days < 0 ? ' is-late' : days <= 3 ? ' is-soon' : '') : '';
    return h('div', { class: 'vrow-due' }, h('b', { class: 'vrow-due-rel' + tone }, active ? FMT.versionDueText(row.status, row.plannedRelease, today) : ''), h('span', { class: 'vrow-due-date' }, dmy(row.plannedRelease) || '—'));
  }

  /** @param {Object} row @returns {HTMLElement} the current stage ("title n/m") with a bar per visible stage coloured by its state */
  function stageCell(row) {
    const cur = row.currentStage;
    const track = h('span', { class: 'track', 'aria-hidden': 'true' }, (row.stageStates || []).filter((s) => s.state !== 'hidden').map((s) => h('i', { class: 'st-' + s.state, title: s.title + ': ' + (STAGE_TEXT[s.state] || s.state) })));
    return h('div', { class: 'vrow-stage', title: 'התקדמות: ' + row.progressPercent + '%' },
      h('div', { class: 'vrow-stage-now' }, h('span', { class: 'vrow-stage-title', title: cur ? cur.title : null }, cur ? cur.title : '—'), cur ? h('span', { class: 'vrow-stage-n' }, cur.index + '/' + cur.total) : null), track);
  }

  /** @param {Object} row @param {(id:string)=>string} userName @returns {HTMLElement} up to four avatars of the version team and "+N" for the rest */
  function teamCell(row, userName) {
    const ids = Array.isArray(row.teamUserIds) ? row.teamUserIds : [];
    const avatars = ids.slice(0, MAX_AVATARS).map((id) => h('span', { class: 'avatar avatar-sm tone-' + (FMT.toneIndex(id, 6) + 1), title: userName(id) }, VT.ui.topbar.initials(userName(id))));
    return h('div', { class: 'vrow-team', title: ids.map(userName).join(', ') }, avatars, ids.length > MAX_AVATARS ? h('span', { class: 'vrow-team-more' }, '+' + (ids.length - MAX_AVATARS)) : null);
  }

  /**
   * One version row, a real link to the version (plain click or Enter opens it in place; Ctrl/middle click opens a new tab).
   * @param {Object} ctx @param {Object} row dashboard row @param {{today:string, userName:(id:string)=>string, positionName:(id:string)=>string}} env @returns {HTMLElement}
   */
  function rowEl(ctx, row, env) {
    const params = row.archived ? { file: row.file, archived: true } : { file: row.file };
    const open = () => Promise.resolve(ctx.nav('version', params)).catch((e) => toast.reportError('פתיחת גירסה', e));
    const hp = HEALTH[row.health] || HEALTH.ok;
    const note = noteOf(row, env.positionName);
    return h('a', Object.assign({ class: 'vrow' + ((row.alertList || []).length ? ' has-alert' : ''), dataset: { file: row.file } }, VT.ui.routeHash.linkProps('version', params, open)),
      h('div', { class: 'vrow-name' }, h('b', { title: (row.name || row.versionNumber) + ' · ' + row.versionNumber }, row.name || row.versionNumber), h('span', { class: 'vrow-sub' }, 'גירסה ', h('bdi', { dir: 'ltr' }, row.versionNumber), (CMP.lifecycleOf(row.status) === 'active' ? '' : ' · ' + F.statusText(row.status)))),
      h('div', { class: 'vrow-health' }, h('span', { class: 'hpill ' + hp.cls }, hp.label)),
      stageCell(row), dueCell(row, env.today), teamCell(row, env.userName),
      h('div', { class: 'vrow-note', title: note.title || null }, note.text, h('span', { class: 'vrow-alerts visually-hidden' }, alertBadges(row))));
  }

  /** @returns {HTMLElement} the column titles without sorting, for a list that has a fixed order */
  const staticHead = () => h('div', { class: 'vlist-head', role: 'row' }, COLUMNS.map((c) => h('span', { class: c.cls, role: 'columnheader' }, c.label)));

  /**
   * The grouped list. An empty list shows `empty` (an emptyState node).
   * @param {Object} ctx @param {{productId:string, name:string, rows:Object[]}[]} groups dashboard.groupBySystem result (rows already sorted) @param {{key:string, dir:string}} sort @param {(key:string)=>void} onSort
   * @param {{empty:HTMLElement, today:string, userName:(id:string)=>string, positionName:(id:string)=>string}} env @returns {HTMLElement}
   */
  function createList(ctx, groups, sort, onSort, env) {
    const head = h('div', { class: 'vlist-head', role: 'row' }, COLUMNS.map((c) => {
      if (!c.key) return h('span', { class: c.cls, role: 'columnheader' }, c.label);
      const on = sort.key === c.key;
      return h('button', { type: 'button', class: c.cls + ' vlist-sort' + (on ? ' is-sorted' : ''), role: 'columnheader', 'aria-sort': on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none', onClick: () => onSort(c.key) },
        c.label, on ? h('span', { class: 'sort-icon', 'aria-hidden': 'true' }, sort.dir === 'asc' ? '↑' : '↓') : null);
    }));
    if (!groups.length) return h('div', { class: 'vlist' }, head, env.empty);
    return h('div', { class: 'vlist' }, head, groups.map((g) => h('div', { class: 'vgroup' },
      h('div', { class: 'vgroup-head' }, h('span', { class: 'sys-dot sys-' + VT.settings.productTone(ctx.settings, g.productId), 'aria-hidden': 'true' }), g.name, h('span', { class: 'vgroup-n' }, String(g.rows.length))),
      g.rows.map((r) => rowEl(ctx, r, env)))));
  }

  VT.ui.dashboardList = { createList, rowEl, staticHead, dmy, noteOf, HEALTH, ALERT_TEXT };
})(window);
