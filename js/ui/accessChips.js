// Access chips (Layer B UI): the chips of a responsible/approvers list (user by name, position as "<name> (תפקיד)") with remove / confirm-suggestion, and the picker dialog that adds one row.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;

  /** @param {Object} ctx @param {{kind:'user'|'position', id:string}} e @returns {string} the name of the user, or "<position> (תפקיד)" */
  function label(ctx, e) {
    if (e.kind === 'user') {
      const u = ctx.usersDoc && ctx.usersDoc.users ? ctx.usersDoc.users[e.id] : null;
      return u ? u.name : e.id;
    }
    return VT.settings.roleName(ctx.settings, e.id) + ' (תפקיד)';
  }

  /** @param {Object} ctx @param {string} userId @returns {string[]} the positions the user holds now */
  const positionsOf = (ctx, userId) => {
    const u = ctx.usersDoc && ctx.usersDoc.users ? ctx.usersDoc.users[userId] : null;
    return u ? VT.users.positionsOf(u) : [];
  };

  /** @returns {{id:string, label:string}[]} active, visible users (not in `skip`), only those holding one of `restrict` when it is given */
  function userChoices(ctx, skip, restrict) {
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    return Object.keys(users)
      .filter((id) => !users[id].hidden && VT.users.statusOf(users[id]) === 'active' && skip.indexOf(id) === -1)
      .filter((id) => !restrict || positionsOf(ctx, id).some((p) => restrict.indexOf(p) !== -1))
      .map((id) => ({ id, label: users[id].name }));
  }

  /**
   * The add-a-row dialog: a user or a position (exactly one). A restricted list offers only its positions and their holders; allowUsers:false (templates) only positions.
   * @param {Object} ctx @param {{restrict?:string[], existing?:Object[], allowUsers?:boolean, onlyUsers?:boolean, title?:string}} [o]
   * @returns {Promise<{kind:'user'|'position', id:string}|null>} the chosen row, or null when cancelled
   */
  function open(ctx, o) {
    const opts = o || {};
    const existing = opts.existing || [];
    const taken = (kind) => existing.filter((e) => e.kind === kind).map((e) => e.id);
    const users = opts.allowUsers === false ? [] : userChoices(ctx, taken('user'), opts.restrict);
    const positions = opts.onlyUsers ? [] : VT.settings.activeRoles(ctx.settings).filter((r) => taken('position').indexOf(r.id) === -1 && (!opts.restrict || opts.restrict.indexOf(r.id) !== -1)).map((r) => ({ id: r.id, label: r.name }));
    const none = { id: '', label: '(בחרו)' };
    const userSel = C.select([none].concat(users), '', () => {});
    const posSel = C.select([none].concat(positions), '', () => {});
    const body = [];
    if (users.length || opts.allowUsers !== false) body.push(h('h4', null, 'משתמשים'), users.length ? userSel : h('p', { class: 'muted' }, opts.restrict ? 'אין משתמשים בתפקיד זה' : 'אין משתמשים זמינים'));
    if (!opts.onlyUsers) body.push(h('h4', null, 'תפקידים'), positions.length ? posSel : h('p', { class: 'muted' }, 'אין תפקידים זמינים'));
    return VT.ui.modal.open({
      title: opts.title || 'הוספה לרשימה', body,
      buttons: [{ label: 'הוספה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' && !!userSel.value === !!posSel.value ? 'יש לבחור משתמש אחד או תפקיד אחד' : null),
      result: (v) => (v === 'ok' ? (userSel.value ? { kind: 'user', id: userSel.value } : { kind: 'position', id: posSel.value }) : null)
    });
  }

  /**
   * @param {Object} ctx @param {Object[]} entries the rows of a list
   * @param {{restrict?:string[], readOnly?:boolean, onAdd?:()=>void, onRemove?:(entry:Object)=>void, onConfirm?:(entry:Object)=>void, emptyText?:string}} [o]
   *   restrict: the field restriction (a listed user holding none of these gets a warning); onAdd shows the "+" button; onConfirm shows "אישור ההצעה" on a suggested row
   * @returns {HTMLElement}
   */
  function chips(ctx, entries, o) {
    const opts = o || {};
    const edit = !opts.readOnly;
    const group = h('span', { class: 'chip-group access-chips', role: 'group' });
    if (!entries.length) group.appendChild(h('span', { class: 'muted' }, opts.emptyText || ''));
    entries.forEach((e) => {
      const stale = e.kind === 'user' && opts.restrict && !positionsOf(ctx, e.id).some((p) => opts.restrict.indexOf(p) !== -1);
      group.appendChild(h('span', { class: 'chip chip-' + (e.kind === 'user' ? 'primary' : 'info') + (e.suggested ? ' is-suggested' : '') },
        label(ctx, e),
        e.suggested ? h('span', { class: 'badge badge-warn' }, 'הוצע') : null,
        stale ? h('span', { class: 'badge badge-warn' }, 'אינו מחזיק עוד בתפקיד') : null,
        edit && e.suggested && opts.onConfirm ? h('button', { type: 'button', class: 'link-btn', onClick: () => opts.onConfirm(e) }, 'אישור ההצעה') : null,
        edit && opts.onRemove ? h('button', { type: 'button', class: 'link-btn', 'aria-label': 'הסרה', onClick: () => opts.onRemove(e) }, 'הסרה') : null));
    });
    if (edit && opts.onAdd) group.appendChild(h('button', { type: 'button', class: 'btn btn-small', onClick: opts.onAdd }, '+ הוספה'));
    return group;
  }

  /**
   * A checkbox per position (hidden ones only while selected), editing `selected` (an array of position ids) in place; used by the template builder where only positions can be listed.
   * @param {Object} ctx @param {string[]} selected @param {()=>void} [onChange] @returns {HTMLElement}
   */
  function positionChecks(ctx, selected, onChange) {
    const roles = VT.settings.positionsOf(ctx.settings).list.filter((r) => !r.hidden || selected.indexOf(r.id) !== -1);
    return h('div', { class: 'chip-group', role: 'group' }, roles.map((r) => C.checkbox(r.name, selected.indexOf(r.id) !== -1, (on) => {
      const at = selected.indexOf(r.id);
      if (on && at === -1) selected.push(r.id);
      if (!on && at !== -1) selected.splice(at, 1);
      if (onChange) onChange();
    })));
  }

  /** @param {Object[]} rows @returns {Object[]} the rows without the suggested mark (any manager edit confirms every suggestion of that list) */
  const plain = (rows) => rows.map((e) => ({ kind: e.kind, id: e.id }));

  VT.ui = VT.ui || {};
  VT.ui.accessChips = { chips, open, label, plain, positionsOf, userChoices, positionChecks };
})(window);
