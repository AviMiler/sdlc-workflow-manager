// The people cells of a system row in the settings "מערכות" card (VT.ui.systemPeople): owners and team leads, each a searchable multi-select; removing hides the element, which can then be deleted. Team leads are offered from versionAccess.leadCandidates, and one who no longer qualifies stays, with a warning.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  /**
   * @param {{ctx:Object, session:Object, readOnly:boolean, redraw:function():void, guard:function(string, function):function}} o the settings view's parts
   * @returns {{owners:function(Object):Array, leads:function(Object):Array}} the cell content of a system for each kind
   */
  function create(o) {
    const VA = root.VT.versionAccess;
    const SET = root.VT.settings;
    const users = (o.ctx.usersDoc && o.ctx.usersDoc.users) || {};
    const nameOf = (id) => (users[id] ? users[id].name : id);
    const active = Object.keys(users).filter((id) => !users[id].hidden && root.VT.users.statusOf(users[id]) === 'active');
    const candidates = VA.leadCandidates(o.ctx.perms, o.ctx.permsState, o.ctx.usersDoc);

    /**
     * @param {{id:string,name:string}} p the system
     * @param {{map:string, current:string[], offered:string[], path:function(string,string):string, label:string, role:string, deleteTitle:string, emptyText:string}} k
     */
    function cell(p, k) {
      const options = k.offered.concat(k.current.filter((id) => k.offered.indexOf(id) === -1 && users[id])).map((id) => ({ id, label: nameOf(id) }));
      const map = o.session.working[k.map] || {};
      const removed = Object.keys(map).filter((key) => key.indexOf(p.id + ':') === 0 && map[key].hidden).map((key) => key.slice(p.id.length + 1));
      const combo = root.VT.ui.multiCombo.create(options, k.current, (ids) => {
        k.current.filter((id) => ids.indexOf(id) === -1).forEach((id) => o.session.set(k.path(p.id, id), SET.ownerContent(true)));
        ids.filter((id) => k.current.indexOf(id) === -1).forEach((id) => o.session.set(k.path(p.id, id), SET.ownerContent(false)));
        o.redraw();
      }, { readOnly: o.readOnly, label: k.label + ' ' + p.name, placeholder: 'חיפוש משתמש…', emptyCatalogText: k.emptyText });
      const remove = async (id) => {
        if (await root.VT.ui.permanentDelete.confirm(k.deleteTitle, 'את הרשומה של ' + nameOf(id) + ' כ' + k.role + ' "' + p.name + '"', 'המחיקה תתבצע בשמירה.')) o.session.remove(k.path(p.id, id));
      };
      return [combo, o.readOnly ? null : root.VT.ui.permanentDelete.removed(removed.map((id) => ({ name: nameOf(id), onDelete: o.guard(k.deleteTitle, () => remove(id)) })))];
    }

    return {
      owners: (p) => cell(p, {
        map: 'owners', current: VA.ownersOf(o.session.working, p.id), offered: active, path: SET.ownerPath,
        label: 'אחראי מערכת', role: 'אחראי', deleteTitle: 'מחיקת אחראי מערכת', emptyText: 'אין משתמשים'
      }),
      leads: (p) => {
        const current = VA.leadsOf(o.session.working, p.id);
        const unfit = candidates ? current.filter((id) => candidates.indexOf(id) === -1) : [];
        return cell(p, {
          map: 'leads', current, offered: candidates || [], path: SET.leadPath,
          label: 'ראשי צוות', role: 'ראש צוות של', deleteTitle: 'מחיקת ראש צוות', emptyText: 'אין משתמשים עם ההרשאה "ניהול מערכות ותגיות"'
        }).concat(unfit.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'כבר לא עומדים בתנאי (משתמש פעיל עם "ניהול מערכות ותגיות"): ' + unfit.map(nameOf).join(', ')) : null);
      }
    };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.systemPeople = { create };
})(window);
