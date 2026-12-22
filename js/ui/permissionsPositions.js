// Permissions screen, "תפקידים לרולים" tab: a matrix with one row per position and one checkbox column per visible role (writes positionRole:<position>).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const ADM = VT.permissionsAdmin;
  const U = VT.users;
  const C = VT.ui.controls;
  const K = VT.ui.permissionsKit;

  /**
   * @param {Object} env permissions screen environment (ctx, permsSession, users(), perms(), nodes, draw)
   * @returns {HTMLElement} the positions card: sticky-header matrix, or an empty state when there are no roles or positions
   */
  function positionsCard(env) {
    const roles = env.perms().roles.list.filter((r) => !r.hidden);
    const positions = K.mappablePositions(env);
    const holders = Object.values(env.users().users || {}).filter((u) => !u.hidden).map(U.positionsOf);
    const mapped = (id) => {
      const el = env.perms().positionRoles && env.perms().positionRoles[id];
      return el && Array.isArray(el.roleIds) ? el.roleIds : [];
    };
    const row = (p) => {
      const current = mapped(p.id);
      const count = holders.filter((list) => list.indexOf(p.id) !== -1).length;
      return h('tr', { dataset: { position: p.id } },
        h('th', { scope: 'row', class: 'pm-rowhead' }, h('span', { class: 'pm-name' }, p.name), h('span', { class: 'pm-count' }, root.VT.format.countText(count, 'משתמש אחד', 'משתמשים'))),
        roles.map((r) => {
          const box = h('input', {
            type: 'checkbox', checked: current.indexOf(r.id) !== -1, onChange: (e) => {
              const now = mapped(p.id);
              env.permsSession.set('positionRole:' + p.id, ADM.positionRolesContent(e.target.checked ? now.concat([r.id]) : now.filter((x) => x !== r.id)));
              env.redraw();
            }
          });
          K.focusKey(env, 'pm:' + p.id + ':' + r.id, box);
          return h('td', { class: 'pm-td' }, h('label', { class: 'pm-cell' }, box, h('span', { class: 'visually-hidden' }, r.name || r.id)));
        }));
    };
    const body = !positions.length ? C.emptyState({ icon: 'permissions', title: 'אין תפקידים להצגה', text: 'תפקידים מוגדרים במסך "הגדרות".' })
      : !roles.length ? C.emptyState({ icon: 'permissions', title: 'אין רולים להצגה', text: 'הוסיפו רול בטאב "רולים" כדי למפות אליו תפקידים.' })
        : h('div', { class: 'pm-wrap' }, h('table', { class: 'data pm-table' },
          h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'pm-corner' }, 'תפקיד'), roles.map((r) => h('th', { scope: 'col', class: 'pm-colhead' }, r.name || r.id)))),
          h('tbody', null, positions.map(row))));
    return h('div', { class: 'card' }, h('h3', null, 'תפקידים לרולים'),
      h('p', { class: 'muted' }, 'כל מי שמחזיק בתפקיד מקבל את כל הרולים שסומנו לו. שינוי כאן משפיע על כל המחזיקים בתפקיד.'), body);
  }

  VT.ui.permissionsPositions = { positionsCard };
})(window);
