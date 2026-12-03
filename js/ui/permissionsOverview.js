// Permissions screen, overview: the header (enforcement pill and KPI tiles), the general card (enforcement switch, key holders), the "needs attention" card and the memberships pointer card.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const PERM = VT.permissions;
  const U = VT.users;
  const C = VT.ui.controls;
  const K = VT.ui.permissionsKit;

  const FIRST = 3;
  /** @param {string[]} names @returns {string} the first three names, then "ועוד N" */
  const nameList = (names) => names.slice(0, FIRST).join(', ') + (names.length > FIRST ? ' ועוד ' + (names.length - FIRST) : '');

  /**
   * Counts and lists the overview shows, from the working documents and the loaded requests.
   * @param {Object} env permissions screen environment (perms(), users(), permsSession, requests, ctx)
   * @returns {{active:number, pending:number, pendingNames:string[], roles:number, requests:number, enforcementOn:boolean, savedOn:boolean, blocked:boolean, emptyRoles:{id:string,name:string}[], unmappedPositions:string[], managers:string[], wide:string[]}}
   */
  function summarize(env) {
    const perms = env.perms();
    const users = env.users();
    const nameOf = (id) => (users.users[id] || {}).name || id;
    const visible = U.listUsers(users, {});
    const roles = perms.roles.list.filter((r) => !r.hidden);
    const managers = PERM.activeHolders(perms, users);
    const enforcementOn = perms.enforcement === 'on';
    const mapped = (id) => { const el = perms.positionRoles && perms.positionRoles[id]; return !!(el && Array.isArray(el.roleIds) && el.roleIds.length); };
    return {
      active: visible.filter((u) => u.status === 'active').length,
      pending: visible.filter((u) => u.status === 'pending').length,
      pendingNames: visible.filter((u) => u.status === 'pending').map((u) => u.name),
      roles: roles.length,
      requests: env.requests.list.length,
      enforcementOn,
      savedOn: env.permsSession.base.enforcement === 'on',
      blocked: !enforcementOn && managers.length === 0,
      emptyRoles: roles.filter((r) => !(r.objects || []).some((o) => PERM.CATALOG_BY_ID[o])).map((r) => ({ id: r.id, name: r.name || r.id })),
      unmappedPositions: K.mappablePositions(env).filter((p) => !mapped(p.id)).map((p) => p.name),
      managers: managers.map(nameOf),
      wide: PERM.activeHolders(perms, users, 'scope.all').map(nameOf)
    };
  }

  /** @returns {HTMLElement[]} the page header (title, enforcement pill) and the KPI tiles */
  function header(env, s) {
    const go = (tab, filter) => () => { if (filter) { env.state.usersFilter = filter; env.state.usersQuery = ''; } env.show(tab); };
    const pill = Object.assign(C.chip((s.enforcementOn ? 'אכיפה פעילה' : 'אכיפה כבויה') + (s.enforcementOn !== s.savedOn ? ' · ממתין לשמירה' : ''), s.enforcementOn ? 'ok' : 'warn'), { className: 'chip perm-status ' + (s.enforcementOn ? 'chip-ok' : 'chip-warn') });
    return [
      h('div', { class: 'view-header' }, h('div', { class: 'view-title' }, h('h2', null, 'הרשאות'), h('p', { class: 'view-subtitle' }, 'רולים, תפקידים, משתמשים וחברויות')), pill),
      K.kpis([
        { key: 'active', label: 'פעילים', value: s.active, icon: 'person', tone: 'ok', onClick: go('users', 'active'), hint: 'משתמשים פעילים' },
        { key: 'pending', label: 'ממתינים לאישור', value: s.pending, icon: 'clock', tone: 'warn', onClick: go('users', 'pending'), hint: 'משתמשים שנרשמו וממתינים לאישור' },
        { key: 'roles', label: 'רולים', value: s.roles, icon: 'permissions', onClick: go('roles'), hint: 'רולים פעילים' },
        { key: 'requests', label: 'בקשות פתוחות', value: s.requests, icon: 'requests', tone: 'info', onClick: go('requests'), hint: 'בקשות הצטרפות שממתינות להחלטתך' }])
    ];
  }

  /** The enforcement switch (refused without an active permissions.manage holder) and the holders of the key permissions. */
  function generalCard(env, s) {
    const holders = (label, names) => h('div', { class: 'perm-holders' }, h('span', { class: 'perm-holders-label' }, label),
      names.length ? h('span', { class: 'perm-chips' }, names.map(K.person)) : h('span', { class: 'muted' }, 'אין'));
    const toggle = C.switch('אכיפת הרשאות', s.enforcementOn, (v) => { env.permsSession.set('enforcement', v ? 'on' : 'off'); env.redraw(); }, s.blocked);
    K.focusKey(env, 'enforce', toggle.children[0]);
    return h('div', { class: 'card' }, h('h3', null, 'הגדרה כללית'),
      h('div', { class: 'perm-enforce' }, toggle,
        h('p', { class: 'muted' }, s.enforcementOn ? 'האכיפה פועלת: כל שמירה נבדקת מול ההרשאות.' : 'האכיפה כבויה: הכלי פועל כרגיל ואינו בודק הרשאות.')),
      s.blocked ? h('div', { class: 'perm-blocked' },
        h('p', { class: 'form-error' }, 'אין משתמש פעיל עם ניהול הרשאות. תנו לעצמכם רול עם ניהול הרשאות (בטאב "תפקידים לרולים" או "משתמשים"), שמרו, ואז אפשר להפעיל.'),
        h('button', { type: 'button', class: 'btn btn-small', onClick: () => { env.show('positions'); } }, 'מעבר לתפקידים לרולים')) : null,
      h('h4', null, 'בעלי הרשאות מפתח'),
      holders('ניהול הרשאות', s.managers), holders('גישה לכל המערכות והגירסאות', s.wide));
  }

  /** The "needs attention" card: what an administrator should look at, or "all fine". */
  function attentionCard(env, s) {
    const go = (tab, filter, role) => () => { if (filter) { env.state.usersFilter = filter; env.state.usersQuery = ''; } if (role) env.state.selectedRole = role; env.show(tab); };
    const items = [];
    if (s.pending) items.push({ icon: 'clock', text: 'משתמשים ממתינים לאישור (' + s.pending + '): ' + nameList(s.pendingNames), link: 'לאישור', onClick: go('users', 'pending') });
    if (s.requests) items.push({ icon: 'requests', text: 'בקשות הצטרפות ממתינות להחלטה (' + s.requests + ')', link: 'לבקשות', onClick: go('requests') });
    if (!s.enforcementOn) items.push({ icon: 'warning', text: 'האכיפה כבויה: ההרשאות אינן נבדקות', link: 'להגדרה', onClick: () => { if (env.nodes.enforce) env.nodes.enforce.focus(); } });
    if (s.emptyRoles.length) items.push({ icon: 'warning', text: 'רולים ללא אובייקטים (' + s.emptyRoles.length + '): ' + nameList(s.emptyRoles.map((r) => r.name)), link: 'לרולים', onClick: go('roles', null, s.emptyRoles[0].id) });
    if (s.unmappedPositions.length) items.push({ icon: 'info', text: 'תפקידים ללא רול (' + s.unmappedPositions.length + '): ' + nameList(s.unmappedPositions), link: 'למיפוי', onClick: go('positions') });
    return h('div', { class: 'card' }, h('h3', null, 'דורש טיפול'),
      items.length ? h('ul', { class: 'perm-attn' }, items.map((it) => h('li', { class: 'perm-attn-item' },
        h('span', { class: 'perm-attn-icon' }, C.icon(it.icon)), h('span', { class: 'perm-attn-text' }, it.text), h('button', { type: 'button', class: 'link-btn', onClick: it.onClick }, it.link))))
        : C.emptyState({ icon: 'check', title: 'הכול תקין' }));
  }

  /** @param {Object} env @param {ReturnType<typeof summarize>} s @returns {Promise<HTMLElement>} the overview tab content: general card, attention card, memberships pointer */
  async function overviewPanel(env, s) {
    return K.panel('overview', h('div', { class: 'perm-overview' }, generalCard(env, s), attentionCard(env, s), await VT.ui.permissionsMembers.membersCard(env)));
  }

  VT.ui.permissionsOverview = { summarize, header, overviewPanel };
})(window);
