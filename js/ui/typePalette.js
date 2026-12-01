// Field type palette of the process builder: a dialog with a search box and grouped tiles (icon, name, one-line description) from VT.fieldTypes.catalog(); resolves the picked type.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const F = root.VT.fieldTypes;
  const K = root.VT.ui.builderKit;

  /** @param {{id:string,label:string,description?:string}} t @param {string} q lower-case query @returns {boolean} */
  const matches = (t, q) => !q || [t.id, t.label, t.description || ''].some((s) => String(s).toLowerCase().indexOf(q) !== -1);

  /**
   * Opens the palette in #modal-root. Esc, the close button or a click on the backdrop resolve null.
   * @returns {Promise<string|null>} the chosen field type id
   */
  function open() {
    return new Promise((resolve) => {
      const host = root.document.getElementById('modal-root');
      let backdrop = null;
      const grid = h('div', { class: 'tp-groups' });
      function close(value) {
        root.document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(value);
      }
      function onKey(e) { if (e.key === 'Escape') close(null); }

      function tile(t) {
        return h('button', { type: 'button', class: 'tp-tile', onClick: () => close(t.id) },
          K.typeTile(t.id, 'lg'),
          h('span', { class: 'tp-text' }, h('span', { class: 'tp-label' }, t.label), h('span', { class: 'tp-desc' }, t.description || '')));
      }
      function draw(query) {
        const q = String(query || '').trim().toLowerCase();
        const groups = [];
        F.catalog().filter((t) => matches(t, q)).forEach((t) => {
          let g = groups.find((x) => x.id === t.group);
          if (!g) { g = { id: t.group, tiles: [] }; groups.push(g); }
          g.tiles.push(tile(t));
        });
        root.VT.dom.mount(grid, groups.length ? groups.map((g) => h('section', { class: 'tp-group' },
          h('h4', { class: 'tp-group-title' }, K.GROUP_LABELS[g.id] || g.id), h('div', { class: 'tp-grid' }, g.tiles)))
          : h('p', { class: 'muted tp-empty' }, 'לא נמצאו סוגי שדות מתאימים'));
      }
      const search = h('input', { type: 'search', class: 'tp-search', placeholder: 'חיפוש סוג שדה', 'aria-label': 'חיפוש סוג שדה', onInput: (e) => draw(e.target.value) });
      draw('');
      const dialog = h('div', { class: 'modal type-palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'בחירת סוג שדה' },
        h('div', { class: 'modal-header tp-header' }, h('span', null, 'בחירת סוג שדה'), h('span', { class: 'topbar-spacer' }), K.iconBtn('close', 'סגירה', () => close(null))),
        h('div', { class: 'tp-search-wrap' }, K.icon('search'), search),
        h('div', { class: 'modal-body tp-body' }, grid));
      backdrop = h('div', { class: 'modal-backdrop', onMousedown: (e) => { if (e.target === backdrop) close(null); } }, dialog);
      host.appendChild(backdrop);
      root.document.addEventListener('keydown', onKey);
      search.focus();
    });
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.typePalette = { open };
})(window);
