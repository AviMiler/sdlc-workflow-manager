// Permissions screen, memberships part: members of each system (permissions file) and of a chosen version (version file), added and removed (hidden) as immediate, individually saved actions.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const S = VT.session;
  const ADM = VT.permissionsAdmin;
  const SET = VT.settings;
  const C = VT.ui.controls;
  const toast = VT.ui.toast;

  const activeUsers = (env) => Object.keys(env.users().users || {}).filter((id) => !env.users().users[id].hidden && VT.users.statusOf(env.users().users[id]) === 'active');
  const nameOf = (env, id) => (env.users().users[id] || {}).name || id;
  const userOptions = (env, exclude) => [{ id: '', label: 'בחרו משתמש' }].concat(activeUsers(env).filter((id) => exclude.indexOf(id) === -1).map((id) => ({ id, label: nameOf(env, id) })));

  const NO_RIGHT = 'אין לך הרשאת ניהול חברות בהיקף הזה (נדרשת הרשאת ניהול חברות במערכת או בגירסה, או הרשאת ניהול הרשאות), ולכן הרשימה מוצגת לקריאה בלבד.';

  /** @param {Object} env @param {Object} scope system or version scope @returns {boolean} the store accepts a member change here: members.manage in the scope, or permissions.manage */
  const mayManage = (env, scope) => VT.ui.access.can(env.ctx, 'members.manage', scope) || VT.ui.access.can(env.ctx, 'permissions.manage');

  /** One members table + add row. `members` = user ids, `onAdd(userId)` / `onRemove(userId)` do the saving; `allowed` false shows the list with an explanation and no controls. */
  function memberList(env, members, onAdd, onRemove, allowed) {
    let picked = '';
    const run = (label, fn) => () => Promise.resolve().then(fn).then(env.draw).catch((e) => toast.reportError(label, e));
    const rows = members.map((id) => h('tr', null, h('td', null, nameOf(env, id)),
      allowed === false ? null : h('td', { class: 'settings-actions' }, h('button', { type: 'button', class: 'btn btn-small', onClick: run('הסרת חבר', () => onRemove(id)) }, 'הסרה'))));
    return h('div', null,
      rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' }, h('tbody', null, rows))) : h('p', { class: 'muted' }, 'אין חברים.'),
      allowed === false ? h('p', { class: 'banner banner-readonly' }, NO_RIGHT) : h('div', { class: 'list-row' }, C.select(userOptions(env, members), '', (v) => { picked = v; }),
        h('button', { type: 'button', class: 'btn btn-small', onClick: run('הוספת חבר', () => { if (picked) return onAdd(picked); return undefined; }) }, 'הוספת חבר')));
  }

  /** Saves a membership change in permissions.json through a short session on a fresh read; the screen's own permissions session then adopts the saved document. */
  async function savePermissionsEdit(env, edit) {
    const out = await VT.ui.accessRequest.savePermissions(env.ctx, edit);
    if (out.status === 'saved') env.permsSession.rebase(out.doc);
  }

  function systemSection(env, product) {
    const members = Object.keys(env.perms().memberships || {}).filter((k) => k.indexOf(product.id + ':') === 0 && !env.perms().memberships[k].hidden).map((k) => k.slice(product.id.length + 1));
    const key = (userId) => ADM.membershipKey(product.id, userId);
    return h('div', { class: 'membership-system' }, h('h4', null, product.name),
      memberList(env, members,
        (userId) => savePermissionsEdit(env, (s) => s.set('membership:' + key(userId), { hidden: false })),
        (userId) => savePermissionsEdit(env, (s) => s.set('membership:' + key(userId), { hidden: true })), mayManage(env, { productId: product.id })));
  }

  /** The "by version" part: a version picker, then that version's members. @returns {Promise<HTMLElement>} */
  async function versionSection(env, entries) {
    const docs = entries.filter((e) => e.state === 'ok' && e.doc && e.doc.meta && e.doc.meta.productId);
    const options = [{ id: '', label: 'בחרו גירסה' }].concat(docs.map((e) => ({ id: e.file, label: e.doc.meta.name.value + ' ' + e.doc.meta.versionNumber.value + ' (' + SET.productName(env.ctx.settings, e.doc.meta.productId.value) + ')' })));
    const picker = C.select(options, env.state.selectedVersion || '', (v) => { env.state.selectedVersion = v; env.draw(); });
    let body = null;
    if (env.state.selectedVersion) {
      const path = 'versions/' + env.state.selectedVersion;
      const r = await env.ctx.store.readJson(path);
      if (r.state === 'ok') {
        const doc = r.doc;
        const members = Object.keys(doc.members || {}).filter((id) => !doc.members[id].hidden);
        const save = async (edit) => {
          const session = S.createSession(doc, { actor: env.ctx.user, now: env.ctx.now });
          edit(session);
          await env.ctx.save(path, session);
        };
        body = memberList(env, members,
          (userId) => save((s) => s.set('member:' + userId, ADM.memberContent('manual'), 'הוספה ידנית')),
          (userId) => save((s) => s.set('member:' + userId, { via: doc.members[userId].via, hidden: true }, 'הסרה')), mayManage(env, VT.permissions.scopeOfVersion(doc)));
      } else body = h('p', { class: 'muted' }, 'הגירסה לא נקראה (' + r.state + ').');
    }
    return h('div', { class: 'membership-version' }, h('h4', null, 'לפי גירסה'), C.row('גירסה', picker), body);
  }

  /** @param {Object} env @returns {Promise<HTMLElement>} the memberships card (every visible system, then the by-version part) */
  async function membersCard(env) {
    const entries = (await env.ctx.store.loadVersions()).entries;
    const products = SET.activeProducts(env.ctx.settings);
    return h('div', { class: 'card' }, h('h3', null, 'חברויות'),
      h('p', { class: 'muted' }, 'חבר במערכת רואה ופועל בכל גירסאותיה, כולל עתידיות. חבר בגירסה בלבד לא מקבל כלום ברמת המערכת. הסרה מסתירה, ואינה מוחקת.'),
      products.map((p) => systemSection(env, p)), await versionSection(env, entries));
  }

  VT.ui.permissionsMembers = { membersCard };
})(window);
