// Dashboard views (SPEC 5.7): the segmented views all / mine / needs attention / this week, the narrative subtitle numbers and the grouping of rows by system; pure functions over dashboard rows.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const C = isNode ? require('./compute.js') : root.VT.compute;

  /** The segmented views in display order; each is also a value of the "view" filter ('' = the UI picks the default). */
  const VIEWS = ['all', 'mine', 'attention', 'week'];
  const WEEK_DAYS = 7;
  const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

  /**
   * @typedef {{status:string, plannedRelease?:string, health?:string, unstaffed?:number, teamDamaged?:boolean, teamMapDamaged?:boolean, isMine?:boolean, blockedItems?:Object[], overdueStages?:Object[], pastDue?:boolean, productId?:string, productName?:string, riskRule?:{blocked:boolean, soonRules:{stage:string,days:number}[]}}} Row dashboard row (versions.summarize + buildDashboard)
   */

  /** @param {Row} row @param {Date|string|number} now @returns {string} the row's health (summarize's), or computed from its counts under the rule it carries (riskRule from versions.summarize; none = the default) when a hand-built row lacks it */
  function healthOf(row, now) {
    if (row.health) return row.health;
    return C.versionHealth({
      status: row.status, plannedRelease: row.plannedRelease, pastDue: !!row.pastDue,
      blockedCount: (row.blockedItems || []).length, overdueCount: (row.overdueStages || []).length
    }, now, row.riskRule);
  }

  /**
   * "Needs attention": an active version that is late or at risk, has positions nobody is assigned to, or has a damaged team list. Released, cancelled and on-hold versions never do.
   * @param {Row} row @param {Date|string|number} now @returns {boolean}
   */
  function needsAttention(row, now) {
    if (!row || !C.isActiveStatus(row.status) || C.isOnHold(row.status)) return false;
    const health = healthOf(row, now);
    return health === 'late' || health === 'risk' || (row.unstaffed || 0) > 0 || row.teamDamaged === true || row.teamMapDamaged === true;
  }

  /** @param {Row} row @param {Date|string|number} now @returns {boolean} an active version planned from today through today+7 (8 calendar days, inclusive) */
  function inWeek(row, now) {
    if (!row || !C.isActiveStatus(row.status) || !YMD_RE.test(row.plannedRelease || '')) return false;
    const today = C.todayStr(now);
    return row.plannedRelease >= today && row.plannedRelease <= C.addDays(today, WEEK_DAYS);
  }

  /**
   * Whether a row belongs to a segmented view. "mine" is ignored while a text search is set (searching shows everything); "attention" and "week" never include released/cancelled versions.
   * @param {Row} row @param {string} view one of VIEWS ('' and anything unknown match everything) @param {Date|string|number} now @param {string} [text] the current free-text search
   * @returns {boolean}
   */
  function matchesView(row, view, now, text) {
    if (view === 'mine') return !!text || row.isMine !== false;
    if (view === 'attention') return needsAttention(row, now);
    if (view === 'week') return inWeek(row, now);
    return true;
  }

  /**
   * The numbers of the subtitle "N active versions, M need attention, the next release is ...".
   * @param {Row[]} rows @param {Date|string|number} now
   * @returns {{active:number, attention:number, next:{versionNumber:string, name:string, plannedRelease:string}|null}} next = the active version with the earliest planned date from today on (null if none)
   */
  function narrative(rows, now) {
    const today = C.todayStr(now);
    const active = (rows || []).filter((r) => C.isActiveStatus(r.status));
    let next = null;
    active.forEach((r) => {
      if (YMD_RE.test(r.plannedRelease || '') && r.plannedRelease >= today && (!next || r.plannedRelease < next.plannedRelease)) next = r;
    });
    return {
      active: active.length, attention: active.filter((r) => needsAttention(r, now)).length,
      next: next ? { versionNumber: next.versionNumber, name: next.name, plannedRelease: next.plannedRelease } : null
    };
  }

  /**
   * Rows grouped by system: systems in settings order, then systems not in the settings (a deleted one) in order of first appearance; a system without rows is left out; rows keep their order.
   * @param {Row[]} rows @param {{id:string, name:string}[]|null} products settings.products.list
   * @returns {{productId:string, name:string, rows:Row[]}[]}
   */
  function groupBySystem(rows, products) {
    const groups = [];
    const byId = {};
    (products || []).forEach((p) => { byId[p.id] = { productId: p.id, name: p.name, rows: [] }; groups.push(byId[p.id]); });
    (rows || []).forEach((r) => {
      const id = r.productId !== undefined ? r.productId : r.productName;
      if (!byId[id]) { byId[id] = { productId: id, name: r.productName || id, rows: [] }; groups.push(byId[id]); }
      byId[id].rows.push(r);
    });
    return groups.filter((g) => g.rows.length > 0);
  }

  const api = { VIEWS, healthOf, needsAttention, inWeek, matchesView, narrative, groupBySystem };
  const VT = (root.VT = root.VT || {});
  VT.dashboardViews = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
