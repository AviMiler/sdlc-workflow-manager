// "אישורי AI" screen (SPEC 5.16, every user): the approval requests the user's own AI agent made through the MCP server: open ones (pending or approved and not yet run, within 24 hours) with the tool's Hebrew name, the administrator's explanation and the exact arguments, to approve, reject (optional reason) or cancel; and the user's earlier requests. Approval is given only here, by the user who ran the agent; the server's authorizer refuses it from anyone else or from the MCP server.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const M = VT.mcpAdmin;
  const toast = VT.ui.toast;

  const HISTORY_SHOWN = 20;
  const VARIANTS = { pending: 'warn', approved: 'info', rejected: 'danger', cancelled: 'neutral', used: 'ok', expired: 'neutral' };

  /**
   * Re-reads the signed-in user's request file and paints the rail number (pending, unexpired requests). Never throws.
   * @param {Object} ctx @returns {Promise<void>}
   */
  async function refreshCount(ctx) {
    if (!ctx.user || !ctx.store) return;
    try {
      const r = await ctx.store.readJson(M.requestsPath(ctx.user.id));
      VT.ui.topbar.paintApprovals(r.state === 'ok' ? M.pendingCount(r.doc, ctx.now()) : 0);
    } catch (e) { /* the number stays as last painted */ }
  }

  /**
   * View renderer for 'aiApprovals'. Reads the user's request file on entry, after every decision and on "רענון".
   * @param {HTMLElement} container @param {Object} ctx @returns {void}
   */
  function render(container, ctx) {
    const path = M.requestsPath(ctx.user.id);
    let file = { state: 'missing', doc: null };
    const body = h('div');

    async function load() {
      file = await ctx.store.readJson(path);
      draw();
      VT.ui.topbar.paintApprovals(file.state === 'ok' ? M.pendingCount(file.doc, ctx.now()) : 0);
    }

    async function decide(r, status, reason) {
      const res = await ctx.store.save(path, { base: file.doc, dirty: M.decision(r, status, reason), actor: ctx.user });
      if (res.status === 'saved') toast.show('success', { approved: 'הבקשה אושרה. הסוכן יבצע אותה כשיקרא שוב לאותו כלי עם אותם פרמטרים.', rejected: 'הבקשה נדחתה', cancelled: 'הבקשה בוטלה' }[status]);
      else if (res.status === 'conflicts' || res.status === 'edit') toast.show('error', 'הבקשה השתנתה בינתיים (אולי כבר בוצעה). הרשימה נטענה מחדש.');
      else if (res.status === 'forbidden') toast.show('error', 'הפעולה נדחתה בשרת: רק המשתמש שהפעיל את הסוכן מחליט, ורק במסך הזה.');
      else toast.show('error', 'השמירה נכשלה: ' + root.VT.format.errorText(res.error || res.status));
      await load();
    }

    const run = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));

    async function reject(r) {
      const reason = await VT.ui.modal.prompt('דחיית בקשה', 'סיבה (לא חובה)', { required: false, multiline: true, okLabel: 'דחייה', help: 'הסוכן יקבל את הסיבה בפעם הבאה שינסה את אותה פעולה.' });
      if (reason === null) return;
      await decide(r, 'rejected', reason);
    }

    function card(r) {
      const state = M.stateOf(r.content, ctx.now());
      const busy = ctx.readOnly;
      return h('div', { class: 'card mcp-request', dataset: { request: r.id } },
        h('div', { class: 'mcp-request-head' }, h('h3', null, r.content.label || r.content.tool), h('span', { class: 'mcp-code ltr', dir: 'ltr' }, r.content.tool), ' ', C.chip(M.STATE_LABELS[state], VARIANTS[state])),
        h('div', { class: 'mcp-explanation' }, h('div', { class: 'muted' }, 'הסבר:'), h('p', null, r.content.explanation)),
        h('div', { class: 'muted' }, 'הפרמטרים שהסוכן שלח:'),
        h('pre', { class: 'mcp-args ltr', dir: 'ltr' }, JSON.stringify(r.content.args, null, 2)),
        h('p', { class: 'muted' }, 'נוצרה: ' + VT.format.formatDateTime(r.content.createdAt) + ' · בתוקף עד: ' + VT.format.formatDateTime(M.expiresAt(r.content)) + ' · קוד: ', h('span', { class: 'ltr', dir: 'ltr' }, r.id)),
        h('div', { class: 'mcp-actions' }, state === 'pending' ? [
          h('button', { type: 'button', class: 'btn btn-primary', disabled: busy, onClick: run('אישור בקשה', () => decide(r, 'approved')) }, 'אישור'), ' ',
          h('button', { type: 'button', class: 'btn btn-danger', disabled: busy, onClick: run('דחיית בקשה', () => reject(r)) }, 'דחייה'), ' ',
          h('button', { type: 'button', class: 'btn btn-ghost', disabled: busy, onClick: run('ביטול בקשה', () => decide(r, 'cancelled')) }, 'ביטול הבקשה')
        ] : h('button', { type: 'button', class: 'btn', disabled: busy, onClick: run('ביטול אישור', () => decide(r, 'cancelled')) }, 'ביטול האישור')));
    }

    function draw() {
      const now = ctx.now();
      const all = file.state === 'ok' ? M.requestList(file.doc, ctx.user.id) : [];
      const open = all.filter((r) => { const s = M.stateOf(r.content, now); return s === 'pending' || s === 'approved'; });
      const closed = all.filter((r) => open.indexOf(r) === -1).slice(0, HISTORY_SHOWN);
      VT.dom.mount(body,
        file.state !== 'ok' && file.state !== 'missing' ? h('div', { class: 'banner banner-error', role: 'alert' }, 'קובץ הבקשות שלך (' + path + ') פגום או לא קריא (' + file.state + '). הוא לא נדרס.') : null,
        open.length ? open.map(card) : h('div', { class: 'card' }, C.emptyState({ icon: 'aiApprovals', title: 'אין בקשות שממתינות לך.', text: 'כשסוכן ה־AI שפועל בשמך מבקש לבצע פעולה שדורשת אישור, הבקשה מופיעה כאן עם הסבר. בקשה בתוקף 24 שעות.' })),
        closed.length ? h('section', { class: 'mcp-history' }, h('h3', null, 'בקשות קודמות'),
          h('table', { class: 'data' }, h('thead', null, h('tr', null, ['נוצרה', 'פעולה', 'מצב', 'סיבה'].map((x) => h('th', null, x)))),
            h('tbody', null, closed.map((r) => { const s = M.stateOf(r.content, now); return h('tr', { dataset: { request: r.id } }, h('td', null, VT.format.formatDateTime(r.content.createdAt)), h('td', null, r.content.label || r.content.tool), h('td', null, C.chip(M.STATE_LABELS[s], VARIANTS[s])), h('td', null, r.content.reason || '')); })))) : null);
    }

    VT.dom.mount(container, h('div', { class: 'view-header dash-head' },
      h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'אישורי AI'),
        h('p', { class: 'view-subtitle muted' }, 'פעולות שסוכן ה־AI שלך ביקש לבצע ושהמנהל הגדיר שדורשות אישור. האישור ניתן רק כאן, לא בשיחה עם הסוכן.')),
      h('span', { class: 'topbar-spacer' }), h('button', { type: 'button', class: 'btn btn-small', onClick: run('טעינת הבקשות', load) }, 'רענון')), body);
    return load();
  }

  VT.ui.aiApprovalsView = { render, refreshCount };
  VT.ui.registerView('aiApprovals', render);
})(window);
