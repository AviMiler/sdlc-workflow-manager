// The "צוות" tab of a version: the version team (a row per position the version's fields use, plus assigned positions no field uses any more, with the users on each and "+" / "הסרה" for a manager)
// and the version managers; warnings for a damaged team and for fields with no performers. Edits go through the version session (team:<position>:<user> and manager:<user> elements).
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
    const el = h('div', { class: 'team-tab' });
    const edit = o.canManage && !o.readOnly;
    const doc = () => session.working;
    const refresh = () => { o.onChange(); draw(); };
    const fail = (label) => (e) => VT.ui.toast.reportError(label, e);

    function assign(positionId, userId) {
      session.set('team:' + TEAM.teamKey(positionId, userId), { hidden: false });
      refresh();
    }
    function unassign(positionId, userId) {
      session.set('team:' + TEAM.teamKey(positionId, userId), { hidden: true });
      refresh();
    }

    function userChip(positionId, userId) {
      const stale = !TC.holds(ctx, userId, positionId);
      return h('span', { class: 'chip chip-primary team-user' + (stale ? ' is-lost' : '') },
        TC.userName(ctx, userId),
        stale ? h('span', { class: 'badge badge-warn team-lost' }, 'אינו מחזיק עוד בתפקיד') : null,
        edit ? h('button', { type: 'button', class: 'link-btn', 'aria-label': 'הסרה', onClick: () => unassign(positionId, userId) }, 'הסרה') : null);
    }

    function positionRow(positionId, used, idx) {
      const users = TEAM.usersAt(idx, positionId);
      const locked = used ? TEAM.lockedCount(doc(), positionId, idx) : 0;
      const add = edit && used ? h('button', { type: 'button', class: 'btn btn-small team-add', 'aria-label': 'הוספה לתפקיד ' + TC.label(ctx, positionId), onClick: () => {
        TC.userPicker(ctx, positionId, users).then((uid) => { if (uid) assign(positionId, uid); }).catch(fail('שיבוץ לצוות'));
      } }, '+') : null;
      return h('tr', { class: 'team-row' + (used && !users.length ? ' is-unstaffed' : ''), dataset: { position: positionId } },
        h('th', { scope: 'row' }, TC.label(ctx, positionId), used ? null : h('span', { class: 'badge team-unused' }, 'לא בשימוש')),
        h('td', null, h('span', { class: 'chip-group team-users', role: 'group' },
          users.map((u) => userChip(positionId, u)),
          used && !users.length ? h('span', { class: 'chip chip-warn team-empty' }, 'לא משובץ · ' + (locked === 1 ? 'שדה אחד נעול' : locked + ' שדות נעולים')) : null,
          add)));
    }

    function teamSection() {
      const idx = TEAM.teamIndex(doc());
      const used = TEAM.positionsOfDoc(doc());
      const extra = Object.keys(idx.byPosition).filter((p) => used.indexOf(p) === -1);
      const broken = TEAM.itemsWithoutPerformers(doc());
      return h('div', { class: 'card' }, h('h3', null, 'צוות הגירסה'),
        h('p', { class: 'muted' }, 'כל תפקיד שהשדות משתמשים בו. משתמש משובץ לתפקיד ממלא את שדות התפקיד. תפקיד בלי משובץ נועל את שדותיו לכולם.'),
        idx.damagedMap ? h('div', { class: 'banner banner-error team-damaged', role: 'alert' }, 'מפת הצוות בקובץ פגומה ולכן אין בגירסה משובצים. שיבוץ חדש יחליף אותה.') : null,
        idx.damagedKeys.length ? h('div', { class: 'banner banner-warn team-damaged', role: 'alert' }, 'רשומות צוות פגומות דולגו (' + idx.damagedKeys.length + '): ' + idx.damagedKeys.join(', ')) : null,
        broken.length ? h('div', { class: 'banner banner-error team-no-performers', role: 'alert' }, 'שדות ללא מבצעים תקינים (' + broken.length + '), סגורים לעריכה: ' + broken.map((m) => m.label || 'ללא שם').join(', ') + '. מתקנים בלשונית "מבנה".') : null,
        used.length || extra.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data team-table' },
          h('thead', null, h('tr', null, h('th', null, 'תפקיד'), h('th', null, 'משובצים'))),
          h('tbody', null, used.map((p) => positionRow(p, true, idx)), extra.map((p) => positionRow(p, false, idx)))))
          : h('p', { class: 'muted' }, 'אין בגירסה שדות עם תפקידים.'));
    }

    function managersSection() {
      const productId = doc().meta.productId.value;
      const owners = VA.ownersOf(ctx.settings, productId);
      const managers = VA.managersOf(doc());
      const nameOf = (id) => TC.userName(ctx, id);
      const row = (id, tag, onRemove) => h('div', { class: 'team-manager-row' }, h('strong', null, nameOf(id)), tag ? h('span', { class: 'badge' }, tag) : null,
        edit && onRemove ? h('button', { type: 'button', class: 'link-btn', onClick: onRemove }, 'הסרה') : null);
      const skipped = VA.malformedManagers(doc());
      return h('div', { class: 'card' }, h('h3', null, 'מנהלים'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי מנהל פגומים דולגו: ' + skipped.join(', ')) : null,
        owners.length || managers.length ? null : h('div', { class: 'banner banner-warn', role: 'alert' }, 'לגירסה זו אין מנהל. אחראי המערכת או בעל גישה לכל הגירסאות יכולים להוסיף מנהל.'),
        owners.map((id) => row(id, 'אחראי מערכת', null)),
        managers.filter((id) => owners.indexOf(id) === -1).map((id) => row(id, '', () => { session.set('manager:' + id, { hidden: true }); refresh(); })),
        edit ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => {
          TC.managerPicker(ctx, managers).then((uid) => { if (uid) { session.set('manager:' + uid, { hidden: false }); refresh(); } }).catch(fail('הוספת מנהל'));
        } }, 'הוספת מנהל') : null);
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
