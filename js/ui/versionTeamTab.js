// The "צוות" tab of a version: the version team (a summary line, a card row per position the version's fields use - unstaffed first - and a muted group of assigned positions no field uses any more, with the users on each and "+ הוספה" / "×" for a manager)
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

    /** @param {string} name @returns {string} up to two initials of the name */
    const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join('') || '?';
    const avatar = (name) => h('span', { class: 'team-avatar', 'aria-hidden': 'true' }, initials(name));

    function userChip(positionId, userId) {
      const stale = !TC.holds(ctx, userId, positionId);
      const name = TC.userName(ctx, userId);
      return h('span', { class: 'chip chip-primary team-user' + (stale ? ' is-lost' : '') },
        avatar(name), name,
        stale ? h('span', { class: 'badge badge-warn team-lost' }, 'אינו מחזיק עוד בתפקיד') : null,
        edit ? h('button', { type: 'button', class: 'link-btn team-remove', 'aria-label': 'הסרת ' + name + ' מ' + TC.label(ctx, positionId), onClick: () => unassign(positionId, userId) }, '\u00d7') : null);
    }

    function positionRow(positionId, used, idx) {
      const users = TEAM.usersAt(idx, positionId);
      const locked = used ? TEAM.lockedCount(doc(), positionId, idx) : 0;
      const unstaffed = used && !users.length;
      const add = edit && used ? h('button', { type: 'button', class: 'btn btn-small team-add', 'aria-label': 'הוספה לתפקיד ' + TC.label(ctx, positionId), onClick: () => {
        TC.userPicker(ctx, positionId, users).then((uid) => { if (uid) assign(positionId, uid); }).catch(fail('שיבוץ לצוות'));
      } }, '+ הוספה') : null;
      return h('div', { class: 'team-row' + (unstaffed ? ' is-unstaffed' : '') + (used ? '' : ' is-unused'), dataset: { position: positionId } },
        h('div', { class: 'team-pos' }, h('strong', { class: 'team-pos-name' }, TC.label(ctx, positionId)),
          used ? null : h('span', { class: 'badge team-unused' }, 'לא בשימוש')),
        h('div', { class: 'chip-group team-users', role: 'group' },
          users.map((u) => userChip(positionId, u)),
          unstaffed ? h('span', { class: 'chip chip-warn team-empty' }, 'לא משובץ · ' + (locked === 1 ? 'שדה אחד נעול' : locked + ' שדות נעולים')) : null,
          add));
    }

    function teamSection() {
      const idx = TEAM.teamIndex(doc());
      const used = TEAM.positionsOfDoc(doc());
      const extra = Object.keys(idx.byPosition).filter((p) => used.indexOf(p) === -1);
      const broken = TEAM.itemsWithoutPerformers(doc());
      const isEmpty = (p) => !TEAM.usersAt(idx, p).length;
      const ordered = used.filter(isEmpty).concat(used.filter((p) => !isEmpty(p)));
      const unstaffedCount = used.filter(isEmpty).length;
      const summary = used.length ? h('div', { class: 'team-summary' },
        h('span', { class: 'team-summary-text' }, used.length + ' תפקידים · ' + (used.length - unstaffedCount) + ' משובצים'),
        unstaffedCount ? h('span', { class: 'chip chip-warn team-summary-warn' }, unstaffedCount + ' תפקידים לא משובצים') : null) : null;
      return h('div', { class: 'card' }, h('h3', null, 'צוות הגירסה'),
        h('p', { class: 'muted' }, 'כל תפקיד שהשדות משתמשים בו. משתמש משובץ לתפקיד ממלא את שדות התפקיד. תפקיד בלי משובץ נועל את שדותיו לכולם.'),
        edit ? null : h('p', { class: 'muted team-readonly-hint' }, o.readOnly ? 'הגירסה לקריאה בלבד, לכן אי אפשר לערוך את הצוות.' : 'רק מנהלי הגירסה יכולים לערוך את הצוות.'),
        idx.damagedMap ? h('div', { class: 'banner banner-error team-damaged', role: 'alert' }, 'מפת הצוות בקובץ פגומה ולכן אין בגירסה משובצים. שיבוץ חדש יחליף אותה.') : null,
        idx.damagedKeys.length ? h('div', { class: 'banner banner-warn team-damaged', role: 'alert' }, 'רשומות צוות פגומות דולגו (' + idx.damagedKeys.length + '): ' + idx.damagedKeys.join(', ')) : null,
        broken.length ? h('div', { class: 'banner banner-error team-no-performers', role: 'alert' }, 'שדות ללא מבצעים תקינים (' + broken.length + '), סגורים לעריכה: ' + broken.map((m) => m.label || 'ללא שם').join(', ') + '. מתקנים בלשונית "מבנה".') : null,
        summary,
        used.length ? h('div', { class: 'team-list' }, ordered.map((p) => positionRow(p, true, idx))) : null,
        extra.length ? h('div', { class: 'team-unused-group' }, h('h4', null, 'תפקידים שאינם בשימוש'),
          h('div', { class: 'team-list' }, extra.map((p) => positionRow(p, false, idx)))) : null,
        used.length || extra.length ? null : h('p', { class: 'muted' }, 'אין בגירסה שדות עם תפקידים.'));
    }

    function managersSection() {
      const productId = doc().meta.productId.value;
      const owners = VA.ownersOf(ctx.settings, productId);
      const managers = VA.managersOf(doc());
      const nameOf = (id) => TC.userName(ctx, id);
      const row = (id, tag, onRemove) => h('div', { class: 'team-manager-row' }, avatar(nameOf(id)), h('strong', null, nameOf(id)), tag ? h('span', { class: 'badge' }, tag) : null,
        edit && onRemove ? h('button', { type: 'button', class: 'link-btn', 'aria-label': 'הסרת ' + nameOf(id) + ' מהמנהלים', onClick: onRemove }, 'הסרה') : null);
      const skipped = VA.malformedManagers(doc());
      const extraManagers = managers.filter((id) => owners.indexOf(id) === -1);
      return h('div', { class: 'card' }, h('h3', null, 'מנהלים'),
        h('p', { class: 'muted' }, 'מנהלי הגירסה עורכים את הצוות והמנהלים. אחראי המערכת הוא מנהל תמיד.'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי מנהל פגומים דולגו: ' + skipped.join(', ')) : null,
        owners.length || managers.length ? null : h('div', { class: 'banner banner-warn', role: 'alert' }, 'לגירסה זו אין מנהל. אחראי המערכת או בעל גישה לכל הגירסאות יכולים להוסיף מנהל.'),
        owners.length || extraManagers.length ? null : h('p', { class: 'muted team-managers-empty' }, 'אין מנהלים בגירסה זו.'),
        owners.map((id) => row(id, 'אחראי מערכת', null)),
        extraManagers.map((id) => row(id, '', () => { session.set('manager:' + id, { hidden: true }); refresh(); })),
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
