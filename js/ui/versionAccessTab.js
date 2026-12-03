// The "אחריות וחברים" tab of a version (Layer B): managers, members (with join requests) and the who-fills / who-approves table of every stage and field, editable in place by a manager through the version session.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const AL = VT.accessLists;
  const VA = VT.versionAccess;
  const CH = VT.ui.accessChips;
  const ST = VT.structure;
  const IDS = VT.ids;

  const VIA_TEXT = { creator: 'יוצר הגירסה', field: 'נבחר לשדה', manual: 'הוספה ידנית', approved: 'אושר בבקשה', releaseManager: 'מנהל שחרור (ישן)' };
  const DECISION = ['approval', 'gonogo'];
  const isDecision = (node) => !!node.def && DECISION.indexOf(node.def.type) !== -1;

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, canManage:boolean, onChange:()=>void}} o canManage: the signed-in user is a manager of this version (edit controls shown); readOnly: archived / newer file
   * @returns {{el:HTMLElement, update:()=>void}} update() redraws from session.working
   */
  function create(o) {
    const { session, ctx } = o;
    const el = h('div', { class: 'access-tab' });
    const edit = o.canManage && !o.readOnly;
    const doc = () => session.working;
    const nameOf = (id) => CH.label(ctx, { kind: 'user', id });
    const refresh = () => { o.onChange(); draw(); };

    /** @returns {Object} the content of a node's access element with `rows` in the given list; the edited list loses its suggested marks, restrict is kept untouched */
    function contentWith(node, list, rows) {
      const a = AL.accessOf(node);
      const out = { responsible: list === 'responsible' ? CH.plain(rows) : a.responsible };
      if (isDecision(node)) out.approvers = list === 'approvers' ? CH.plain(rows) : a.approvers;
      if (Object.keys(a.restrict).length) out.restrict = a.restrict;
      return out;
    }
    const pathOf = (node) => (Array.isArray(node.items) ? 'stage:' : 'item:') + node.id + '.access';

    /** A user named in a list becomes a member of the version (design 3.4), visibly. */
    function ensureMember(userId) {
      const m = doc().members && doc().members[userId];
      if (m && !m.hidden) return;
      session.set('member:' + userId, { via: 'field', hidden: false });
      VT.ui.toast.show('success', 'נוסף לגירסה כחבר: ' + nameOf(userId));
    }

    async function addRow(node, list) {
      const a = AL.accessOf(node);
      const entry = await CH.open(ctx, { restrict: a.restrict[list], existing: a[list], title: list === 'approvers' ? 'הוספת מאשר' : 'הוספת אחראי' });
      if (!entry) return;
      session.set(pathOf(node), contentWith(node, list, a[list].concat([entry])));
      if (entry.kind === 'user') ensureMember(entry.id);
      refresh();
    }
    const removeRow = (node, list, entry) => {
      session.set(pathOf(node), contentWith(node, list, AL.accessOf(node)[list].filter((e) => !(e.kind === entry.kind && e.id === entry.id))));
      refresh();
    };
    const confirmRows = (node, list) => { session.set(pathOf(node), contentWith(node, list, AL.accessOf(node)[list])); refresh(); };

    function applyStage(stage) {
      const results = AL.applyStageToItems(stage, { positionsOfUser: (id) => CH.positionsOf(ctx, id) });
      const skipped = [];
      results.forEach((r) => {
        session.set('item:' + r.itemId + '.access', r.content);
        r.content.responsible.filter((e) => e.kind === 'user').forEach((e) => ensureMember(e.id));
        r.skipped.forEach((e) => { const t = CH.label(ctx, e); if (skipped.indexOf(t) === -1) skipped.push(t); });
      });
      if (skipped.length) VT.ui.toast.show('warn', 'חלק מהאחראים לא הועתקו לשדות המוגבלים לתפקיד: ' + skipped.join(', '));
      refresh();
    }

    function listCell(node, list, emptyText) {
      const a = AL.accessOf(node);
      if (a.damaged) {
        const reset = () => { // empty valid lists; the stored restriction is kept when it is readable
          const stored = node.access && node.access.restrict;
          const content = { responsible: [] };
          if (isDecision(node)) content.approvers = [];
          if (stored && typeof stored === 'object' && !Array.isArray(stored) && !AL.validateLists({ responsible: [], restrict: stored }, {}).length) content.restrict = stored;
          session.set(pathOf(node), content);
          refresh();
        };
        return h('span', { class: 'access-chips' }, h('span', { class: 'badge badge-blocked' }, 'רשימה פגומה: השדה סגור עד לתיקון'),
          edit ? h('button', { type: 'button', class: 'btn btn-small', onClick: reset }, 'איפוס הרשימה') : null);
      }
      return CH.chips(ctx, a[list], {
        restrict: a.restrict[list], readOnly: !edit, emptyText,
        onAdd: () => { addRow(node, list).catch((e) => VT.ui.toast.reportError('הוספה לרשימה', e)); },
        onRemove: (e) => removeRow(node, list, e), onConfirm: () => confirmRows(node, list)
      });
    }

    function managersSection() {
      const productId = doc().meta.productId.value;
      const owners = VA.ownersOf(ctx.settings, productId);
      const managers = VA.managersOf(doc());
      const row = (id, tag, onRemove) => h('div', { class: 'access-row' }, h('strong', null, nameOf(id)), tag ? h('span', { class: 'badge' }, tag) : null,
        edit && onRemove ? h('button', { type: 'button', class: 'link-btn', onClick: onRemove }, 'הסרה') : null);
      const skipped = VA.malformedManagers(doc());
      return h('div', { class: 'card' }, h('h3', null, 'מנהלים'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי מנהל פגומים דולגו: ' + skipped.join(', ')) : null,
        owners.length || managers.length ? null : h('div', { class: 'banner banner-warn', role: 'alert' }, 'לגירסה זו אין מנהל. אחראי המערכת או בעל גישה לכל הגירסאות יכולים להוסיף מנהל.'),
        owners.map((id) => row(id, 'אחראי מערכת', null)),
        managers.filter((id) => owners.indexOf(id) === -1).map((id) => row(id, '', () => { session.set('manager:' + id, { hidden: true }); refresh(); })),
        edit ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => {
          CH.open(ctx, { onlyUsers: true, existing: managers.map((id) => ({ kind: 'user', id })), title: 'הוספת מנהל' }).then((entry) => {
            if (entry) { session.set('manager:' + entry.id, { hidden: false }); refresh(); }
          }).catch((e) => VT.ui.toast.reportError('הוספת מנהל', e));
        } }, 'הוספת מנהל') : null);
    }

    function requestsList() {
      const all = (ctx.perms && ctx.perms.requests) || {};
      return Object.keys(all).filter((id) => all[id].status === 'pending' && all[id].scopeType === 'version' && all[id].scopeId === doc().id).map((id) => Object.assign({ id }, all[id]));
    }

    function membersSection() {
      const members = doc().members || {};
      const ids = Object.keys(members).filter((id) => !members[id].hidden);
      const requests = edit ? requestsList() : [];
      return h('div', { class: 'card' }, h('h3', null, 'חברים'),
        ids.length ? null : h('p', { class: 'muted' }, 'אין חברים בגירסה.'),
        ids.map((id) => h('div', { class: 'access-row' }, h('strong', null, nameOf(id)), h('span', { class: 'badge' }, VIA_TEXT[members[id].via] || members[id].via),
          edit ? h('button', { type: 'button', class: 'link-btn', onClick: () => { session.set('member:' + id, { via: members[id].via, hidden: true }); refresh(); } }, 'הסרה') : null)),
        edit ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => {
          CH.open(ctx, { onlyUsers: true, existing: ids.map((id) => ({ kind: 'user', id })), title: 'הוספת חבר' }).then((entry) => {
            if (entry) { session.set('member:' + entry.id, { via: 'manual', hidden: false }); refresh(); }
          }).catch((e) => VT.ui.toast.reportError('הוספת חבר', e));
        } }, 'הוספת חבר') : null,
        requests.length ? h('h4', null, 'בקשות הצטרפות') : null,
        requests.map((r) => h('div', { class: 'access-row' }, h('strong', null, nameOf(r.userId)), r.message ? h('span', { class: 'muted' }, r.message) : null,
          h('button', { type: 'button', class: 'btn btn-small btn-primary', onClick: () => decide(r.id, 'approved') }, 'אישור'),
          h('button', { type: 'button', class: 'btn btn-small', onClick: () => decide(r.id, 'rejected') }, 'דחייה'))));
    }

    function decide(id, decision) {
      VT.ui.accessRequest.decide(ctx, id, decision, '').then(() => draw()).catch((e) => VT.ui.toast.reportError('החלטה בבקשה', e));
    }

    function responsibilitySection() {
      const rows = [];
      const damagedLabels = [];
      ST.stagesOf(doc()).forEach((s) => { if (!IDS.isDetailsStage(s) && AL.accessOf(s).damaged) damagedLabels.push(s.def.title); ST.itemsOf(s).forEach((i) => { if (AL.carriesAccess(i) && AL.accessOf(i).damaged) damagedLabels.push(i.def.label); }); });
      ST.stagesOf(doc()).filter((s) => !s.def.hidden).forEach((stage) => {
        // the details group has no stage-level list: its row is a heading, who fills what is per field
        const details = IDS.isDetailsStage(stage);
        rows.push(h('tr', { class: 'access-stage-row' },
          h('th', { scope: 'row' }, stage.def.title),
          h('td', null, details ? h('span', { class: 'muted' }, 'קבוצה קבועה בראש הטופס: אחראים לפי שדה') : listCell(stage, 'responsible', 'לא הוגדרו אחראים'),
            edit && !details ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => applyStage(stage) }, 'החל על כל שדות השלב') : null),
          h('td', null)));
        ST.itemsOf(stage).filter((i) => !i.def.hidden && AL.carriesAccess(i)).forEach((item) => {
          rows.push(h('tr', { class: 'access-item-row' },
            h('th', { scope: 'row', class: 'access-item-label' }, item.def.label),
            h('td', null, listCell(item, 'responsible', 'כל חברי הגירסה')),
            h('td', null, isDecision(item) ? listCell(item, 'approvers', 'לא הוגדרו מאשרים') : null)));
        });
      });
      return h('div', { class: 'card' }, h('h3', null, 'מי אחראי על מה'),
        damagedLabels.length ? h('div', { class: 'banner banner-error access-damaged', role: 'alert' }, 'רשימות פגומות (' + damagedLabels.length + '), השדות סגורים עד לתיקון: ' + damagedLabels.join(', ')) : null,
        h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
          h('thead', null, h('tr', null, h('th', null, 'שלב / שדה'), h('th', null, 'ממלאים'), h('th', null, 'מאשרים'))), h('tbody', null, rows))));
    }

    function draw() {
      VT.dom.mount(el, managersSection(), membersSection(), responsibilitySection());
    }
    draw();
    return { el, update: draw };
  }

  VT.ui = VT.ui || {};
  VT.ui.versionAccessTab = { create };
})(window);
