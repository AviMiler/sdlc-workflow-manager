// DOM helper: h(tag, props, ...children) builds elements with text-only children (no innerHTML), svg() does the same for SVG elements, plus clear/mount.
(function (root) {
  'use strict';

  /** Props assigned as DOM properties (live state); everything else becomes an attribute. */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PROP_KEYS = ['value', 'checked', 'disabled', 'selected', 'hidden', 'readOnly', 'multiple', 'required', 'htmlFor', 'tabIndex', 'textContent'];

  /**
   * @param {Document} [doc] document to build with; defaults to the global document at call time
   * @returns {{h:Function, svg:Function, clear:Function, mount:Function}}
   */
  function createDom(doc) {
    const documentOf = () => doc || root.document;

    function applyProp(el, key, val) {
      if (key === 'innerHTML' || key === 'outerHTML') throw new Error('h(): ' + key + ' is not allowed (build children with h() instead)');
      if (val === null || val === undefined || val === false) return;
      if (key === 'class' || key === 'className') el.className = val;
      else if (key === 'for') el.htmlFor = val;
      else if (key === 'dataset') Object.keys(val).forEach((k) => { el.dataset[k] = val[k]; });
      else if (key === 'style' && typeof val === 'object') Object.assign(el.style, val);
      else if (/^on[A-Z]/.test(key)) el.addEventListener(key.slice(2).toLowerCase(), val);
      else if (PROP_KEYS.indexOf(key) !== -1) el[key] = val;
      else el.setAttribute(key, val === true ? '' : val);
    }

    function appendChild(el, child) {
      if (child === null || child === undefined || child === false || child === true) return;
      if (Array.isArray(child)) { child.forEach((c) => appendChild(el, c)); return; }
      if (typeof child === 'object' && typeof child.nodeType === 'number') el.appendChild(child);
      else el.appendChild(documentOf().createTextNode(String(child)));
    }

    /**
     * Builds an element. String/number children are always inserted as text nodes.
     * @param {string} tag
     * @param {Object|null} [props] class, dataset, style, onClick-style handlers, state props (value/checked/disabled...), other attributes
     * @param {...(Node|string|number|null|false|Array)} children
     * @returns {HTMLElement}
     */
    function h(tag, props) {
      const el = documentOf().createElement(tag);
      if (props) Object.keys(props).forEach((k) => { if (k !== 'value') applyProp(el, k, props[k]); });
      for (let i = 2; i < arguments.length; i++) appendChild(el, arguments[i]);
      if (props && 'value' in props) applyProp(el, 'value', props.value); // after children: a <select> ignores a value set before its <option>s exist
      return el;
    }

    /**
     * Builds an SVG element (SVG namespace). Every prop is set as an attribute (class included, since SVG className is read-only); null/undefined/false are skipped.
     * @param {string} tag @param {Object|null} [attrs] @param {...(Node|string|number|null|false|Array)} children
     * @returns {SVGElement}
     */
    function svg(tag, attrs) {
      const el = documentOf().createElementNS(SVG_NS, tag);
      if (attrs) Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (k === 'innerHTML' || k === 'outerHTML') throw new Error('svg(): ' + k + ' is not allowed');
        if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : String(v));
      });
      for (let i = 2; i < arguments.length; i++) appendChild(el, arguments[i]);
      return el;
    }

    /** @param {Node} el removes every child */
    function clear(el) {
      while (el.firstChild) el.removeChild(el.firstChild);
    }

    /** @param {Node} container @param {...*} children replaces the container's content */
    function mount(container) {
      // Re-rendering a view that is already on screen must not throw the user back to the top of the page.
      const win = typeof window !== 'undefined' && typeof window.scrollTo === 'function' ? window : null;
      const keep = win && container.firstChild ? { x: win.scrollX, y: win.scrollY } : null;
      clear(container);
      for (let i = 1; i < arguments.length; i++) appendChild(container, arguments[i]);
      if (keep && (win.scrollX !== keep.x || win.scrollY !== keep.y)) win.scrollTo(keep.x, keep.y);
    }

    return { h, svg, clear, mount };
  }

  const api = Object.assign({ createDom }, createDom());
  const VT = (root.VT = root.VT || {});
  VT.dom = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
