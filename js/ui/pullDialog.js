// "Pull new fields from the template" dialog (SPEC 5.4): shows stages/fields the template gained since the version was created and adds the chosen ones.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const V = root.VT.versions;
  const C = root.VT.ui.controls;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const itemLabel = (i) => i.def.label || '(ללא שם)';

  /** Builds the checkbox list; returns the body node and a function reading the selection (template stage / field ids). */
  function buildBody(diff) {
    const stageOn = {};
    const itemOn = {};
    const groups = [];
    diff.stages.forEach(({ stage, items }) => {
      stageOn[stage.id] = true;
      items.forEach((i) => { itemOn[i.id] = true; });
      groups.push(h('div', { class: 'card' },
        C.checkbox('שלב חדש: ' + stage.def.title, true, (on) => { stageOn[stage.id] = on; }),
        h('div', { class: 'check-group' }, items.map((i) => C.checkbox(itemLabel(i), true, (on) => { itemOn[i.id] = on; })))));
    });
    const byStage = {};
    diff.items.forEach((x) => {
      itemOn[x.item.id] = true;
      (byStage[x.versionStageId] = byStage[x.versionStageId] || { title: x.stage.def.title, items: [] }).items.push(x.item);
    });
    Object.keys(byStage).forEach((id) => groups.push(h('div', { class: 'card' }, h('strong', null, 'שדות חדשים בשלב "' + byStage[id].title + '"'),
      h('div', { class: 'check-group' }, byStage[id].items.map((i) => C.checkbox(itemLabel(i), true, (on) => { itemOn[i.id] = on; }))))));
    const selection = () => ({
      stageIds: Object.keys(stageOn).filter((k) => stageOn[k]),
      itemIds: Object.keys(itemOn).filter((k) => itemOn[k])
    });
    return { body: groups, selection };
  }

  /**
   * Reads the version's template, lets the user choose what to add, and adds it to the session (not saved yet).
   * @param {Object} session version session @param {{store:Object, user:Object, now:()=>string}} ctx
   * @returns {Promise<boolean>} true if something was added to the session
   */
  async function open(session, ctx) {
    const tplId = session.working.origin && session.working.origin.templateId;
    const r = await ctx.store.readJson('templates/' + tplId + '.json');
    if (r.state !== 'ok') { toast.show('error', 'לא ניתן לקרוא את התבנית של הגירסה (' + r.state + '): ' + tplId); return false; }
    const diff = V.pullDiff(session.working, r.doc);
    if (diff.isEmpty) { toast.show('info', 'אין שלבים או שדות חדשים בתבנית'); return false; }
    const { body, selection } = buildBody(diff);
    const choice = await modal.open({
      title: 'משיכת שדות חדשים מהתבנית', body, width: '640px',
      buttons: [{ label: 'הוסף את הנבחרים', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      result: (v) => (v === 'ok' ? selection() : null)
    });
    if (!choice) return false;
    const res = V.applyPull(session, r.doc, choice, ctx.user, ctx.now());
    if (!res.addedStages.length && !res.addedItems.length) { toast.show('info', 'לא נבחר דבר להוספה'); return false; }
    toast.show('success', 'נוספו ' + res.addedStages.length + ' שלבים ו-' + res.addedItems.length + ' שדות. יש לשמור כדי לשמור אותם בקובץ.');
    return true;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.pullDialog = { open };
})(window);
