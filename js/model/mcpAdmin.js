// MCP admin layer, page side (SPEC 5.16, pure): config/mcp-admin.json (per tool: on/off, needs approval, the approver's explanation; missing = on, no approval) and the approval requests in config/mcp-requests/<user>.json (state with the 24-hour expiry, Hebrew labels, the decision a person sends, the open count for the rail). The server's authorizer enforces every rule; this only reads and builds what the screens show and send.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;

  const ADMIN_PATH = 'config/mcp-admin.json';
  const REQUESTS_DIR = 'config/mcp-requests';
  const LIFETIME_MS = 24 * 60 * 60 * 1000;
  const MAX_EXPLANATION = 2000;
  const MAX_REASON = 500;
  /** Hebrew text of each request state (expired is derived, never stored). */
  const STATE_LABELS = { pending: 'ממתינה לאישור', approved: 'אושרה, טרם בוצעה', rejected: 'נדחתה', cancelled: 'בוטלה', used: 'בוצעה', expired: 'פג תוקף' };
  const STATES = ['pending', 'approved', 'rejected', 'cancelled', 'used', 'expired'];

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => isPlain(o) && Object.prototype.hasOwnProperty.call(o, k);

  /** @param {string} userId @returns {string} that user's request file */
  const requestsPath = (userId) => REQUESTS_DIR + '/' + userId + '.json';

  /** @returns {Object} the empty admin file a first save creates */
  const emptyAdminDoc = () => ({ schemaVersion: 1, tools: {} });

  /**
   * @param {Object|null} doc the admin file (null = missing) @param {string} tool
   * @returns {{enabled:boolean, approval:boolean, explanation:string, rev:(number|null)}} off only for enabled === false, approval only for approval === true; rev of the stored entry (null = none)
   */
  function policyOf(doc, tool) {
    const el = doc && has(doc.tools, tool) && isPlain(doc.tools[tool]) ? doc.tools[tool] : null;
    if (!el) return { enabled: true, approval: false, explanation: '', rev: null };
    return { enabled: el.enabled !== false, approval: el.approval === true, explanation: typeof el.explanation === 'string' ? el.explanation : '', rev: typeof el.rev === 'number' ? el.rev : null };
  }

  /** @param {{enabled:boolean, approval:boolean, explanation:string}} p @returns {string|null} Hebrew problem, null when it can be saved */
  function entryProblem(p) {
    if (p.explanation.length > MAX_EXPLANATION) return 'ההסבר ארוך מ־' + MAX_EXPLANATION + ' תווים';
    if (p.approval && !p.explanation.trim()) return 'כלי שדורש אישור צריך הסבר למאשר';
    return null;
  }

  /** @param {Object} content request content @returns {string} ISO time it stops being usable ('' for a bad createdAt) */
  function expiresAt(content) {
    const t = Date.parse(content && content.createdAt);
    return isNaN(t) ? '' : new Date(t + LIFETIME_MS).toISOString();
  }

  /** @param {Object} content @param {string} nowIso @returns {string} the stored status, or 'expired' for a pending/approved request past its 24 hours */
  function stateOf(content, nowIso) {
    const s = content && content.status;
    if (s !== 'pending' && s !== 'approved') return String(s || '');
    const end = Date.parse(expiresAt(content));
    return isNaN(end) || Date.parse(nowIso) >= end ? 'expired' : s;
  }

  /**
   * @param {Object|null} doc a request file @param {string} userId whose file it is
   * @returns {{id:string, userId:string, el:Object, content:Object}[]} newest first (createdAt, then id)
   */
  function requestList(doc, userId) {
    const map = doc && isPlain(doc.requests) ? doc.requests : {};
    return Object.keys(map).filter((id) => isPlain(map[id])).map((id) => ({ id, userId, el: map[id], content: E.contentOf(map[id]) }))
      .sort((a, b) => (String(b.content.createdAt) > String(a.content.createdAt) ? 1 : String(b.content.createdAt) < String(a.content.createdAt) ? -1 : (b.id > a.id ? 1 : -1)));
  }

  /** @param {Object|null} doc @param {string} userId @param {string} nowIso @returns {Object[]} the requests a person can still act on (pending or approved, not expired) */
  const openRequests = (doc, userId, nowIso) => requestList(doc, userId).filter((r) => { const s = stateOf(r.content, nowIso); return s === 'pending' || s === 'approved'; });

  /** @param {Object|null} doc @param {string} nowIso @returns {number} pending, unexpired requests (the rail's number) */
  const pendingCount = (doc, nowIso) => requestList(doc, '').filter((r) => stateOf(r.content, nowIso) === 'pending').length;

  /**
   * The dirty entry of a decision (only status, and on a rejection an optional reason, change).
   * @param {{id:string, el:Object, content:Object}} r @param {'approved'|'rejected'|'cancelled'} status @param {string} [reason]
   * @returns {Object} {'mcpRequest:<id>': {baseRev, newContent}}
   */
  function decision(r, status, reason) {
    const c = Object.assign({}, r.content, { status });
    delete c.reason;
    if (status === 'rejected' && reason) c.reason = String(reason).slice(0, MAX_REASON);
    return { ['mcpRequest:' + r.id]: { baseRev: r.el.rev, newContent: c } };
  }

  /**
   * Tools grouped by category for the dashboard, filtered by text (Hebrew name or English name) and "write tools only".
   * @param {{categories:string[], tools:{name:string, category:string, label:string, write:boolean}[]}} catalog @param {{text?:string, writeOnly?:boolean}} f
   * @returns {{category:string, tools:Object[]}[]} non-empty groups in catalog order
   */
  function groupTools(catalog, f) {
    const words = String(f.text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const keep = (t) => (!f.writeOnly || t.write) && words.every((w) => (t.label + ' ' + t.name).toLowerCase().indexOf(w) !== -1);
    return catalog.categories.map((category) => ({ category, tools: catalog.tools.filter((t) => t.category === category && keep(t)) })).filter((g) => g.tools.length > 0);
  }

  const api = {
    ADMIN_PATH, REQUESTS_DIR, LIFETIME_MS, MAX_EXPLANATION, MAX_REASON, STATE_LABELS, STATES,
    requestsPath, emptyAdminDoc, policyOf, entryProblem, expiresAt, stateOf, requestList, openRequests, pendingCount, decision, groupTools
  };
  const VT = (root.VT = root.VT || {});
  VT.mcpAdmin = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
