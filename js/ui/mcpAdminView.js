// "כלי AI (MCP)" screen (SPEC 5.16, holders of mcp.manage): every MCP tool by category with its Hebrew name (English code name beside it), text search and "write tools only"; per tool an on/off switch, "needs approval" and the explanation the approver sees, saved together from a save bar; and the audit log of every user's approval requests with user and state filters. The server's authorizer decides every save.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const M = VT.mcpAdmin;
  const toast = VT.ui.toast;

  const TABS = [{ id: 'tools', label: 'כלים' }, { id: 'log', label: 'יומן אישורים' }];

  /** @param {Object} ctx @param {string} id @returns {string} the user's name, or the id */
  function userName(ctx, id) {
    const u = ctx.usersDoc && ctx.usersDoc.users ? ctx.usersDoc.users[id] : null;
    return u && u.name ? u.name : id;
  }

  /** @param {string} state @returns {HTMLElement} the state pill */
  function statePill(state) {
    const variant = { pending: 'warn', approved: 'info', rejected: 'danger', cancelled: 'neutral', used: 'ok', expired: 'neutral' }[state];
    return C.chip(M.STATE_LABELS[state] || state, variant);
  }

  /** @param {Object} args @returns {HTMLElement} the exact arguments, as sent (left to right) */
  const argsBlock = (args) => h('pre', { class: 'mcp-args ltr', dir: 'ltr' }, JSON.stringify(args, null, 2));

  /**
   * View renderer for 'mcp'. params.tab = 'tools' (default) | 'log'.
   * @param {HTMLElement} container @param {Object} ctx @param {{tab?:string}} params @returns {Promise<()=>void>} cleanup (leaves the unsaved-changes guard)
   */
  async function render(container, ctx, params) {
    if (!VT.ui.access.can(ctx, 'mcp.manage')) { // also reached by typing the address
      VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'כלי AI (MCP)')), h('div', { class: 'banner banner-error', role: 'alert' }, 'אין לך הרשאה לנהל את כלי ה־AI.'));
      return undefined;
    }
    let tab = params && params.tab === 'log' ? 'log' : 'tools';
    let catalog = null;
    let admin = { state: 'missing', doc: null };
    let drafts = {}; // tool -> {enabled, approval, explanation}
    let filter = { text: '', writeOnly: false };
    let logEntries = [];
    let logFilter = { user: '', state: '' };
    const body = h('div');
    const session = { isDirty: () => Object.keys(drafts).length > 0 };
    const saveText = h('span', { class: 'savebar-text', role: 'status' });
    const saveBar = h('div', { class: 'savebar no-print', hidden: true }, saveText,
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => { drafts = {}; draw(); } }, 'ביטול'),
      h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: () => save().catch((e) => toast.reportError('שמירת הגדרות הכלים', e)) }, VT.ui.shortcuts.saveAttrs()), 'שמירה'));
    ctx.trackSession(session, () => save());

    const current = (tool) => drafts[tool] || M.policyOf(admin.doc, tool);
    function edit(tool, patch) {
      const stored = M.policyOf(admin.doc, tool);
      const next = Object.assign({}, current(tool), patch);
      const same = next.enabled === stored.enabled && next.approval === stored.approval && next.explanation === stored.explanation;
      if (same) delete drafts[tool]; else drafts[tool] = { enabled: next.enabled, approval: next.approval, explanation: next.explanation };
    }

    async function loadAdmin() {
      const r = await ctx.store.readJson(M.ADMIN_PATH);
      admin = { state: r.state, doc: r.state === 'ok' ? r.doc : null };
    }

    async function loadLog() {
      const r = await ctx.store.loadDir(M.REQUESTS_DIR);
      logEntries = r.entries;
    }

    async function save() {
      const tools = Object.keys(drafts);
      if (!tools.length) return;
      const bad = tools.map((t) => ({ t, why: M.entryProblem(drafts[t]) })).filter((x) => x.why);
      if (bad.length) { toast.show('error', bad.map((x) => labelOf(x.t) + ': ' + x.why).join('\n')); return; }
      if (admin.state === 'missing') {
        const c = await ctx.store.createDocument(M.ADMIN_PATH, M.emptyAdminDoc(), { actor: ctx.user });
        if (c.status !== 'created' && c.status !== 'exists') { toast.show('error', 'יצירת קובץ הגדרות הכלים נכשלה: ' + root.VT.format.errorText(c.error || c.status)); return; }
        await loadAdmin();
      }
      const dirty = {};
      tools.forEach((t) => { dirty['mcpTool:' + t] = { baseRev: M.policyOf(admin.doc, t).rev, newContent: drafts[t] }; });
      const r = await ctx.store.save(M.ADMIN_PATH, { base: admin.doc, dirty, actor: ctx.user });
      if (r.status === 'saved') {
        drafts = {};
        admin = { state: 'ok', doc: r.doc };
        toast.show('success', 'הגדרות הכלים נשמרו');
      } else if (r.status === 'conflicts' || r.status === 'edit') {
        drafts = {};
        await loadAdmin();
        toast.show('error', 'השינויים לא נשמרו: מישהו אחר שינה את הגדרות הכלים בינתיים. ההגדרות נטענו מחדש.');
      } else if (r.status === 'forbidden') {
        toast.show('error', 'אין הרשאה לשנות את הגדרות הכלים (נדרש "ניהול כלי AI (MCP)").');
      } else {
        toast.show('error', 'שמירת הגדרות הכלים נכשלה: ' + root.VT.format.errorText(r.error || r.status));
      }
      draw();
    }

    const labelOf = (name) => { const t = catalog && catalog.tools.find((x) => x.name === name); return t ? t.label : name; };

    function toolRow(t) {
      const p = current(t.name);
      const changed = !!drafts[t.name];
      const locked = ctx.readOnly || (admin.state !== 'ok' && admin.state !== 'missing');
      const explain = p.approval ? C.textarea(p.explanation, (v) => { edit(t.name, { explanation: v }); paintBar(); }, {
        rows: 2, maxlength: String(M.MAX_EXPLANATION), disabled: locked, 'aria-label': 'הסבר למאשר: ' + t.label,
        placeholder: 'מה הפעולה עושה ומה המשמעות שלה (מוצג למאשר)', 'aria-invalid': p.explanation.trim() ? null : 'true'
      }) : null;
      return h('tr', { class: 'mcp-tool' + (changed ? ' is-changed' : '') + (p.enabled ? '' : ' is-off'), dataset: { tool: t.name } },
        h('td', { class: 'mcp-tool-name' }, h('b', null, t.label), h('span', { class: 'mcp-code ltr', dir: 'ltr' }, t.name), ' ', C.chip(t.write ? 'כתיבה' : 'קריאה', t.write ? 'primary' : 'neutral')),
        h('td', null, C.switch('פעיל', p.enabled, (on) => { edit(t.name, { enabled: on }); draw(); }, locked)),
        h('td', null, C.checkbox('דורש אישור', p.approval, (on) => { edit(t.name, { approval: on }); draw(); }, locked || !p.enabled), explain));
    }

    function paintBar() {
      const n = Object.keys(drafts).length;
      saveBar.hidden = n === 0;
      saveText.textContent = n === 1 ? 'שינוי אחד שלא נשמר' : n + ' שינויים שלא נשמרו';
    }

    function toolsTab() {
      if (!catalog) return h('div', { class: 'card' }, C.emptyState({ icon: 'mcp', title: 'רשימת הכלים לא נטענה.' }));
      const broken = admin.state !== 'ok' && admin.state !== 'missing';
      const all = catalog.tools.map((t) => current(t.name));
      const search = h('label', { class: 'dash-search' }, C.icon('search'), h('span', { class: 'visually-hidden' }, 'חיפוש כלי'),
        C.text(filter.text, (v) => { filter.text = v; drawList(); }, { placeholder: 'חיפוש לפי שם הכלי בעברית או באנגלית' }));
      const list = h('div');
      function drawList() {
        const gs = M.groupTools(catalog, filter);
        VT.dom.mount(list, gs.length ? gs.map((g) => h('section', { class: 'mcp-group' },
          h('div', { class: 'vgroup-head' }, g.category, h('span', { class: 'vgroup-n' }, String(g.tools.length))),
          h('table', { class: 'data mcp-tools' },
            h('colgroup', null, h('col', { class: 'mcp-col-tool' }), h('col', { class: 'mcp-col-on' }), h('col')),
            h('thead', { class: 'visually-hidden' }, h('tr', null, ['כלי', 'פעיל', 'אישור'].map((x) => h('th', null, x)))),
            h('tbody', null, g.tools.map(toolRow))))) : h('div', { class: 'card' }, C.emptyState({ icon: 'search', title: 'אין כלים שמתאימים לחיפוש.' })));
      }
      drawList();
      return [
        broken ? h('div', { class: 'banner banner-error', role: 'alert' }, 'קובץ הגדרות הכלים (' + M.ADMIN_PATH + ') פגום או לא קריא (' + admin.state + '). כל עוד הוא כך כל הכלים כבויים לסוכן. הקובץ לא נדרס.') : null,
        h('p', { class: 'muted' }, all.filter((p) => !p.enabled).length + ' כלים כבויים · ' + all.filter((p) => p.enabled && p.approval).length + ' דורשים אישור · ' + catalog.tools.length + ' בסך הכול. ',
          'כלי כבוי לא מוצג לסוכן ולא מבצע דבר. כלי שדורש אישור לא רץ עד שהמשתמש שהפעיל את הסוכן מאשר את הבקשה במסך "אישורי AI"; הרצה לבדיקה (dry_run) לא דורשת אישור.'),
        h('div', { class: 'dash-head mcp-filters' }, search, C.checkbox('כלי כתיבה בלבד', filter.writeOnly, (on) => { filter.writeOnly = on; drawList(); })),
        list];
    }

    function logTab() {
      const now = ctx.now();
      const bad = logEntries.filter((e) => e.state !== 'ok');
      const rows = [];
      logEntries.filter((e) => e.state === 'ok').forEach((e) => {
        const userId = e.file.replace(/\.json$/, '');
        M.requestList(e.doc, userId).forEach((r) => rows.push(Object.assign({ state: M.stateOf(r.content, now) }, r)));
      });
      rows.sort((a, b) => (String(b.content.createdAt) > String(a.content.createdAt) ? 1 : -1));
      const users = Array.from(new Set(rows.map((r) => r.userId)));
      const shown = rows.filter((r) => (!logFilter.user || r.userId === logFilter.user) && (!logFilter.state || r.state === logFilter.state));
      const userSel = C.select([{ id: '', label: 'כל המשתמשים' }].concat(users.map((u) => ({ id: u, label: userName(ctx, u) }))), logFilter.user, (v) => { logFilter.user = v; draw(); });
      const stateSel = C.select([{ id: '', label: 'כל המצבים' }].concat(M.STATES.map((s) => ({ id: s, label: M.STATE_LABELS[s] }))), logFilter.state, (v) => { logFilter.state = v; draw(); });
      userSel.setAttribute('aria-label', 'סינון לפי משתמש');
      stateSel.setAttribute('aria-label', 'סינון לפי מצב');
      return [
        bad.map((e) => h('div', { class: 'banner banner-error', role: 'alert' }, 'קובץ בקשות פגום או לא קריא, מדולג (לא נדרס): ' + e.path)),
        h('div', { class: 'dash-head mcp-filters' }, userSel, stateSel,
          h('button', { type: 'button', class: 'btn btn-small', onClick: () => loadLog().then(draw).catch((e) => toast.reportError('טעינת יומן האישורים', e)) }, 'רענון')),
        shown.length ? h('table', { class: 'data mcp-log' },
          h('thead', null, h('tr', null, ['נוצרה', 'משתמש', 'פעולה', 'מצב', 'עדכון אחרון', 'סיבה', 'קוד'].map((x) => h('th', null, x)))),
          h('tbody', null, shown.map((r) => h('tr', { dataset: { request: r.id } },
            h('td', null, VT.format.formatDateTime(r.content.createdAt)),
            h('td', null, userName(ctx, r.userId)),
            h('td', null, h('b', null, r.content.label || r.content.tool), ' ', h('span', { class: 'mcp-code ltr', dir: 'ltr' }, r.content.tool),
              h('details', null, h('summary', null, 'הסבר ופרמטרים'), h('p', null, r.content.explanation), argsBlock(r.content.args))),
            h('td', null, statePill(r.state)),
            h('td', null, VT.format.formatDateTime(r.el.at), r.el.by ? h('span', { class: 'vrow-sub' }, r.el.by.name || r.el.by.id) : null),
            h('td', null, r.content.reason || ''),
            h('td', { class: 'ltr', dir: 'ltr' }, r.id)))))
          : h('div', { class: 'card' }, C.emptyState({ icon: 'mcp', title: rows.length ? 'אין בקשות שמתאימות לסינון.' : 'עדיין אין בקשות אישור.' }))];
    }

    function draw() {
      VT.dom.keepScroll(() => VT.dom.mount(body, tab === 'tools' ? toolsTab() : logTab()));
      paintBar();
    }

    const tabs = C.seg(TABS, tab, (id) => { tab = id; ctx.setRouteParams(id === 'tools' ? {} : { tab: id }); draw(); }, { label: 'לשוניות' });
    VT.dom.mount(container, h('div', { class: 'view-header dash-head' },
      h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'כלי AI (MCP)'),
        h('p', { class: 'view-subtitle muted' }, 'אילו כלים סוכן ה־AI רשאי להפעיל, ואילו פעולות דורשות אישור של המשתמש בתוך Version Tracker.')),
      h('span', { class: 'topbar-spacer' }), tabs), body, saveBar);
    try {
      const [cat] = await Promise.all([ctx.store.mcpToolCatalog(), loadAdmin(), loadLog()]);
      catalog = cat;
    } catch (e) {
      toast.reportError('טעינת מסך כלי ה־AI', e);
    }
    draw();
    return () => ctx.untrackSession(session);
  }

  VT.ui.mcpAdminView = { render };
  VT.ui.registerView('mcp', render);
})(window);
