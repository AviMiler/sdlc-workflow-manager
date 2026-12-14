// Team chips (UI helpers of the version team): position names, who holds a position, the position checkboxes of a field's performers, performer chips, the active-holder picker, the "waiting for staffing" line and the approval hint.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const TEAM = VT.team;

  /** @param {Object} ctx @param {string} positionId @returns {string} the position's display name */
  const label = (ctx, positionId) => VT.settings.roleName(ctx.settings, positionId);

  /** @param {Object} ctx @param {string} userId @returns {Object|null} the user record, if any */
  const userOf = (ctx, userId) => (ctx.usersDoc && ctx.usersDoc.users ? ctx.usersDoc.users[userId] || null : null);

  /** @param {Object} ctx @param {string} userId @returns {string} the user's name (the id when unknown) */
  const userName = (ctx, userId) => { const u = userOf(ctx, userId); return u ? u.name : userId; };

  /** @param {Object} ctx @param {string} userId @param {string} positionId @returns {boolean} the user exists and holds the position now (a team entry whose holder lost it is "stale") */
  function holds(ctx, userId, positionId) {
    const u = userOf(ctx, userId);
    return !!u && VT.users.positionsOf(u).indexOf(positionId) !== -1;
  }

  /** @param {Object} ctx @param {string} positionId @returns {{id:string,label:string}[]} the active, visible users who hold the position (the only ones who can be added to it) */
  function holders(ctx, positionId) {
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    return Object.keys(users)
      .filter((id) => !users[id].hidden && VT.users.statusOf(users[id]) === 'active' && holds(ctx, id, positionId))
      .map((id) => ({ id, label: users[id].name }));
  }

  /**
   * A checkbox per position (hidden ones only while selected), editing `selected` (an array of position ids) in place.
   * @param {Object} ctx @param {string[]} selected @param {{onChange?:()=>void, disabled?:boolean}} [o] @returns {HTMLElement}
   */
  function positionChecks(ctx, selected, o) {
    const opts = o || {};
    const roles = VT.settings.positionsOf(ctx.settings).list.filter((r) => !r.hidden || selected.indexOf(r.id) !== -1);
    return h('div', { class: 'chip-group', role: 'group' }, roles.map((r) => C.checkbox(r.name, selected.indexOf(r.id) !== -1, (on) => {
      const at = selected.indexOf(r.id);
      if (on && at === -1) selected.push(r.id);
      if (!on && at !== -1) selected.splice(at, 1);
      if (opts.onChange) opts.onChange();
    }, opts.disabled)));
  }

  /**
   * The performer chips of a field: every team member, the positions, or a danger chip when nobody can perform it.
   * @param {Object} ctx @param {Object} item the field (its access element is read) @returns {HTMLElement[]}
   */
  function specChips(ctx, item) {
    const spec = TEAM.performersSpec(item);
    if (spec.mode === 'none' && !spec.damaged) return [];
    if (spec.damaged) return [C.chip('ללא מבצעים', 'danger')];
    if (spec.mode === 'all') return [C.chip('כל חברי הגירסה', 'info')];
    return spec.positions.map((p) => C.chip(label(ctx, p), 'info'));
  }

  /** Dialog with one select over `choices`; resolves to the chosen id, or null when cancelled (or when there is nobody to choose). */
  function pickFrom(title, choices, emptyText) {
    const sel = VT.ui.userPicker.create(choices, '', () => {}, { label: 'משתמש' });
    return VT.ui.modal.open({
      title, body: choices.length ? [sel] : [h('p', { class: 'muted' }, emptyText)],
      buttons: choices.length ? [{ label: 'הוספה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }] : [{ label: 'סגירה', value: null }],
      validate: (v) => (v === 'ok' && !sel.value ? 'יש לבחור משתמש' : null),
      result: (v) => (v === 'ok' ? sel.value : null)
    });
  }

  /**
   * Picker dialog for adding a user to a position: only active holders of it that are not already on it.
   * @param {Object} ctx @param {string} positionId @param {string[]} [skip] user ids already on the position @returns {Promise<string|null>} the chosen user id, or null when cancelled
   */
  function userPicker(ctx, positionId, skip) {
    return pickFrom('הוספה לתפקיד: ' + label(ctx, positionId), holders(ctx, positionId).filter((u) => (skip || []).indexOf(u.id) === -1), 'אין משתמשים בתפקיד זה');
  }

  /**
   * Picker dialog for adding a version manager: any active user not already listed.
   * @param {Object} ctx @param {string[]} [skip] user ids to leave out @returns {Promise<string|null>} the chosen user id, or null when cancelled
   */
  function managerPicker(ctx, skip) {
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    const choices = Object.keys(users).filter((id) => !users[id].hidden && VT.users.statusOf(users[id]) === 'active' && (skip || []).indexOf(id) === -1).map((id) => ({ id, label: users[id].name, hint: VT.ui.versionOptions.positionNames(ctx, { roles: VT.users.positionsOf(users[id]) }) }));
    return pickFrom('הוספת מנהל', choices, 'אין משתמשים זמינים');
  }

  /** @param {Object} ctx @param {string[]} waiting positions a field waits for (TEAM.waitingFor; "*" = any member) @returns {string} "ממתין לשיבוץ: <תפקיד>", or '' when nothing is awaited */
  function performerLine(ctx, waiting) {
    if (!waiting || !waiting.length) return '';
    return 'ממתין לשיבוץ: ' + waiting.map((p) => (p === '*' ? 'חבר צוות' : label(ctx, p))).join(', ');
  }

  /** @param {Object} ctx @param {Object} item an approval field @returns {string} "נדרש אישור של אחד מ: …" or "נדרש אישור של כל התפקידים: …"; '' when it has no positions */
  function approvalHint(ctx, item) {
    const spec = TEAM.performersSpec(item);
    if (spec.mode !== 'positions') return '';
    const names = spec.positions.map((p) => label(ctx, p)).join(', ');
    return TEAM.approvalModeOf(item) === 'all' ? 'נדרש אישור של כל התפקידים: ' + names : 'נדרש אישור של אחד מ: ' + names;
  }

  VT.ui = VT.ui || {};
  VT.ui.teamChips = { label, userName, holds, holders, positionChecks, specChips, userPicker, managerPicker, performerLine, approvalHint };
})(window);
