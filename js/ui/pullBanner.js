// The version page's "the template changed" banner (SPEC 5.4): says how many template stages and fields the saved version still lacks, with the pull button. It cannot be dismissed.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const V = root.VT.versions;

  /** @param {number} stages @param {number} fields @returns {string} the banner sentence (at least one of the two is above zero) */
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
   * @returns {{el:Object, load:()=>Promise<void>, update:()=>void}} load reads the version's template again (an unreadable template shows nothing)
   */
  function create(o) {
    let template = null;
    const text = h('span', { class: 'pull-banner-text' });
    const button = h('button', { type: 'button', class: 'btn btn-primary', onClick: () => o.onPull() }, 'משוך שדות חדשים');
    const el = h('div', { class: 'banner banner-warn pull-banner no-print', role: 'status', hidden: true }, text, button);

    function update() {
      const diff = template && o.canPull() && V.isActive(o.session.base) ? V.pullDiff(o.session.base, template) : null;
      el.hidden = !diff || diff.isEmpty;
      if (el.hidden) return;
      const line = message(diff.stages.length, diff.stages.reduce((n, s) => n + s.items.length, diff.items.length));
      if (text.textContent !== line) text.textContent = line; // unchanged text is not rewritten, so a screen reader is not told again
      button.disabled = V.pullDiff(o.session.working, template).isEmpty; // already pulled, waiting for "שמירה"
    }

    async function load() {
      const origin = o.session.base.origin;
      const r = origin && origin.templateId ? await o.ctx.store.readJson('templates/' + origin.templateId + '.json') : null;
      template = r && r.state === 'ok' ? r.doc : null;
      update();
    }

    return { el, load, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.pullBanner = { create };
})(window);
