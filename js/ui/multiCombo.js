// Multi-select combo (SPEC 5.3 "פרטי גירסה", 5.7): one input-like box with a removable chip per selected id and a searchable listbox; read-only users get plain chips. Used for version tags and the dashboard tag filter.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  let seq = 0;
  /** Case-insensitive, Unicode-normalized form used by the search (Hebrew has no case, so only the Latin part folds). */
  const fold = (s) => String(s).normalize('NFC').toLowerCase();

  /**
   * @param {{id:string,label:string}[]} options the catalog, in the order a stored selection keeps
   * @param {string[]} selected selected ids; ids missing from `options` (deleted tags) are shown as chips labeled "תגית שנמחקה" and can be removed, never added
   * @param {(ids:string[])=>void} onChange called with the new selection: known ids in catalog order, then unknown ids in their old order
   * @param {{readOnly?:boolean, label?:string, placeholder?:string, emptyCatalogText?:string}} [o] label = accessible name of the search input
   * @returns {HTMLElement}
   */
  function create(options, selected, onChange, o) {
    const opts = o || {};
    const labelOf = (id) => { const x = options.find((y) => y.id === id); return x ? x.label : 'תגית שנמחקה'; }; // never the internal id
    const isKnown = (id) => options.some((x) => x.id === id);
    const unique = (ids) => (Array.isArray(ids) ? ids : []).filter((id, i, all) => typeof id === 'string' && all.indexOf(id) === i);
    const ordered = (ids) => options.map((x) => x.id).filter((id) => ids.indexOf(id) !== -1).concat(ids.filter((id) => !isKnown(id)));
    let current = ordered(unique(selected));

    if (opts.readOnly) {
      return current.length
        ? h('span', { class: 'mc-readonly tag-list' }, current.map((id) => h('span', { class: 'chip chip-primary' }, labelOf(id))))
        : h('span', { class: 'muted' }, '—');
    }
    if (!options.length && !current.length) return h('span', { class: 'muted' }, opts.emptyCatalogText || 'אין תגיות. אפשר להוסיף בלשונית "הגדרות".');

    const uid = 'mc' + (++seq);
    let open = false;
    let query = '';
    let active = 0;

    const chipSlot = h('span', { class: 'mc-chips' });
    const list = h('div', { class: 'mc-list', role: 'listbox', id: uid + '-list', 'aria-multiselectable': 'true', hidden: true });
    const input = h('input', {
      type: 'text', class: 'mc-input', role: 'combobox', autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox', 'aria-expanded': 'false',
      'aria-controls': uid + '-list', 'aria-label': opts.label || 'תגיות'
    });
    const box = h('div', { class: 'mc-box', onClick: () => { input.focus(); setOpen(true); } }, chipSlot, input);
    const wrap = h('div', { class: 'mc' }, box, list);
    const float = root.VT.ui.floatingList.attach(wrap, list);

    const matches = () => {
      const q = fold(query.trim());
      return options.filter((x) => fold(x.label).indexOf(q) !== -1);
    };

    function commit(next) {
      current = ordered(next);
      renderChips();
      onChange(current.slice());
    }
    function removeId(id) { commit(current.filter((x) => x !== id)); }
    function toggle(id) {
      commit(current.indexOf(id) !== -1 ? current.filter((x) => x !== id) : current.concat([id]));
      query = '';
      input.value = '';
      active = Math.max(0, options.findIndex((x) => x.id === id));
      renderList();
    }

    function renderChips() {
      root.VT.dom.mount(chipSlot, current.map((id) => h('span', { class: 'chip chip-primary mc-chip' },
        h('span', { class: 'mc-chip-label' }, labelOf(id)),
        h('button', {
          type: 'button', class: 'mc-chip-x', 'aria-label': 'הסר ' + labelOf(id),
          onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); removeId(id); }
        }, '×'))));
      input.setAttribute('placeholder', current.length ? '' : opts.placeholder || '');
    }

    function renderList() {
      const found = matches();
      if (active >= found.length) active = found.length - 1;
      if (active < 0 && found.length) active = 0;
      root.VT.dom.mount(list, found.length
        ? found.map((x, i) => h('div', {
          class: 'mc-option' + (current.indexOf(x.id) !== -1 ? ' is-selected' : '') + (i === active ? ' is-active' : ''), role: 'option', id: uid + '-o' + i,
          'aria-selected': current.indexOf(x.id) !== -1 ? 'true' : 'false',
          onMousedown: (e) => { if (e && e.preventDefault) e.preventDefault(); },
          onClick: () => toggle(x.id)
        }, x.label))
        : h('div', { class: 'mc-empty' }, 'אין תוצאות'));
      if (open) float.place();
      if (open && found.length) input.setAttribute('aria-activedescendant', uid + '-o' + active);
      else input.removeAttribute('aria-activedescendant');
    }

    const onDoc = (e) => { if (!wrap.contains(e.target)) setOpen(false); };
    function setOpen(on) {
      if (on === open) return;
      open = on;
      list.hidden = !on;
      input.setAttribute('aria-expanded', on ? 'true' : 'false');
      wrap.className = 'mc' + (on ? ' is-open' : '');
      if (on) {
        root.document.addEventListener('mousedown', onDoc);
        active = 0;
        renderList();
        float.start();
      } else {
        float.stop();
        root.document.removeEventListener('mousedown', onDoc);
        input.removeAttribute('aria-activedescendant');
      }
    }
    function move(step) {
      const n = matches().length;
      if (!n) return;
      active = (active + step + n) % n;
      renderList();
      const el = list.children[active];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('focus', () => setOpen(true));
    input.addEventListener('click', () => setOpen(true));
    input.addEventListener('input', (e) => {
      query = e.target.value;
      active = 0;
      if (!open) setOpen(true); else renderList();
    });
    input.addEventListener('keydown', (e) => {
      const key = e.key;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault();
        if (!open) setOpen(true); else move(key === 'ArrowDown' ? 1 : -1);
      } else if (key === 'Enter') {
        if (!open) return;
        e.preventDefault();
        const m = matches()[active];
        if (m) toggle(m.id);
      } else if (key === 'Escape') {
        if (!open) return;
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        setOpen(false);
      } else if (key === 'Backspace') {
        if (input.value === '' && current.length) { e.preventDefault(); removeId(current[current.length - 1]); if (open) renderList(); }
      } else if (key === 'Tab') setOpen(false);
    });

    renderChips();
    return wrap;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.multiCombo = { create };
})(window);
