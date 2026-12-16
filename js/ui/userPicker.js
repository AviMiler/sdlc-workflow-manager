// Single-user picker with search (QA 50): replaces <select> wherever one of ~200 users is chosen. A text input shows the chosen name; typing filters (substring of name or position), the position is shown next to the name; Arrow keys / Enter / Escape / Tab.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  let seq = 0;
  /** Case-insensitive, Unicode-normalized form used by the search. */
  const fold = (s) => String(s || '').normalize('NFC').toLowerCase();

  /**
   * @param {{id:string,label:string,hint?:string}[]} options users (hint = their positions, shown beside the name); an option with id '' is ignored (use `clearLabel`)
   * @param {string|null} value the chosen id ('' / null = nobody); an id missing from `options` is shown by the id
   * @param {(id:string)=>void} onChange called with the chosen id ('' when cleared)
   * @param {{disabled?:boolean, label?:string, placeholder?:string, clearLabel?:string}} [o] clearLabel adds a first entry that clears the choice; label = accessible name
   * @returns {HTMLElement} the element; `.value` always holds the chosen id
   */
  function create(options, value, onChange, o) {
    const opts = o || {};
    const items = (options || []).filter((x) => x && x.id);
    const labelOf = (id) => { const x = items.find((y) => y.id === id); return x ? x.label : id || ''; };
    let current = value || '';
    const uid = 'up' + (++seq);
    let open = false;
    let query = '';
    let active = 0;

    const list = h('div', { class: 'mc-list', role: 'listbox', id: uid + '-list', hidden: true });
    const input = h('input', {
      type: 'text', class: 'up-input', role: 'combobox', autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox', 'aria-expanded': 'false',
      'aria-controls': uid + '-list', 'aria-label': opts.label || 'משתמש', placeholder: opts.placeholder || 'חיפוש משתמש', disabled: !!opts.disabled, value: labelOf(current)
    });
    const wrap = h('div', { class: 'mc up' }, input, list);
    wrap.value = current;
    const float = root.VT.ui.floatingList.attach(wrap, list);

    /** @returns {{id:string,label:string,hint?:string}[]} the rows shown now: the clear entry (when allowed and not searching) then the users matching the query */
    function rows() {
      const q = fold(query.trim());
      const found = items.filter((x) => !q || fold(x.label).indexOf(q) !== -1 || fold(x.hint).indexOf(q) !== -1);
      return opts.clearLabel && !q ? [{ id: '', label: opts.clearLabel, clear: true }].concat(found) : found;
    }
    function renderList() {
      const shown = rows();
      if (active >= shown.length) active = shown.length - 1;
      if (active < 0 && shown.length) active = 0;
      root.VT.dom.mount(list, shown.length
        ? shown.map((x, i) => h('div', {
          class: 'mc-option' + (x.id === current && !x.clear ? ' is-selected' : '') + (i === active ? ' is-active' : ''), role: 'option', id: uid + '-o' + i, dataset: { id: x.id },
          'aria-selected': x.id === current && !x.clear ? 'true' : 'false',
          onMousedown: (e) => { if (e && e.preventDefault) e.preventDefault(); },
          onClick: () => choose(x.id)
        }, h('span', { class: 'up-name' }, x.label), x.hint ? h('span', { class: 'muted up-hint' }, x.hint) : null))
        : h('div', { class: 'mc-empty' }, 'אין תוצאות'));
      if (open) float.place();
      if (open && shown.length) input.setAttribute('aria-activedescendant', uid + '-o' + active);
      else input.removeAttribute('aria-activedescendant');
    }
    const onDoc = (e) => { if (!wrap.contains(e.target)) setOpen(false); };
    function setOpen(on) {
      if (on === open || opts.disabled) return;
      open = on;
      list.hidden = !on;
      input.setAttribute('aria-expanded', on ? 'true' : 'false');
      wrap.className = 'mc up' + (on ? ' is-open' : '');
      if (on) {
        root.document.addEventListener('mousedown', onDoc);
        query = '';
        const at = rows().findIndex((x) => x.id === current && !x.clear);
        active = at < 0 ? 0 : at;
        renderList();
        float.start();
      } else {
        float.stop();
        root.document.removeEventListener('mousedown', onDoc);
        input.removeAttribute('aria-activedescendant');
        input.value = labelOf(current); // an unfinished search is dropped
      }
    }
    function choose(id) {
      const changed = id !== current;
      current = id;
      wrap.value = id;
      setOpen(false);
      input.value = labelOf(current);
      if (changed) onChange(id);
    }
    function move(step) {
      const n = rows().length;
      if (!n) return;
      active = (active + step + n) % n;
      renderList();
      const el = list.children[active];
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('focus', () => { setOpen(true); if (typeof input.select === 'function') input.select(); });
    input.addEventListener('click', () => setOpen(true));
    input.addEventListener('input', (e) => {
      query = e.target.value;
      active = 0;
      if (!open) setOpen(true);
      query = e.target.value;
      renderList();
    });
    input.addEventListener('keydown', (e) => {
      const key = e.key;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault();
        if (!open) setOpen(true); else move(key === 'ArrowDown' ? 1 : -1);
      } else if (key === 'Enter') {
        if (!open) return;
        e.preventDefault();
        const m = rows()[active];
        if (m) choose(m.id);
      } else if (key === 'Escape') {
        if (!open) return;
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation(); // closes the list, not the dialog around it
        setOpen(false);
      } else if (key === 'Tab') setOpen(false);
    });
    return wrap;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.userPicker = { create };
})(window);
