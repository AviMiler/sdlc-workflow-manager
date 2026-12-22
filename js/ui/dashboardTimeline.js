// Dashboard release timeline (SPEC 5.7): seven weeks (a week back, six ahead), one lane per system, a health-coloured pill per active version at its planned date (click opens it), the today line, markers for versions before/after the window, and a note for versions without a date.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const FMT = VT.format;
  const HEALTH = () => VT.ui.dashboardList.HEALTH;
  const toast = VT.ui.toast;

  const LEGEND = [{ cls: 'h-ok', label: 'בזמן' }, { cls: 'h-risk', label: 'בסיכון' }, { cls: 'h-late', label: 'באיחור' }, { cls: 'h-hold', label: 'מושהה' }];
  const pctStyle = (pct) => 'inset-inline-start:' + pct.toFixed(2) + '%';
  const dateLabel = (m) => (m.versionNumber || '') + (m.name ? ' ' + m.name : '') + (m.date ? ' · ' + FMT.shortDate(m.date) : '');
  const SHOWN_UNDATED = 3;

  /** Opens a version, reporting a failure as a toast. */
  const openIn = (ctx, file) => () => Promise.resolve(ctx.nav('version', { file })).catch((e) => toast.reportError('פתיחת גירסה', e));

  function pillEl(ctx, p) {
    const hp = HEALTH()[p.health] || HEALTH().ok;
    const folded = p.folded || [];
    return h('button', {
      type: 'button', class: 'tl-pill ' + hp.cls, style: pctStyle(p.pct) + ';--pct:' + p.pct.toFixed(2) + ';--row:' + p.rowIndex, dataset: { file: p.file },
      'aria-label': p.versionNumber + ' ' + (p.name || '') + ' · ' + hp.label + ' · ' + FMT.shortDate(p.date),
      title: [dateLabel(p)].concat(folded.map(dateLabel)).join('\n'), onClick: openIn(ctx, p.file)
    }, h('span', { class: 'tl-pill-num' }, p.versionNumber), folded.length ? h('span', { class: 'tl-pill-more' }, '+' + folded.length) : null);
  }

  /** A marker for versions outside the window (an arrow outward, then the count; time runs right to left, so "before" sits at the right edge); one version opens it, several open the one nearest the window. */
  function outEl(ctx, list, side) {
    if (!list.length) return null;
    const nearest = side === 'before' ? list[list.length - 1] : list[0];
    return h('button', {
      type: 'button', class: 'tl-out is-' + side, title: list.map(dateLabel).join('\n'), 'aria-label': (side === 'before' ? 'לפני הטווח: ' : 'אחרי הטווח: ') + root.VT.format.countText(list.length, 'גירסה אחת', 'גירסאות'),
      onClick: openIn(ctx, nearest.file)
    }, side === 'before' ? [h('span', { class: 'tl-out-arrow', 'aria-hidden': 'true' }, '→'), String(list.length)] : [String(list.length), h('span', { class: 'tl-out-arrow', 'aria-hidden': 'true' }, '←')]);
  }

  /** The "ללא תאריך" row (SPEC 5.7): a chip per active version without a planned date (first three, the rest behind "+N" which expands the row), click opens the version. */
  function undatedCells(ctx, marks) {
    const cell = h('div', { class: 'tl-lane tl-undated', dataset: { lane: 'undated' } });
    let all = false;
    const chip = (m) => {
      const hp = HEALTH()[m.health] || HEALTH().ok;
      return h('button', { type: 'button', class: 'tl-pill tl-pill-flow ' + hp.cls, dataset: { file: m.file }, title: dateLabel(m), 'aria-label': dateLabel(m) + ' · ' + hp.label + ' · ללא תאריך', onClick: openIn(ctx, m.file) },
        h('span', { class: 'tl-pill-num' }, m.versionNumber));
    };
    function paint() {
      const shown = all ? marks : marks.slice(0, SHOWN_UNDATED);
      const rest = marks.length - shown.length;
      VT.dom.mount(cell, h('div', { class: 'tl-flow' }, shown.map(chip),
        rest > 0 ? h('button', { type: 'button', class: 'tl-more', title: marks.slice(SHOWN_UNDATED).map(dateLabel).join('\n'), onClick: () => { all = true; paint(); } }, '+' + rest)
          : marks.length > SHOWN_UNDATED ? h('button', { type: 'button', class: 'tl-more', onClick: () => { all = false; paint(); } }, 'פחות') : null));
    }
    paint();
    return [h('div', { class: 'tl-name', title: 'ללא תאריך' }, 'ללא תאריך'), cell];
  }

  const COLLAPSE_KEY = 'vt.timelineCollapsed';
  /** @returns {boolean} whether the user folded the timeline (localStorage; false when unavailable) */
  function loadCollapsed() {
    try { return root.localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { return false; }
  }
  /** @param {boolean} on remembered across loads; storage failures are ignored (a convenience only) */
  function saveCollapsed(on) {
    try { root.localStorage.setItem(COLLAPSE_KEY, on ? '1' : '0'); } catch (e) { /* not persisted */ }
  }

  /**
   * @param {Object} ctx @param {Object} model timeline.build result @returns {HTMLElement} the timeline box
   */
  function createTimeline(ctx, model) {
    const ticks = model.ticks.map((t) => (t.isToday ? null : h('span', { class: 'tl-tick', style: pctStyle(t.pct) }, FMT.shortDate(t.date))));
    const axis = h('div', { class: 'tl-ax' }, h('div', { class: 'tl-track' }, ticks, h('span', { class: 'tl-today-label', style: pctStyle(model.todayPct) }, 'היום')));
    const grid = h('div', { class: 'tl-grid' }, h('span', { class: 'tl-corner' }), axis, model.lanes.map((lane) => [
      h('div', { class: 'tl-name', title: lane.name }, lane.name),
      h('div', { class: 'tl-lane', style: '--rows:' + lane.rows, dataset: { product: lane.productId } }, h('div', { class: 'tl-track' },
        model.ticks.map((t) => h('i', { class: 'tl-gl', style: pctStyle(t.pct), 'aria-hidden': 'true' })),
        h('i', { class: 'tl-now', style: pctStyle(model.todayPct), 'aria-hidden': 'true' }),
        lane.pills.map((p) => pillEl(ctx, p)), outEl(ctx, lane.before, 'before'), outEl(ctx, lane.after, 'after'))
      )]), (model.undatedMarks || []).length ? undatedCells(ctx, model.undatedMarks) : null);
    const body = h('div', { class: 'tl-body' },
      model.lanes.length || (model.undatedMarks || []).length ? h('div', { class: 'tl-scroll' }, grid) : h('p', { class: 'tl-empty' }, 'אין גירסאות פעילות עם תאריך יעד בסינון הנוכחי.'));
    const legend = h('span', { class: 'tl-legend' }, LEGEND.map((l) => h('span', { class: 'tl-leg ' + l.cls }, l.label)));
    const toggle = h('button', { type: 'button', class: 'link-btn tl-toggle', onClick: () => paint(!collapsed, true) });
    const box = h('section', { class: 'box tl', 'aria-label': 'ציר שחרורים' },
      h('div', { class: 'tl-head' }, h('b', null, 'ציר שחרורים'), h('span', { class: 'tl-sub' }, '7 השבועות הקרובים'), h('span', { class: 'topbar-spacer' }), legend, toggle), body);
    let collapsed = loadCollapsed();
    function paint(on, persist) {
      collapsed = on;
      if (persist) saveCollapsed(on);
      body.hidden = on;
      legend.hidden = on;
      box.className = 'box tl' + (on ? ' is-collapsed' : '');
      toggle.textContent = on ? 'הצגת הציר' : 'קיפול הציר';
      toggle.setAttribute('aria-expanded', on ? 'false' : 'true');
    }
    paint(collapsed, false);
    return box;
  }

  VT.ui.dashboardTimeline = { createTimeline, COLLAPSE_KEY };
})(window);
