// Join requests (SPEC 5.2א): the no-access screen with "request access", the waiting screen of a pending registration, the approvers' queue view, deciding a request, and the top-bar badge count.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const S = VT.session;
  const ADM = VT.permissionsAdmin;
  const SET = VT.settings;
  const C = VT.ui.controls;
  const toast = VT.ui.toast;

  const PERMS_PATH = 'config/permissions.json';
  const versionPath = (file) => 'versions/' + file;

  /** @param {Object[]} entries loaded version entries @returns {Object<string,{file:string, productId:string, memberIds:string[]}>} version id -> what routing a request needs to know */
  function versionIndex(entries) {
    const index = {};
    entries.filter((e) => e.state === 'ok' && e.doc && e.doc.meta && e.doc.meta.productId).forEach((e) => {
      const scope = VT.permissions.scopeOfVersion(e.doc);
      index[e.doc.id] = { file: e.file, productId: scope.productId, memberIds: scope.memberIds, name: e.doc.meta.name && e.doc.meta.name.value, number: e.doc.meta.versionNumber && e.doc.meta.versionNumber.value };
    });
    return index;
  }

  /** @param {Object} ctx @returns {Promise<Object>} versionIndex over the (shared, cached) versions load */
  async function loadIndex(ctx) {
    return versionIndex(await VT.ui.dashboard.loadEntries(ctx));
  }

  /**
   * Edits config/permissions.json through a short session on a fresh read and saves it (own join requests are exempt from permissions; decisions are authorized by the store).
   * @param {Object} ctx @param {(session:Object, doc:Object)=>void} edit @returns {Promise<Object>} the saveFlow outcome (status 'saved' when it worked); reloads ctx.access afterwards
   */
  async function savePermissions(ctx, edit) {
    const r = await ctx.store.readJson(PERMS_PATH);
    if (r.state !== 'ok') throw new Error('קובץ ההרשאות אינו קריא (' + r.state + ')');
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    edit(session, r.doc);
    const out = await ctx.save(PERMS_PATH, session);
    await ctx.reloadAccess();
    return out;
  }

  /**
   * Saves a join request of the signed-in user.
   * @param {Object} ctx @param {{scopeType:'product'|'version', scopeId:string, productId:string, file?:string, message?:string}} input @returns {Promise<boolean>} true when saved
   */
  async function submitRequest(ctx, input) {
    const built = ADM.newRequest(input, ctx.user);
    const out = await savePermissions(ctx, (session) => session.set('request:' + built.id, built.content));
    if (out.status === 'saved') toast.show('success', 'הבקשה נשלחה לאישור');
    return out.status === 'saved';
  }

  /** @param {Object} ctx @returns {Object[]} the signed-in user's own pending requests */
  function ownPending(ctx) {
    const all = (ctx.perms && ctx.perms.requests) || {};
    return Object.keys(all).filter((id) => all[id].userId === ctx.user.id && all[id].status === 'pending').map((id) => all[id]);
  }

  /**
   * The screen shown instead of a version the user may not open: only the system name, never any version content.
   * @param {HTMLElement} container @param {Object} ctx @param {{file:string, doc:Object, archived?:boolean}} info
   * @returns {void}
   */
  function renderNoAccess(container, ctx, info) {
    const productId = info.doc.meta.productId.value;
    const product = SET.productName(ctx.settings, productId);
    const pending = ownPending(ctx);
    const forVersion = !info.archived && pending.some((r) => r.scopeType === 'version' && r.scopeId === info.doc.id);
    const forProduct = pending.some((r) => r.scopeType === 'product' && r.scopeId === productId);
    let message = '';
    const send = (input) => () => {
      submitRequest(ctx, Object.assign({ message, productId }, input)).then((ok) => { if (ok) renderNoAccess(container, ctx, info); }).catch((e) => toast.reportError('שליחת בקשה', e));
    };
    VT.dom.mount(container,
      h('div', { class: 'view-header' }, h('button', { type: 'button', class: 'btn btn-command', onClick: () => ctx.nav(info.archived ? 'archive' : 'dashboard') }, 'חזרה')),
      h('div', { class: 'card no-access' },
        h('h3', null, 'אין לך גישה לגירסה הזו'),
        h('p', null, 'הגירסה שייכת למערכת "' + product + '". כדי לראות אותה צריך להיות חבר בגירסה או במערכת.'),
        forVersion || forProduct ? h('p', { class: 'banner banner-readonly' }, 'בקשת הגישה שלך ממתינה לאישור.') : null,
        forVersion && forProduct ? null : C.row('הודעה למאשר (לא חובה)', C.textarea('', (v) => { message = v; })),
        h('div', { class: 'form-actions' },
          info.archived || forVersion ? null : h('button', { type: 'button', class: 'btn btn-primary', onClick: send({ scopeType: 'version', scopeId: info.doc.id, file: info.file }) }, 'בקש גישה לגירסה'),
          forProduct ? null : h('button', { type: 'button', class: 'btn', onClick: send({ scopeType: 'product', scopeId: productId }) }, 'בקש חברות במערכת ' + product))));
  }

  /**
   * The waiting screen of a user whose registration is pending approval (they hold no permission object yet).
   * @param {HTMLElement} container @param {Object} ctx @returns {void}
   */
  function renderPending(container, ctx) {
    const rec = (ctx.usersDoc.users || {})[ctx.user.id] || {};
    const names = (rec.requestedPositions || []).map((id) => SET.roleName(ctx.settings, id)).join(', ');
    const check = () => {
      Promise.resolve(ctx.recheckPending()).then((done) => { if (!done) toast.show('info', 'ההרשמה עדיין ממתינה לאישור'); }).catch((e) => toast.reportError('בדיקת סטטוס', e));
    };
    VT.dom.mount(container, h('div', { class: 'auth-screen' },
      h('div', { class: 'auth-brand' }, h('span', { class: 'app-logo', 'aria-hidden': 'true' }), 'מעקב גירסאות'),
      h('div', { class: 'card' },
        h('h3', null, 'ההרשמה ממתינה לאישור'),
        h('p', null, 'שלום ' + ctx.user.name + ', ההרשמה נקלטה. מנהל הרשאות צריך לאשר אותה לפני שאפשר להשתמש בכלי.'),
        names ? h('p', { class: 'muted' }, 'התפקידים שביקשת: ' + names) : null,
        h('div', { class: 'form-actions' },
          h('button', { type: 'button', class: 'btn btn-primary', onClick: check }, 'בדיקה מחדש'),
          h('button', { type: 'button', class: 'btn', onClick: () => ctx.switchUser().catch((e) => toast.reportError('החלפת משתמש', e)) }, 'החלפת משתמש')))));
  }

  /**
   * Decides a join request: approve adds the requester to the version (or system) and closes the request; reject only closes it. Safe to repeat (an existing member stays as it is).
   * @param {Object} ctx @param {string} requestId @param {'approved'|'rejected'} decision @param {string} [note] the approver's comment (kept in the request's history)
   * @returns {Promise<boolean>} true when the request is closed
   */
  async function decide(ctx, requestId, decision, note) {
    const fresh = await ctx.store.readJson(PERMS_PATH);
    if (fresh.state !== 'ok' || !fresh.doc.requests || !fresh.doc.requests[requestId]) throw new Error('הבקשה לא נמצאה');
    const request = fresh.doc.requests[requestId];
    const comment = note || (decision === 'approved' ? 'אושר' : 'נדחה');
    const closeRequest = (session) => { if (request.status !== decision) session.set('request:' + requestId, ADM.decideRequestContent(request, decision), comment); };

    if (decision === 'approved' && request.scopeType === 'version') {
      const r = await ctx.store.readJson(versionPath(request.file));
      if (r.state !== 'ok') { toast.show('error', 'הגירסה לא נמצאה, לא ניתן לאשר את הבקשה. אפשר לדחות אותה.'); return false; }
      const existing = r.doc.members && r.doc.members[request.userId];
      if (!existing || existing.hidden) {
        const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
        session.set('member:' + request.userId, ADM.memberContent('approved'), comment);
        if ((await ctx.save(versionPath(request.file), session)).status !== 'saved') return false;
      }
      return (await savePermissions(ctx, closeRequest)).status === 'saved';
    }
    return (await savePermissions(ctx, (session, doc) => {
      if (decision === 'approved') {
        const key = ADM.membershipKey(request.scopeId, request.userId);
        const existing = doc.memberships && doc.memberships[key];
        if (!existing || existing.hidden) session.set('membership:' + key, { hidden: false }, comment);
      }
      closeRequest(session);
    })).status === 'saved';
  }

  /** @param {Object} ctx @param {Object} request @param {Object} index @returns {string} where the request points: system name, or the version's name and number when known */
  function scopeText(ctx, request, index) {
    if (request.scopeType === 'product') return 'מערכת: ' + SET.productName(ctx.settings, request.scopeId);
    const v = index[request.scopeId];
    return 'גירסה: ' + (v ? (v.name || '') + ' ' + (v.number || '') : request.scopeId) + ' (' + SET.productName(ctx.settings, request.productId) + ')';
  }

  /**
   * The queue of pending requests the signed-in user may decide, with a comment box and approve/reject per request.
   * @param {Object} ctx @param {()=>void} [onChange] called after a decision @returns {Promise<HTMLElement>}
   */
  async function queueEl(ctx, onChange) {
    const index = await loadIndex(ctx);
    const list = ADM.pendingRequestsFor(ctx.user.id, ctx.perms, ctx.usersDoc, index);
    const body = h('div', { class: 'request-queue' });
    if (!list.length) return h('div', { class: 'card' }, h('h3', null, 'בקשות הצטרפות'), h('p', { class: 'muted' }, 'אין בקשות הממתינות להחלטה.'));
    list.forEach((req) => {
      let note = '';
      const who = (ctx.usersDoc.users[req.userId] || {}).name || req.userId;
      const act = (decision) => () => {
        decide(ctx, req.id, decision, note).then(async (ok) => { if (ok) { await refreshBadge(ctx); if (onChange) onChange(); } }).catch((e) => toast.reportError('החלטה בבקשה', e));
      };
      body.appendChild(h('div', { class: 'request-item' },
        h('div', null, h('strong', null, who), ' · ', scopeText(ctx, req, index)),
        req.message ? h('div', { class: 'muted' }, req.message) : null,
        C.row('הערה להחלטה', C.textarea('', (v) => { note = v; })),
        h('div', { class: 'form-actions' },
          h('button', { type: 'button', class: 'btn btn-primary btn-small', onClick: act('approved') }, 'אישור'),
          h('button', { type: 'button', class: 'btn btn-small', onClick: act('rejected') }, 'דחייה'))));
    });
    return h('div', { class: 'card' }, h('h3', null, 'בקשות הצטרפות'), body);
  }

  /** The 'accessRequests' view: the queue on its own page. @param {HTMLElement} container @param {Object} ctx @returns {Promise<void>} */
  async function renderQueueView(container, ctx) {
    const draw = async () => VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'בקשות הצטרפות')), await queueEl(ctx, draw));
    await draw();
  }

  /**
   * Recomputes how many requests wait for the signed-in user and shows it in the top bar. Does nothing costly when there are no pending requests at all.
   * @param {Object} ctx @returns {Promise<void>}
   */
  async function refreshBadge(ctx) {
    const requests = (ctx.perms && ctx.perms.requests) || {};
    const any = Object.keys(requests).some((id) => requests[id].status === 'pending');
    const count = any && ctx.user ? ADM.pendingRequestsFor(ctx.user.id, ctx.perms, ctx.usersDoc, await loadIndex(ctx)).length : 0;
    VT.ui.topbar.setRequestCount(count);
  }

  VT.ui.accessRequest = { renderNoAccess, renderPending, decide, queueEl, refreshBadge, submitRequest, savePermissions, versionIndex };
  VT.ui.registerView('accessRequests', (container, ctx) => renderQueueView(container, ctx));
})(window);
