// Small form-control and shared component builders on top of h(): select, checkbox, text/textarea, validated number, labelled row (the label names its control), accessible names for unlabelled fields, plus icon, segmented control, switch, chip, progress ring, dropdown menu, empty state and breadcrumb (styles in css/app.css; the breadcrumb in css/shell.css).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const svg = root.VT.dom.svg;
  const FC = root.VT.fieldConfig;

  const CHIP_VARIANTS = ['ok', 'warn', 'danger', 'info', 'primary', 'neutral'];

  /**
   * @param {{id:string,label:string,group?:string}[]} options options with the same `group` are shown under one optgroup
   * @param {string} value selected id @param {(id:string)=>void} onChange @param {{groupLabels?:Object<string,string>, disabled?:boolean}} [o]
   * @returns {HTMLSelectElement}
   */
  function select(options, value, onChange, o) {
    const opts = o || {};
    const optionEl = (x) => h('option', { value: x.id }, x.label);
    const groups = [];
    const children = [];
    options.forEach((x) => {
      if (!x.group) { children.push(optionEl(x)); return; }
      let g = groups.find((y) => y.id === x.group);
      if (!g) { g = { id: x.group, el: h('optgroup', { label: (opts.groupLabels && opts.groupLabels[x.group]) || x.group }) }; groups.push(g); children.push(g.el); }
      g.el.appendChild(optionEl(x));
    });
    return h('select', { value: value === null || value === undefined ? '' : value, disabled: !!opts.disabled, onChange: (e) => onChange(e.target.value) }, children);
  }

  /** @param {string} label @param {boolean} checked @param {(on:boolean)=>void} onChange @param {boolean} [disabled] @returns {HTMLLabelElement} */
  function checkbox(label, checked, onChange, disabled) {
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!checked, disabled: !!disabled, onChange: (e) => onChange(e.target.checked) }), ' ' + label);
  }

  /** @param {string} value @param {(text:string)=>void} onInput @param {Object} [props] extra input props (placeholder, class, ...) @returns {HTMLInputElement} */
  function text(value, onInput, props) {
    return h('input', Object.assign({ type: 'text', value: value || '', onInput: (e) => onInput(e.target.value) }, props || {}));
  }

  /** @param {string} value @param {(text:string)=>void} onInput @param {Object} [props] @returns {HTMLTextAreaElement} */
  function textarea(value, onInput, props) {
    return h('textarea', Object.assign({ value: value || '', onInput: (e) => onInput(e.target.value) }, props || {}));
  }

  /**
   * Number input that only reports valid values, on every keystroke ('input', like text inputs): blank gives null, garbage or a partial entry ("-", "1e", out of int/min/max) marks the field aria-invalid and reports nothing (onInvalid is called with the raw text).
   * @param {number|null|undefined} value @param {(n:number|null)=>void} onChange @param {{int?:boolean, min?:number, max?:number, disabled?:boolean, onInvalid?:(raw:string)=>void}} [o]
   * @returns {HTMLInputElement}
   */
  function numberInput(value, onChange, o) {
    const opts = o || {};
    return h('input', {
      type: 'number', step: opts.int ? '1' : 'any', min: opts.min === undefined ? null : String(opts.min), max: opts.max === undefined ? null : String(opts.max), disabled: !!opts.disabled,
      value: value === null || value === undefined ? '' : String(value),
      onInput: (e) => {
        const n = FC.parseNumber(e.target.value);
        const partial = !!(e.target.validity && e.target.validity.badInput); // "-" / "1e": the browser reports value '' though text is typed
        const bad = partial || n === undefined || (opts.int && n !== null && Math.floor(n) !== n) || (opts.min !== undefined && n !== null && n < opts.min) || (opts.max !== undefined && n !== null && n > opts.max);
        e.target.setAttribute('aria-invalid', bad ? 'true' : 'false');
        if (!bad) onChange(n);
        else if (opts.onInvalid) opts.onInvalid(e.target.value);
      }
    });
  }

  /**
   * Role picker over the settings role list: hidden roles are offered only when they are already the selected one; an id missing from the list is kept visible.
   * @param {{id:string,name:string,hidden?:boolean}[]} roles @param {string|null} value @param {(id:string|null)=>void} onChange @param {string} emptyLabel text of the "no role" option
   * @returns {HTMLSelectElement}
   */
  function roleSelect(roles, value, onChange, emptyLabel) {
    const options = [{ id: '', label: emptyLabel }].concat(roles.filter((r) => !r.hidden || r.id === value).map((r) => ({ id: r.id, label: r.name })));
    if (value && !options.some((o) => o.id === value)) options.push({ id: value, label: value });
    return select(options, value || '', (v) => onChange(v || null));
  }

  let labelCount = 0;
  const tagOf = (n) => String((n && n.tagName) || '').toLowerCase();
  const isField = (n) => ['input', 'select', 'textarea'].indexOf(tagOf(n)) !== -1;
  const hasName = (n) => !!(n.getAttribute('aria-label') || n.getAttribute('aria-labelledby'));

  /** Gives every field in (or under) `node` that has no accessible name of its own the name `name`; a field inside a <label> or with a placeholder has one already. @param {Object} node @param {string} name @returns {void} */
  function nameFields(node, name) {
    const tag = tagOf(node);
    if (!tag || tag === 'label') return;
    if (isField(node)) {
      if (!hasName(node) && !node.getAttribute('placeholder')) node.setAttribute('aria-label', name);
      return;
    }
    Array.from(node.children || []).forEach((c) => nameFields(c, name));
  }

  /** Ties the visible label of a row to its control: `for` for a single field, else the control becomes a group named by the label. */
  function bindLabel(labelEl, text, control) {
    const node = [].concat(control).find((n) => tagOf(n));
    if (!node) return;
    const id = 'row-label-' + (++labelCount);
    if (isField(node)) {
      if (!node.getAttribute('id')) node.setAttribute('id', id);
      labelEl.setAttribute('for', node.getAttribute('id'));
      return;
    }
    if (!hasName(node)) {
      labelEl.setAttribute('id', id);
      node.setAttribute('aria-labelledby', id);
      if (!node.getAttribute('role')) node.setAttribute('role', 'group');
    }
    nameFields(node, text);
  }

  /** @param {string} label @param {Node|Node[]} control @param {string} [hint] @returns {HTMLDivElement} a .form-row with its label, which names the control */
  function row(label, control, hint) {
    const labelEl = h('label', null, label);
    const el = h('div', { class: 'form-row' }, labelEl, control, hint ? h('div', { class: 'muted' }, hint) : null);
    bindLabel(labelEl, label, control);
    return el;
  }

  /**
   * The one shared remove-row button (css/app.css .btn-remove): a small square trash icon, muted at rest and red on hover/focus; the visible text is hidden but kept for screen readers.
   * @param {{onClick:()=>void, ariaLabel?:string, disabled?:boolean}} o @returns {HTMLButtonElement}
   */
  function removeButton(o) {
    return h('button', { type: 'button', class: 'btn-remove', title: o.ariaLabel || 'הסרה', 'aria-label': o.ariaLabel || null, disabled: !!o.disabled, onClick: o.onClick },
      icon('trash'), h('span', { class: 'visually-hidden' }, 'הסרה'));
  }

  /** @param {string} name icon modifier (css/shell.css: .icon-<name>) @returns {HTMLSpanElement} decorative 16px line icon */
  function icon(name) {
    return h('span', { class: 'icon icon-' + name, 'aria-hidden': 'true' });
  }

  /**
   * Segmented control (radiogroup of buttons). Arrow keys move the choice; the app is RTL, so ArrowLeft goes to the next option.
   * @param {{id:string, label?:string, icon?:string, title?:string}[]} options an option without label shows its icon and uses title as its name
   * @param {string} value current id @param {(id:string)=>void} onChange called only when the choice changes
   * @param {{label?:string, small?:boolean, disabled?:boolean}} [o] label = accessible name of the group
   * @returns {HTMLDivElement}
   */
  function seg(options, value, onChange, o) {
    const opts = o || {};
    let current = value;
    const el = h('div', { class: 'seg' + (opts.small ? ' seg-sm' : ''), role: 'radiogroup', 'aria-label': opts.label || null });
    const btns = options.map((x, i) => h('button', {
      type: 'button', class: 'seg-btn', role: 'radio', title: x.title || null, 'aria-label': x.label ? null : x.title || x.id, disabled: !!opts.disabled,
      dataset: { value: x.id }, onClick: () => pick(i, false), onKeydown: (e) => onKey(e, i)
    }, x.icon ? icon(x.icon) : null, x.label ? h('span', { class: 'seg-label' }, x.label) : null));
    function paint() {
      const sel = Math.max(0, options.findIndex((x) => x.id === current));
      btns.forEach((b, i) => {
        const on = options[i].id === current;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.className = 'seg-btn' + (on ? ' is-active' : '');
        b.tabIndex = i === sel ? 0 : -1;
      });
    }
    function pick(i, focus) {
      if (focus) btns[i].focus();
      if (options[i].id === current) return;
      current = options[i].id;
      paint();
      onChange(current);
    }
    function onKey(e, i) {
      const n = btns.length;
      const next = { ArrowLeft: (i + 1) % n, ArrowRight: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      pick(next, true);
    }
    btns.forEach((b) => el.appendChild(b));
    paint();
    return el;
  }

  /**
   * On/off toggle: a checkbox with role=switch inside its label (styled as a track + thumb).
   * @param {string|null} label @param {boolean} on @param {(on:boolean)=>void} onChange @param {boolean} [disabled]
   * @returns {HTMLLabelElement}
   */
  function toggleSwitch(label, on, onChange, disabled) {
    return h('label', { class: 'switch' },
      h('input', { type: 'checkbox', role: 'switch', class: 'switch-input', checked: !!on, disabled: !!disabled, onChange: (e) => onChange(e.target.checked) }),
      label ? h('span', { class: 'switch-label' }, label) : null);
  }

  /** @param {string} textValue @param {'ok'|'warn'|'danger'|'info'|'primary'|'neutral'} [variant] unknown variants are ignored @returns {HTMLSpanElement} small rounded pill */
  function chip(textValue, variant) {
    return h('span', { class: 'chip' + (CHIP_VARIANTS.indexOf(variant) !== -1 ? ' chip-' + variant : '') }, textValue);
  }

  /**
   * Circular progress (SVG arc with the percent in the middle), exposed as a progressbar. Turns "complete" (green) at 100.
   * @param {number} percent clamped to 0..100 and rounded; non-numbers count as 0 @param {number} [size] diameter in px (default from CSS, 40)
   * @returns {HTMLSpanElement}
   */
  function progressRing(percent, size) {
    const n = Number(percent);
    const p = Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n))) : 0;
    const style = size ? { width: size + 'px', height: size + 'px', fontSize: Math.max(10, Math.round(size * 0.26)) + 'px' } : null;
    return h('span', { class: 'progress-ring' + (p === 100 ? ' is-complete' : ''), role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(p), style },
      svg('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true', focusable: 'false' },
        svg('circle', { class: 'progress-ring-track', cx: 18, cy: 18, r: 15.5 }),
        svg('circle', { class: 'progress-ring-value', cx: 18, cy: 18, r: 15.5, pathLength: 100, 'stroke-dasharray': p + ' 100' })),
      h('span', { class: 'progress-ring-text' }, p + '%'));
  }

  /**
   * Dropdown menu (the "more" overflow actions): click or ArrowDown opens it, arrows move between enabled items, Escape closes and refocuses the trigger,
   * a mousedown outside closes it. Choosing an item closes the menu and runs onSelect (errors become toasts).
   * @param {string|{label?:string, icon?:string, title?:string}} trigger button text, or icon (+ title as its accessible name)
   * @param {({label:string, icon?:string, danger?:boolean, disabled?:boolean, onSelect:()=>(void|Promise<void>)}|'separator')[]} items
   * @param {{align?:'start'|'end'}} [o] which trigger edge the list lines up with (default end); on each open the list is placed position:fixed from the trigger rect (never clipped by a scrolling ancestor) and flips upward if it would overflow the viewport bottom; scrolling elsewhere or resizing closes it
   * @returns {HTMLDivElement} .menu-wrap containing the trigger and the list
   */
  function menu(trigger, items, o) {
    const t = typeof trigger === 'string' ? { label: trigger } : trigger || {};
    const iconOnly = !t.label;
    const btn = h('button', {
      type: 'button', class: 'btn ' + (iconOnly ? 'btn-ghost btn-icon' : 'btn-secondary') + ' menu-trigger', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      'aria-label': iconOnly ? t.title || null : null, title: t.title || null
    }, t.icon ? icon(t.icon) : null, t.label || null);
    const list = h('div', { class: 'menu' + (o && o.align === 'start' ? ' menu-align-start' : ''), role: 'menu', hidden: true });
    const wrap = h('div', { class: 'menu-wrap' }, btn, list);
    const enabled = [];
    let index = 0;
    const report = (label, e) => root.VT.ui.toast.reportError(label, e);
    const focusAt = (i) => { if (!enabled.length) return; index = (i + enabled.length) % enabled.length; enabled[index].focus(); };
    const onDoc = (e) => { if (!wrap.contains(e.target)) close(false); };
    const baseClass = list.className;
    /**
     * Places the open list with position:fixed from the trigger's rect (.menu.is-fixed), so a scrolling/clipping ancestor (.cmp-table-wrap, overflow:auto) can't cut it
     * or grow a scrollbar. Flips upward (.is-up) when it would pass the viewport bottom and the trigger has more room above. No layout (tests) = stays CSS-positioned.
     */
    function placeList() {
      list.className = baseClass;
      list.style.top = ''; list.style.left = '';
      const win = root.window || root;
      if (typeof list.getBoundingClientRect !== 'function' || typeof btn.getBoundingClientRect !== 'function' || !(win.innerHeight > 0)) return;
      const t = btn.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      const need = box.height + 6;
      const below = win.innerHeight - t.bottom;
      const up = need > below && t.top > below;
      if (up) list.className = baseClass + ' is-up';
      if (!(box.width > 0) || !(win.innerWidth > 0)) return;
      const cs = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(wrap) : null;
      const rtl = ((cs && cs.direction) || root.document.documentElement.dir || '') === 'rtl';
      const alignRight = (o && o.align === 'start') ? rtl : !rtl; // the list's edge that lines up with the trigger: its right edge or its left edge
      const left = alignRight ? t.right - box.width : t.left;
      const top = up ? t.top - 6 - box.height : t.bottom + 6;
      list.className += ' is-fixed';
      list.style.left = Math.round(Math.max(8, Math.min(left, win.innerWidth - box.width - 8))) + 'px';
      list.style.top = Math.round(Math.max(8, top)) + 'px';
    }
    /** A fixed list is detached from its trigger, so any scroll outside it (or a resize) closes it. */
    const onMove = (e) => { if (!(e && e.target && e.target.nodeType && list.contains(e.target))) close(false); };
    function watchMove(on) {
      const fn = on ? 'addEventListener' : 'removeEventListener';
      if (typeof root[fn] !== 'function') return;
      root[fn]('scroll', onMove, true);
      root[fn]('resize', onMove);
    }
    function open(last) {
      list.hidden = false;
      placeList();
      btn.setAttribute('aria-expanded', 'true');
      wrap.className = 'menu-wrap is-open';
      root.document.addEventListener('mousedown', onDoc);
      watchMove(true);
      focusAt(last ? enabled.length - 1 : 0);
    }
    function close(refocus) {
      if (list.hidden) return;
      list.hidden = true;
      list.className = baseClass;
      list.style.top = ''; list.style.left = '';
      watchMove(false);
      btn.setAttribute('aria-expanded', 'false');
      wrap.className = 'menu-wrap';
      root.document.removeEventListener('mousedown', onDoc);
      if (refocus) btn.focus();
    }
    items.forEach((it) => {
      if (it === 'separator') { list.appendChild(h('div', { class: 'menu-sep', role: 'separator' })); return; }
      const run = () => {
        close(true);
        try {
          const r = it.onSelect();
          if (r && typeof r.catch === 'function') r.catch((e) => report(it.label, e));
        } catch (e) { report(it.label, e); }
      };
      const b = h('button', { type: 'button', class: 'menu-item' + (it.danger ? ' menu-item-danger' : ''), role: 'menuitem', tabIndex: -1, disabled: !!it.disabled, onClick: run },
        it.icon ? icon(it.icon) : null, h('span', { class: 'menu-item-label' }, it.label));
      list.appendChild(b);
      if (!it.disabled) enabled.push(b);
    });
    btn.addEventListener('click', () => { if (list.hidden) open(false); else close(false); });
    btn.addEventListener('keydown', (e) => {
      if (list.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(e.key === 'ArrowUp'); }
    });
    list.addEventListener('keydown', (e) => {
      const moves = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: enabled.length - 1 };
      if (Object.prototype.hasOwnProperty.call(moves, e.key)) { e.preventDefault(); focusAt(moves[e.key]); } else if (e.key === 'Escape') { e.preventDefault(); close(true); } else if (e.key === 'Tab') close(false);
    });
    return wrap;
  }

  /**
   * Empty-state block: icon, title, explanation and an optional action.
   * @param {{icon?:string, title:string, text?:string, action?:Node|null}} o @returns {HTMLDivElement}
   */
  function emptyState(o) {
    return h('div', { class: 'empty-state' },
      o.icon ? h('div', { class: 'empty-state-icon' }, icon(o.icon)) : null,
      h('div', { class: 'empty-state-title' }, o.title),
      o.text ? h('div', { class: 'empty-state-help' }, o.text) : null,
      o.action || null);
  }

  /**
   * Breadcrumb "a › b › current" shown at the top of a screen header (the rail has no breadcrumb any more).
   * @param {{label:string, onClick:()=>void}[]} links ancestors, each a button @param {string} current this screen's name
   * @returns {HTMLElement}
   */
  function crumb(links, current) {
    return h('nav', { class: 'crumb', 'aria-label': 'מיקום' },
      links.map((l) => [h('button', { type: 'button', class: 'crumb-link', onClick: l.onClick }, l.label), h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›')]),
      h('span', { class: 'crumb-current', 'aria-current': 'page' }, current));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.controls = { select, checkbox, text, textarea, numberInput, roleSelect, row, nameFields, icon, removeButton, seg, switch: toggleSwitch, chip, progressRing, menu, emptyState, crumb };
})(window);
