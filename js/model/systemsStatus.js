// State of the systems (SPEC 5.18): pure aggregation of version rows per system - active versions by health, history, last release, next planned release, releases per month, the totals, and one system's history totals and years. No DOM, no file access; the clock is passed in.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const D = isNode ? require('./dashboard.js') : root.VT.dashboard;
  const W = isNode ? require('./dashboardViews.js') : root.VT.dashboardViews;

  const MONTHS = 12;
  /** Health values of an active version, in the order the bars stack them. */
  const HEALTHS = ['ok', 'risk', 'late', 'on_hold'];
  /** A system's state is the first of these that one of its active versions has: "on hold" only when all of them are. */
  const WORST_FIRST = ['late', 'risk', 'ok', 'on_hold'];
  const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

  /**
   * @typedef {{file:string, archived:boolean, productId:string, productName:string, name:string, versionNumber:string, status:string, statusAt:string, plannedRelease:string,
   *   health:string, currentStage:({title:string,index:number,total:number}|null), unstaffed?:number, teamDamaged?:boolean, teamMapDamaged?:boolean}} Row one version; `file` is the route's file (an "archive/..." path when archived)
   * @typedef {{id:string, name:string, hidden:boolean, ownerIds:string[]}} SystemIn a system of the settings, in settings order
   * @typedef {{id:string, name:string, ownerIds:string[], state:string, attention:number, counts:{ok:number,risk:number,late:number,on_hold:number}, active:Row[], history:Row[], lastReleased:Row|null, next:Row|null}} SystemState state = one of WORST_FIRST or 'none' (no active version)
   * @typedef {{key:string, rows:Row[]}} Month key = "YYYY-MM"
   */

  const dayOf = (iso) => (Number.isNaN(Date.parse(iso)) ? '' : C.todayStr(iso));
  const byNumber = (a, b) => String(a.versionNumber || '').localeCompare(String(b.versionNumber || ''), 'en', { numeric: true });
  const timeOf = (row) => Date.parse(row.statusAt) || 0;
  const newestFirst = (a, b) => timeOf(b) - timeOf(a) || byNumber(b, a);
  const soonestFirst = (a, b) => (a.plannedRelease || '9999').localeCompare(b.plannedRelease || '9999') || byNumber(a, b);

  /**
   * Version rows from the loaded files. A version found both live and in the archive (the same document id) counts once, the live file winning; of two archive copies the one with the later status change wins.
   * Unusable files become warnings (dashboard.buildDashboard).
   * @param {Object[]} live entries of versions/ (storage.loadVersions) @param {Object[]} archived entries of archive.listArchive
   * @param {Object} ctx the name and risk-rule lookups of dashboard.buildDashboard @param {Date|string|number} now
   * @returns {{rows:Row[], warnings:{file:string,kind:string,error:string}[]}}
   */
  function rowsFrom(live, archived, ctx, now) {
    const read = (entries, isArchive) => {
      const built = D.buildDashboard(entries, ctx, now);
      return { warnings: built.warnings, rows: built.rows.map((r, i) => Object.assign(r, { archived: isArchive, statusAt: built.docs[i].meta.status.at || '' })) };
    };
    const a = read(live, false);
    const b = read((archived || []).map((e) => Object.assign({}, e, { file: e.path || 'archive/' + e.year + '/' + e.file })), true);
    const taken = new Set(a.rows.map((r) => r.id).filter(Boolean));
    const kept = b.rows.slice().sort(newestFirst).filter((r) => {
      if (!r.id) return true;
      if (taken.has(r.id)) return false;
      taken.add(r.id);
      return true;
    });
    return { rows: a.rows.concat(kept), warnings: a.warnings.concat(b.warnings) };
  }

  /** @returns {SystemState} */
  function stateOf(system, rows, now) {
    const today = C.todayStr(now);
    const active = rows.filter((r) => C.isActiveStatus(r.status)).sort(soonestFirst);
    const history = rows.filter((r) => !C.isActiveStatus(r.status)).sort(newestFirst);
    const counts = { ok: 0, risk: 0, late: 0, on_hold: 0 };
    active.forEach((r) => { const k = W.healthOf(r, now); if (k in counts) counts[k] += 1; });
    return {
      id: system.id, name: system.name, ownerIds: system.ownerIds.slice(), counts, active, history,
      state: WORST_FIRST.find((k) => counts[k] > 0) || 'none',
      attention: active.filter((r) => W.needsAttention(r, now)).length,
      lastReleased: history.find((r) => r.status === 'released') || null,
      next: active.find((r) => YMD_RE.test(r.plannedRelease || '') && r.plannedRelease >= today) || null
    };
  }

  /** @param {Row[]} rows @param {Date|string|number} now @returns {Month[]} the last MONTHS calendar months, oldest first, each with the versions released in it (by status time, local calendar) */
  function releasesByMonth(rows, now) {
    const [year, month] = C.todayStr(now).split('-').map(Number);
    const months = [];
    for (let back = MONTHS - 1; back >= 0; back -= 1) {
      const at = year * 12 + (month - 1) - back;
      months.push({ key: Math.floor(at / 12) + '-' + String((at % 12) + 1).padStart(2, '0'), rows: [] });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));
    rows.filter((r) => r.status === 'released').sort(newestFirst).forEach((r) => {
      const m = byKey.get(dayOf(r.statusAt).slice(0, 7));
      if (m) m.rows.push(r);
    });
    return months;
  }

  /**
   * @param {SystemIn[]} systems the settings' systems (hidden ones included) @param {Row[]} rows @param {Date|string|number} now
   * @returns {{systems:SystemState[], months:Month[], totals:{systems:number, active:number, attention:number, noOwner:number}}}
   *   systems: those needing attention first, otherwise settings order, then systems not in the settings (deleted). Like the releases screen, no version is dropped: a hidden or deleted system appears when it has versions (a hidden one without any is left out).
   */
  function build(systems, rows, now) {
    const byId = new Map();
    rows.forEach((r) => { if (!byId.has(r.productId)) byId.set(r.productId, []); byId.get(r.productId).push(r); });
    const known = new Set(systems.map((s) => s.id));
    const listed = systems.filter((s) => !s.hidden || byId.has(s.id));
    byId.forEach((list, id) => { if (!known.has(id)) listed.push({ id, name: list[0].productName || id, hidden: false, ownerIds: [] }); });
    const states = listed.map((s) => stateOf(s, byId.get(s.id) || [], now));
    const ordered = states.filter((s) => s.attention > 0).concat(states.filter((s) => s.attention === 0));
    const sum = (f) => states.reduce((n, s) => n + f(s), 0);
    return {
      systems: ordered, months: releasesByMonth(rows, now),
      totals: { systems: states.length, active: sum((s) => s.active.length), attention: sum((s) => s.attention), noOwner: states.filter((s) => !s.ownerIds.length).length }
    };
  }

  /**
   * The figures of one system's screen that the overview does not need.
   * @param {SystemState} system @param {Date|string|number} now
   * @returns {{released:number, cancelled:number, months:Month[], years:{year:string, rows:Row[]}[]}} years: the history by the calendar year of the status change, newest first; year "" = no readable date (last)
   */
  function detail(system, now) {
    const years = new Map();
    system.history.forEach((r) => { // already newest first
      const year = dayOf(r.statusAt).slice(0, 4);
      if (!years.has(year)) years.set(year, []);
      years.get(year).push(r);
    });
    const count = (status) => system.history.filter((r) => r.status === status).length;
    return {
      released: count('released'), cancelled: count('cancelled'), months: releasesByMonth(system.history, now),
      years: Array.from(years, ([year, rows]) => ({ year, rows }))
    };
  }

  /** @param {SystemState[]} states @param {string} text @param {(userId:string)=>string} userName @returns {SystemState[]} those whose name or an owner's name holds every word of the text */
  function search(states, text, userName) {
    const words = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return states.filter((s) => {
      const hay = [s.name].concat(s.ownerIds.map(userName)).join('\n').toLowerCase();
      return words.every((w) => hay.indexOf(w) !== -1);
    });
  }

  const api = { MONTHS, HEALTHS, rowsFrom, build, detail, search };
  const VT = (root.VT = root.VT || {});
  VT.systemsStatus = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
