// The "צוות" tab of a version: the roles table (a row per position the version's fields use - unstaffed first - with its people chips and "×" / "+" / "+ שיבוץ (חובה)" for a manager and the number of its fields, and a muted group of assigned positions no field uses any more)
// beside the managers card; removed team and manager entries are listed for restore or permanent delete; warnings for a damaged team and for fields with no performers. Edits go through the version session (team:<position>:<user> and manager:<user> elements).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const TC = VT.ui.teamChips;
  const TEAM = VT.team;
  const VA = VT.versionAccess;

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, canManage:boolean, onChange:()=>void}} o canManage: the signed-in user may change the team and the managers of this version; readOnly: archived / newer file
   * @returns {{el:HTMLElement, update:()=>void}} update() redraws from session.working
   */
  function create(o) {
    const { session, ctx } = o;
    const el = h('div', { class: 'team-tab team-layout' });
    const edit = o.canManage && !o.readOnly;
    const doc = () => session.working;
    /** The team as staffing counts it: a position held only by hidden or inactive users is unstaffed (they stay listed). */
    const staffingOf = (idx) => TEAM.activeIndex(idx, VT.users.activeCheck(ctx.usersDoc));
    const refresh = () => { o.onChange(); draw(); };
    const combos = {}; // position id -> its add-combo in the current draw (refocused after an add so several can be added in a row)
    const fail = (label) => (e) => VT.ui.toast.reportError(label, e);

    function assign(positionId, userId) {
      session.set('team:' + TEAM.teamKey(positionId, userId), { hidden: false });
      refresh();
    }
    function unassign(positionId, userId) {
      session.set('team:' + TEAM.teamKey(positionId, userId), { hidden: true });
      refresh();
    }

    /** Deletes a team or manager record for good (× only removes it). @param {string} path @param {string} what Hebrew phrase for the dialog */
    function erase(path, what) {
      VT.ui.permanentDelete.confirm('מחיקת שיבוץ', what, 'המחיקה תתבצע בשמירה.').then((ok) => { if (ok) { session.remove(path); refresh(); } }).catch(fail('מחיקת שיבוץ'));
    }
    const eraseButton = (label, onClick) => h('button', { type: 'button', class: 'link-btn team-delete', 'aria-label': 'מחיקה לצמיתות: ' + label, onClick }, 'מחיקה');

    /** @param {string} name @returns {string} up to two initials of the name */
    const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join('') || '?';
    const avatar = (name, id) => h('span', { class: 'avatar avatar-sm tone-' + (VT.format.toneIndex(id, 6) + 1), 'aria-hidden': 'true' }, initials(name));

    function userChip(positionId, userId) {
      const stale = !TC.holds(ctx, userId, positionId);
      const name = TC.userName(ctx, userId);
      const isActive = VT.users.activeCheck(ctx.usersDoc);
      const inactive = !stale && !!isActive && !isActive(userId);
      return h('span', { class: 'team-user' + (stale || inactive ? ' is-lost' : '') },
        avatar(name, userId), h('span', { class: 'team-user-name', title: name }, name),
        stale ? h('span', { class: 'badge badge-warn team-lost' }, 'אינו מחזיק עוד בתפקיד') : null,
        inactive ? h('span', { class: 'badge badge-warn team-inactive' }, 'לא פעיל') : null,
        edit ? h('button', { type: 'button', class: 'link-btn team-remove', 'aria-label': 'הסרת ' + name + ' מ' + TC.label(ctx, positionId), onClick: () => unassign(positionId, userId) }, '\u00d7') : null,
        edit ? eraseButton(name, () => erase('team:' + TEAM.teamKey(positionId, userId), 'את השיבוץ של ' + name + ' ל' + TC.label(ctx, positionId))) : null);
    }

    function positionRow(positionId, used, idx) {
      const users = TEAM.usersAt(idx, positionId);
      const staffing = staffingOf(idx);
      const locked = used ? TEAM.lockedCount(doc(), positionId, staffing) : 0;
      const unstaffed = used && !TEAM.usersAt(staffing, positionId).length;
      const fields = TEAM.fieldCount(doc(), positionId);
      const label = 'הוספה לתפקיד ' + TC.label(ctx, positionId);
      // QA 36: a searchable multi-select in the row (several holders in a row; the list stays open), plus "שבצו אותי" for a holder who is not on the position yet.
      const free = TC.holders(ctx, positionId).filter((u) => users.indexOf(u.id) === -1);
      const me = ctx.user && free.some((u) => u.id === ctx.user.id) ? ctx.user.id : null;
      const addMany = (ids) => {
        ids.forEach((uid) => session.set('team:' + TEAM.teamKey(positionId, uid), { hidden: false }));
        o.onChange();
        draw();
        const input = combos[positionId] && combos[positionId].querySelector('input');
        if (input) input.focus(); // keep adding: the redrawn combo is focused (and so opens) again
      };
      const combo = edit && used && free.length ? VT.ui.multiCombo.create(free, [], addMany, { label, placeholder: unstaffed ? '+ שיבוץ (חובה)' : '+ הוספה', emptyCatalogText: '' }) : null;
      if (combo) combos[positionId] = combo; else delete combos[positionId];
      // nobody left to add: a staffed position shows nothing, an empty one says why it cannot be staffed
      const add = edit && used && (combo || !users.length) ? h('span', { class: 'team-add-wrap' + (unstaffed ? ' is-need' : '') }, combo,
        me ? h('button', { type: 'button', class: 'btn btn-small team-me', onClick: () => assign(positionId, me) }, 'שבצו אותי') : null,
        combo ? null : h('span', { class: 'muted' }, 'אין משתמשים בתפקיד זה')) : null;
      const count = used ? (unstaffed ? 'לא משובץ · ' + (locked === 1 ? 'שדה אחד נעול' : locked + ' שדות נעולים') : fields === 1 ? 'שדה אחד' : fields + ' שדות') : '';
      return h('div', { class: 'team-row' + (unstaffed ? ' is-unstaffed' : '') + (used ? '' : ' is-unused'), dataset: { position: positionId } },
        h('div', { class: 'team-pos' }, h('strong', { class: 'team-pos-name' }, TC.label(ctx, positionId)),
          used ? null : h('span', { class: 'badge team-unused' }, 'לא בשימוש')),
        h('div', { class: 'team-users', role: 'group' },
          users.map((u) => userChip(positionId, u)),
          !users.length && !add ? h('span', { class: 'team-none muted' }, '—') : null),
        h('div', { class: 'team-add-slot' }, add), // own grid column: the add control keeps one edge in every row
        h('span', { class: 'team-fields' + (unstaffed ? ' is-locked' : '') }, count));
    }

    /** Team entries removed earlier: each can come back (while the person can still be assigned) or be deleted. */
    function removedAssignments() {
      const map = doc().team && typeof doc().team === 'object' ? doc().team : {};
      return VT.ui.permanentDelete.removed(Object.keys(map).filter((k) => map[k] && map[k].hidden === true && TEAM.parseTeamKey(k)).map((k) => {
        const { positionId, userId } = TEAM.parseTeamKey(k);
        const name = TC.userName(ctx, userId);
        const where = TC.label(ctx, positionId);
        return {
          name: name + ' (' + where + ')',
          onRestore: TC.holders(ctx, positionId).some((u) => u.id === userId) ? () => assign(positionId, userId) : null,
          onDelete: () => erase('team:' + k, 'את השיבוץ של ' + name + ' ל' + where)
        };
      }));
    }

    /** Manager entries removed earlier, the same way. */
    function removedManagers() {
      const map = doc().managers && typeof doc().managers === 'object' ? doc().managers : {};
      const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
      return VT.ui.permanentDelete.removed(Object.keys(map).filter((id) => map[id] && map[id].hidden === true).map((id) => {
        const u = users[id];
        const name = TC.userName(ctx, id);
        return {
          name,
          onRestore: u && !u.hidden && VT.users.statusOf(u) === 'active' ? () => { session.set('manager:' + id, { hidden: false }); refresh(); } : null,
          onDelete: () => erase('manager:' + id, 'את ' + name + ' ממנהלי הגירסה')
        };
      }));
    }

    function teamSection() {
      const idx = TEAM.teamIndex(doc());
      const used = TEAM.positionsOfDoc(doc());
      const extra = Object.keys(idx.byPosition).filter((p) => used.indexOf(p) === -1);
      const broken = TEAM.itemsWithoutPerformers(doc());
      const staffing = staffingOf(idx);
      const isEmpty = (p) => !TEAM.usersAt(staffing, p).length;
      const ordered = used.filter(isEmpty).concat(used.filter((p) => !isEmpty(p)));
      const unstaffedCount = used.filter(isEmpty).length;
      const head = h('div', { class: 'team-head', 'aria-hidden': 'true' }, h('span', null, 'תפקיד'), h('span', null, 'משובצים'), h('span', null, ''), h('span', null, 'שדות'));
      return h('section', { class: 'team-roles' },
        h('div', { class: 'team-title-row' }, h('h2', null, 'תפקידים בגירסה'),
          unstaffedCount ? h('span', { class: 'team-summary' }, h('span', { class: 'chip chip-warn team-summary-warn' }, unstaffedCount === 1 ? 'תפקיד אחד לא משובץ' : unstaffedCount + ' תפקידים לא משובצים')) : null),
        h('p', { class: 'muted' }, 'כל תפקיד שהשדות משתמשים בו. משתמש משובץ לתפקיד ממלא את שדות התפקיד. תפקיד בלי משובץ נועל את שדותיו לכולם.'),
        edit ? null : h('p', { class: 'muted team-readonly-hint' }, o.readOnly ? 'הגירסה לקריאה בלבד, לכן אי אפשר לערוך את הצוות.' : 'רק מנהלי הגירסה יכולים לערוך את הצוות.'),
        idx.damagedMap ? h('div', { class: 'banner banner-error team-damaged', role: 'alert' }, 'מפת הצוות בקובץ פגומה ולכן אין בגירסה משובצים. שיבוץ חדש יחליף אותה.') : null,
        idx.damagedKeys.length ? h('div', { class: 'banner banner-warn team-damaged', role: 'alert' }, 'רשומות צוות פגומות דולגו (' + idx.damagedKeys.length + '): ' + idx.damagedKeys.join(', ')) : null,
        broken.length ? h('div', { class: 'banner banner-error team-no-performers', role: 'alert' }, 'שדות ללא מבצעים תקינים (' + broken.length + '), סגורים לעריכה: ' + broken.map((m) => m.label || 'ללא שם').join(', ') + '. מתקנים בלשונית "מבנה".') : null,
        used.length ? h('div', { class: 'team-table team-list' }, head, ordered.map((p) => positionRow(p, true, idx))) : null,
        extra.length ? h('div', { class: 'team-unused-group' }, h('h3', null, 'תפקידים שאינם בשימוש'),
          h('div', { class: 'team-table team-list' }, extra.map((p) => positionRow(p, false, idx)))) : null,
        used.length || extra.length ? null : h('p', { class: 'muted' }, 'אין בגירסה שדות עם תפקידים.'),
        edit ? removedAssignments() : null);
    }

    function managersSection() {
      const productId = doc().meta.productId.value;
      const owners = VA.ownersOf(ctx.settings, productId);
      const managers = VA.managersOf(doc());
      const nameOf = (id) => TC.userName(ctx, id);
      const row = (id, tag, onRemove, onDelete) => h('div', { class: 'team-manager-row' }, avatar(nameOf(id), id), h('strong', null, nameOf(id)), tag ? h('span', { class: 'badge' }, tag) : null,
        edit && onRemove ? root.VT.ui.controls.removeButton({ ariaLabel: 'הסרת ' + nameOf(id) + ' מהמנהלים', onClick: onRemove }) : null, edit && onDelete ? eraseButton(nameOf(id), onDelete) : null);
      const skipped = VA.malformedManagers(doc());
      const extraManagers = managers.filter((id) => owners.indexOf(id) === -1);
      return h('aside', { class: 'panel team-managers' }, h('h3', null, 'מנהלי הגירסה'),
        h('p', { class: 'muted' }, 'מנהלי הגירסה עורכים את הצוות והמנהלים. אחראי המערכת הוא מנהל תמיד.'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי מנהל פגומים דולגו: ' + skipped.join(', ')) : null,
        owners.length || managers.length ? null : h('div', { class: 'banner banner-warn', role: 'alert' }, 'לגירסה זו אין מנהל. אחראי המערכת או בעל גישה לכל הגירסאות יכולים להוסיף מנהל.'),
        owners.length || extraManagers.length ? null : h('p', { class: 'muted team-managers-empty' }, 'אין מנהלים בגירסה זו.'),
        owners.map((id) => row(id, 'אחראי מערכת', null)),
        extraManagers.map((id) => row(id, '', () => { session.set('manager:' + id, { hidden: true }); refresh(); }, () => erase('manager:' + id, 'את ' + nameOf(id) + ' ממנהלי הגירסה'))),
        edit ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => {
          TC.managerPicker(ctx, managers).then((uid) => { if (uid) { session.set('manager:' + uid, { hidden: false }); refresh(); } }).catch(fail('הוספת מנהל'));
        } }, 'הוספת מנהל') : null,
        edit ? removedManagers() : null);
    }

    function draw() {
      VT.dom.mount(el, teamSection(), managersSection());
    }
    draw();
    return { el, update: draw };
  }

  VT.ui = VT.ui || {};
  VT.ui.versionTeamTab = { create };
})(window);
