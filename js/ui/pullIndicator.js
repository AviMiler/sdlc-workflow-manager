// The version page's "the template changed" chip (SPEC 5.4): a small button next to the health chip (and in the collapsed header bar) saying how many template stages and fields the saved version still lacks; it opens the pull dialog. It cannot be dismissed.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const V = root.VT.versions;
  const C = root.VT.ui.controls;

  /** @param {number} stages @param {number} fields @returns {string} the full sentence (at least one of the two is above zero) */
  function message(stages, fields) {
    const F = root.VT.format;
    const parts = [];
    if (stages) parts.push(F.countText(stages, 'שלב אחד', 'שלבים'));
    if (fields) parts.push(F.countText(fields, 'שדה אחד', 'שדות'));
    const one = stages + fields === 1;
    return 'התבנית השתנתה: ' + (one ? 'נוסף ' : 'נוספו ') + parts.join(fields === 1 ? ' ו' : ' ו־') + (one ? ' שאינו בגירסה.' : ' שאינם בגירסה.');
  }

  /**
   * Shown only to whoever may pull, only on a version that is not released or cancelled, while the SAVED version lacks something the template has; a pull disappears from it once saved.
   * @param {{session:Object, ctx:Object, canPull:()=>boolean, onPull:()=>void}} o
   * @returns {{header:Object, bar:Object, load:()=>Promise<void>, update:()=>void}} header and bar are the same chip for the two layouts of the version header; load reads the version's template again (an unreadable template shows nothing)
   */
  function create(o) {
    let template = null;
    const chip = () => {
      const text = h('span', { class: 'pull-chip-text' });
      const el = h('button', { type: 'button', class: 'pull-chip no-print', hidden: true, onClick: () => o.onPull() }, C.icon('pull'), text);
      return { el, text };
    };
    const header = chip();
    const bar = chip();

    function update() {
      const diff = template && o.canPull() && V.isActive(o.session.base) ? V.pullDiff(o.session.base, template) : null;
      const shown = !!diff && !diff.isEmpty;
      const stages = shown ? diff.stages.length : 0;
      const fields = shown ? diff.stages.reduce((n, s) => n + s.items.length, diff.items.length) : 0;
      const pending = shown && V.pullDiff(o.session.working, template).isEmpty; // already pulled, waiting for "שמירה"
      [header, bar].forEach((c) => {
        c.el.hidden = !shown;
        if (!shown) return;
        const line = message(stages, fields);
        c.text.textContent = 'עדכון בתבנית · ' + (stages + fields);
        c.el.title = line;
        c.el.setAttribute('aria-label', line);
        c.el.disabled = pending;
      });
    }

    async function load() {
      const origin = o.session.base.origin;
      const r = origin && origin.templateId ? await o.ctx.store.readJson('templates/' + origin.templateId + '.json') : null;
      template = r && r.state === 'ok' ? r.doc : null;
      update();
    }

    return { header: header.el, bar: bar.el, load, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.pullIndicator = { create };
})(window);
