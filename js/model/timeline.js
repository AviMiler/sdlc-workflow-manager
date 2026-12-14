// Release timeline model (SPEC 5.7): the 7-week window (a week back, six weeks ahead), weekly ticks, the today position, one lane per system with a pill per active dated version, markers for versions outside the window, and the overlap rows of close pills.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const W = isNode ? require('./dashboardViews.js') : root.VT.dashboardViews;

  const DEFAULTS = { weeks: 7, back: 7 };
  /** Two pills closer than this (percent of the window) share no row: about one pill width at the narrowest layout (640px). */
  const MIN_GAP_PCT = 11;
  const MAX_ROWS = 3;
  const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

  /**
   * @typedef {{id:string, file:string, versionNumber:string, name:string, health:string, date:string, row:Object}} Mark a version on the timeline (row = the dashboard row)
   * @typedef {Mark & {pct:number, rowIndex:number, folded:Mark[]}} Pill folded = pills that found no free row at its spot (shown as "+N")
   * @typedef {{productId:string, name:string, pills:Pill[], before:Mark[], after:Mark[], rows:number}} Lane
   */

  const markOf = (r) => ({ id: r.id, file: r.file, versionNumber: r.versionNumber, name: r.name, health: r.health, date: r.plannedRelease, row: r });

  /** Gives each pill (sorted by date) the lowest of MAX_ROWS rows whose last pill is at least MIN_GAP_PCT away; one that fits nowhere folds into the pill that blocks it in the last row. */
  function placeRows(pills) {
    const last = [];
    const holder = [];
    pills.forEach((p) => {
      let r = 0;
      while (r < MAX_ROWS && last[r] !== undefined && p.pct - last[r] < MIN_GAP_PCT) r += 1;
      if (r === MAX_ROWS) { holder[MAX_ROWS - 1].folded.push(markOf(p.row)); p.rowIndex = -1; return; }
      p.rowIndex = r;
      last[r] = p.pct;
      holder[r] = p;
    });
    return pills.filter((p) => p.rowIndex !== -1);
  }

  /**
   * @param {Object[]} rows dashboard rows (only active ones with a valid planned date are drawn; the active undated ones go to undatedMarks)
   * @param {Date|string|number} now
   * @param {{products?:{id:string,name:string}[], weeks?:number, back?:number}} [opts] products fixes the lane order (settings order); weeks/back size the window (default 7 weeks, a week back)
   * @returns {{start:string, end:string, todayPct:number, ticks:{date:string, pct:number, isToday:boolean}[], lanes:Lane[], undated:number, undatedMarks:Mark[]}} undatedMarks = the active versions without a valid date (the "ללא תאריך" row), by version number
   *   pct = share of the window in percent (0 = start, 100 = end); a version before the start / after the end goes to its lane's before / after list
   */
  function build(rows, now, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const today = C.todayStr(now);
    const start = C.addDays(today, -o.back);
    const span = o.weeks * 7;
    const pct = (date) => (C.dayDiff(date, start) / span) * 100;
    const ticks = [];
    for (let d = 0; d <= span; d += 7) { const date = C.addDays(start, d); ticks.push({ date, pct: pct(date), isToday: date === today }); }
    const active = (rows || []).filter((r) => C.isActiveStatus(r.status));
    const dated = active.filter((r) => YMD_RE.test(r.plannedRelease || ''));
    const lanes = W.groupBySystem(dated.slice().sort((a, b) => (a.plannedRelease < b.plannedRelease ? -1 : a.plannedRelease > b.plannedRelease ? 1 : 0)), (opts && opts.products) || null).map((g) => {
      const inside = [];
      const lane = { productId: g.productId, name: g.name, pills: [], before: [], after: [], rows: 1 };
      g.rows.forEach((r) => {
        const x = pct(r.plannedRelease);
        if (x < 0) lane.before.push(markOf(r));
        else if (x > 100) lane.after.push(markOf(r));
        else inside.push(Object.assign(markOf(r), { pct: x, rowIndex: 0, folded: [] }));
      });
      lane.pills = placeRows(inside);
      lane.rows = lane.pills.reduce((m, p) => Math.max(m, p.rowIndex + 1), 1);
      return lane;
    });
    const undatedRows = active.filter((r) => !YMD_RE.test(r.plannedRelease || '')).sort((a, b) => String(a.versionNumber || '').localeCompare(String(b.versionNumber || ''), 'en', { numeric: true }));
    return { start, end: C.addDays(start, span), todayPct: pct(today), ticks, lanes, undated: undatedRows.length, undatedMarks: undatedRows.map(markOf) };
  }

  const api = { MIN_GAP_PCT, MAX_ROWS, build };
  const VT = (root.VT = root.VT || {});
  VT.timeline = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
