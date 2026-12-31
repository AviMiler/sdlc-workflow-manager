// Charts of the systems screens (SPEC 5.18): active versions per system stacked by health (each a link to the system), one system's active versions by health, and versions released per month. HTML bars, so the page's RTL direction places the earliest month on the right; every value is also written as text.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const M = VT.systemsStatus;

  const healthOf = (key) => VT.ui.dashboardList.HEALTH[key];
  const countWord = (n) => (n === 1 ? 'גירסה פעילה אחת' : n + ' גירסאות פעילות');

  /** @param {string} title @param {...*} body @returns {HTMLElement} a card with a heading */
  const panel = (title, ...body) => h('section', { class: 'card sys-chart', 'aria-label': title }, h('h3', null, title), body);

  /** The title of one system's health chart. */
  const HEALTH_TITLE = 'גירסאות פעילות לפי מצב';

  /**
   * One link per system (to its screen): a bar of its active versions, segments by health, scaled to the busiest system, and the counts in words under it.
   * @param {Object} ctx @param {Object[]} systems systemsStatus.build().systems
   * @returns {HTMLElement}
   */
  function healthChart(ctx, systems) {
    const max = Math.max(1, ...systems.map((s) => s.active.length));
    const legend = h('ul', { class: 'sys-legend', 'aria-label': 'מקרא' }, M.HEALTHS.map((k) => h('li', null, h('span', { class: 'sys-key is-' + k, 'aria-hidden': 'true' }), healthOf(k).label)));
    const row = (s) => {
      const total = s.active.length;
      const parts = M.HEALTHS.filter((k) => s.counts[k] > 0);
      const words = parts.map((k) => s.counts[k] + ' ' + healthOf(k).label).join(' · ');
      return h('li', null, h('a', Object.assign({ class: 'sys-bar-row', dataset: { system: s.id }, title: 'פתיחת המסך של ' + s.name,
        'aria-label': s.name + ': ' + (total ? countWord(total) + ' (' + words + ')' : 'אין גירסאות פעילות') + '. פתיחת מסך המערכת' }, VT.ui.systemsParts.systemLink(ctx, s.id)),
        h('span', { class: 'sys-bar-name' }, h('span', { class: 'sys-dot sys-' + VT.settings.productTone(ctx.settings, s.id), 'aria-hidden': 'true' }), h('span', null, s.name)),
        h('span', { class: 'sys-bar-track', 'aria-hidden': 'true' },
          total ? h('span', { class: 'sys-bar', style: { width: (total / max) * 100 + '%' } }, parts.map((k) => h('span', { class: 'sys-seg is-' + k, style: { flexGrow: String(s.counts[k]) } }))) : null),
        h('b', { class: 'sys-bar-total' }, String(total)),
        h('span', { class: 'sys-bar-words' }, words || 'אין גירסאות פעילות')));
    };
    return panel('גירסאות פעילות לפי מערכת', legend, h('ul', { class: 'sys-bars' }, systems.map(row)));
  }

  /** @param {Object} system one of systemsStatus.build().systems @returns {HTMLElement} one bar per health value, with its name and count written beside it */
  function systemHealthChart(system) {
    if (!system.active.length) return panel(HEALTH_TITLE, h('p', { class: 'sys-chart-note' }, 'אין גירסאות פעילות.'));
    const max = Math.max(...M.HEALTHS.map((k) => system.counts[k]));
    return panel(HEALTH_TITLE, h('ul', { class: 'sys-bars' }, M.HEALTHS.map((k) => h('li', { class: 'sys-health-row', dataset: { health: k } },
      h('span', null, healthOf(k).label),
      h('span', { class: 'sys-bar-track', 'aria-hidden': 'true' }, system.counts[k] ? h('span', { class: 'sys-bar', style: { width: (system.counts[k] / max) * 100 + '%' } }, h('span', { class: 'sys-seg is-' + k, style: { flexGrow: '1' } })) : null),
      h('b', { class: 'sys-bar-total' }, String(system.counts[k]))))));
  }

  /**
   * @param {{key:string, rows:Object[]}[]} months systemsStatus.build().months (oldest first) @param {boolean} partial the archive could not be read: no chart, since its numbers would be too low
   * @returns {HTMLElement}
   */
  function monthsChart(months, partial) {
    const title = 'גירסאות ששוחררו ב־' + M.MONTHS + ' החודשים האחרונים';
    if (partial) return panel(title, h('p', { class: 'sys-chart-note' }, 'הארכיון לא נקרא, ולכן הגרף אינו מוצג: בלעדיו המספרים היו חלקיים.'));
    const total = months.reduce((n, m) => n + m.rows.length, 0);
    if (!total) return panel(title, h('p', { class: 'sys-chart-note' }, 'לא שוחררה אף גירסה בתקופה הזו.'));
    const max = Math.max(...months.map((m) => m.rows.length));
    const column = (m) => {
      const n = m.rows.length;
      const parts = [m.key.slice(5), '/' + m.key.slice(2, 4)]; // two pieces, so a narrow column wraps the year under the month
      const label = parts.join('');
      const names = m.rows.map((r) => r.productName + ' ' + r.versionNumber).join('\n');
      return h('li', { class: 'sys-month', dataset: { month: m.key }, title: n ? label + '\n' + names : null },
        h('span', { class: 'visually-hidden' }, label + ': ' + (n === 1 ? 'גירסה אחת' : n + ' גירסאות')),
        h('span', { class: 'sys-month-plot', 'aria-hidden': 'true' },
          n ? h('b', { class: 'sys-month-n' }, String(n)) : null,
          h('span', { class: 'sys-month-bar', style: { height: (n / max) * 100 + '%' } })),
        h('bdi', { class: 'sys-month-label', dir: 'ltr', 'aria-hidden': 'true' }, parts.map((p) => h('span', null, p))));
    };
    return panel(title, h('p', { class: 'sys-chart-note' }, 'בסך הכל: ' + total), h('ol', { class: 'sys-months' }, months.map(column)));
  }

  VT.ui.systemsCharts = { healthChart, systemHealthChart, monthsChart };
})(window);
