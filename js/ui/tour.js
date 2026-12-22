// Guided tour engine (SPEC 5.11): a spotlight on one control of the real screen plus an explanation bubble; a step advances by itself when its `done` check passes (polled), or by "הבא" (a step revisited with "הקודם" waits for "הבא"). Lives in #tour-root above the app and below dialogs (hidden while a dialog is open).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const toast = VT.ui.toast;
  const POLL_MS = 300;
  const PAD = 6;
  const GAP = 12;

  /**
   * One tour step.
   * @typedef {Object} TourStep
   * @property {string} title
   * @property {string} text
   * @property {string} [view] the view the step works on; the tour switches to it when the current route is another view
   * @property {Object} [params] params for `view`
   * @property {string} [target] a data-tour name, a CSS class prefixed with ".", or 'save' (the screen's Ctrl+S save button): the first shown, enabled match is spotlighted; none = a centered bubble
   * @property {(step:TourStep)=>Promise<void>} [prepare] runs when the step is reached, before it is drawn (fills in text that depends on what happened)
   * @property {(el:Object|null, ctx:Object)=>(boolean|Promise<boolean>)} [done] checked every poll; true moves to the next step (without it the step shows "הבא")
   * @property {string} [waitText] shown while `done` is false (what to do now)
   * @property {{label:string, run:()=>any, primary?:boolean}[]} [actions] buttons in the bubble
   * @property {'success'} [tone] the finishing bubble of a part
   */

  const state = { steps: null, index: 0, reached: 0, ctx: null, timer: null, busy: false, onEnd: null, lastTarget: null, scrolled: false, opts: {}, revealer: null, lock: null, lastLock: null };

  /** @returns {Object} the #tour-root element (created under <body> when the page lacks it) */
  function rootEl() {
    const doc = root.document;
    let el = doc.getElementById('tour-root');
    if (!el && doc.body) { el = h('div', { id: 'tour-root' }); doc.body.appendChild(el); }
    return el;
  }

  /** @param {Object} n @returns {boolean} shown (no hidden ancestor) and enabled */
  function shown(n) {
    if (!n || n.disabled) return false;
    for (let x = n; x; x = x.parentNode || x.parent) if (x.hidden) return false;
    if (typeof n.getClientRects === 'function' && n.getClientRects().length === 0) return false;
    return true;
  }

  /** @param {Object} node @param {(n:Object)=>boolean} pred @returns {Object[]} */
  function findAll(node, pred) {
    const out = [];
    (function walk(n) { Array.from(n.children || []).forEach((c) => { if (pred(c)) out.push(c); walk(c); }); })(node);
    return out;
  }

  /** @param {string} target data-tour name or ".class" @param {Object} node @returns {boolean} the node matches */
  const matches = (target, node) => (target.charAt(0) === '.'
    ? typeof node.className === 'string' && node.className.split(' ').indexOf(target.slice(1)) !== -1
    : typeof node.getAttribute === 'function' && node.getAttribute('data-tour') === target);

  /**
   * Lets a screen that hides parts of itself (the version page: one stage at a time, tabs, a drawer) make a hidden target visible.
   * @param {((node:Object)=>(boolean|{locked:{title:string,text:string}}))|null} fn called with the first hidden match under #view; returns true when it changed something so the search is repeated, or `{locked}` when the target sits in a locked stage / field that cannot be shown (the tour then explains it in a bubble with a skip button)
   * @returns {()=>void} removes the hook again (only if it is still this one)
   */
  function setRevealer(fn) {
    state.revealer = fn;
    return () => { if (state.revealer === fn) state.revealer = null; };
  }

  /** @param {string} target data-tour name or ".class" @returns {Object|null} the first shown match in the page (view and top bar); a hidden match under the view is revealed through the revealer first */
  function findTarget(target) {
    if (!target) return null;
    const doc = root.document;
    if (target === 'save') return VT.ui.shortcuts.saveButton(doc);
    const scopes = ['view', 'topbar'].map((id) => doc.getElementById(id)).filter(Boolean);
    const scan = () => {
      for (const s of scopes) {
        const hit = findAll(s, (n) => matches(target, n)).find(shown);
        if (hit) return hit;
      }
      return null;
    };
    if (state.lock && state.lock.target === target) state.lock = null;
    const hit = scan();
    if (hit || !state.revealer) return hit;
    const view = doc.getElementById('view');
    const hidden = view ? findAll(view, (n) => matches(target, n) && !n.disabled)[0] : null;
    const res = hidden ? state.revealer(hidden) : false;
    if (res && typeof res === 'object' && res.locked) { state.lock = { target, title: res.locked.title, text: res.locked.text }; return null; }
    return res ? scan() : null;
  }

  const modalOpen = () => { const m = root.document.getElementById('modal-root'); return !!(m && m.children && m.children.length); };
  const currentView = () => { const r = VT.ui.routeHash.parseHash((root.location && root.location.hash) || ''); return r ? r.name : 'dashboard'; };
  const isActive = () => !!state.steps;
  const step = () => (state.steps ? state.steps[state.index] : null);

  /** A step behind the furthest one reached (the user went back): its action may already be done, so it never advances by itself. */
  const revisiting = () => state.index < state.reached;

  /** Places the spotlight around `el` and the bubble next to it (below, else above; clamped to the window). Without layout (tests) only classes change. */
  function place(spot, pop, el) {
    const vw = root.innerWidth || 0;
    const vh = root.innerHeight || 0;
    if (!el || typeof el.getBoundingClientRect !== 'function' || !vw) {
      spot.hidden = true;
      pop.classList ? pop.classList.add('is-center') : (pop.className += ' is-center');
      return;
    }
    const r = el.getBoundingClientRect();
    spot.hidden = false;
    Object.assign(spot.style, { top: (r.top - PAD) + 'px', left: (r.left - PAD) + 'px', width: (r.width + PAD * 2) + 'px', height: (r.height + PAD * 2) + 'px' });
    pop.classList.remove('is-center');
    const pw = pop.offsetWidth || 360;
    const ph = pop.offsetHeight || 200;
    const below = r.bottom + PAD + GAP + ph <= vh || r.top - PAD - GAP - ph < 0;
    const top = below ? r.bottom + PAD + GAP : r.top - PAD - GAP - ph;
    const left = Math.min(Math.max(GAP, r.left + r.width / 2 - pw / 2), vw - pw - GAP);
    Object.assign(pop.style, { top: Math.max(GAP, Math.min(top, vh - ph - GAP)) + 'px', left: left + 'px' });
    pop.setAttribute('data-side', below ? 'below' : 'above');
  }

  /** Builds the bubble for the current step. */
  function bubble(s, el) {
    const total = state.steps.length;
    const dots = h('div', { class: 'tour-dots', 'aria-hidden': 'true' }, state.steps.map((x, i) => h('span', { class: 'tour-dot' + (i < state.index ? ' is-done' : i === state.index ? ' is-current' : '') })));
    const waiting = !!s.done && !revisiting();
    const btn = (label, cls, fn) => h('button', { type: 'button', class: 'btn btn-small ' + cls, onClick: () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e)) }, label);
    return h('div', { class: 'tour-pop' + (s.tone === 'success' ? ' is-success' : '') + (el ? '' : ' is-center'), role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'tour-title' },
      h('div', { class: 'tour-pop-head' },
        s.tone === 'success' ? h('span', { class: 'tour-badge' }, C.icon('check')) : total > 1 ? h('span', { class: 'tour-count' }, 'שלב ' + (state.index + 1) + ' מתוך ' + total) : null,
        state.opts.label ? h('span', { class: 'tour-label' }, state.opts.label) : null,
        h('span', { class: 'topbar-spacer' }),
        h('button', { type: 'button', class: 'tour-close', 'aria-label': 'יציאה מההדרכה', title: 'יציאה מההדרכה (Esc)', onClick: () => stop('closed') }, C.icon('x'))),
      h('h4', { id: 'tour-title', class: 'tour-title' }, s.title),
      h('p', { class: 'tour-text' }, s.text),
      waiting ? h('div', { class: 'tour-wait', role: 'status' }, h('span', { class: 'tour-pulse', 'aria-hidden': 'true' }), s.waitText || 'ממתין לפעולה שלכם…') : null,
      h('div', { class: 'tour-foot' },
        total > 1 && s.tone !== 'success' ? dots : null,
        h('span', { class: 'topbar-spacer' }),
        state.index > 0 && s.tone !== 'success' ? btn('הקודם', 'btn-ghost', () => go(state.index - 1)) : null,
        (s.actions || []).map((a) => btn(a.label, a.primary ? 'btn-primary' : 'btn-secondary', a.run)),
        !s.actions && !waiting ? btn(state.index === total - 1 ? 'סיום' : 'הבא', 'btn-primary', () => go(state.index + 1)) : null,
        waiting ? btn('דלג', 'btn-ghost', () => go(state.index + 1)) : null));
  }

  /** @param {TourStep} s the step whose target is locked @param {{title:string,text:string}} lock @returns {TourStep} an explanation bubble for it: why it is locked and a button to the next step (the tour is never left stuck) */
  function lockedStep(s, lock) {
    const last = state.index >= state.steps.length - 1;
    return { title: lock.title, text: lock.text, actions: [{ label: last ? 'סיום ההדרכה' : 'דלג לצעד הבא', primary: true, run: () => go(state.index + 1) }] };
  }

  /** Redraws spotlight + bubble for the current step (target found again each time: screens re-render). */
  function draw() {
    const host = rootEl();
    if (!host || !isActive()) return;
    const s = step();
    const el = findTarget(s.target);
    const lock = !el && state.lock && state.lock.target === s.target ? state.lock : null;
    const lockKey = lock ? lock.text : null;
    host.hidden = modalOpen();
    if (el !== state.lastTarget || lockKey !== state.lastLock || !host.children.length) {
      state.lastTarget = el;
      state.lastLock = lockKey;
      const spot = h('div', { class: 'tour-spot', 'aria-hidden': 'true', hidden: !el });
      const dim = h('div', { class: 'tour-dim', 'aria-hidden': 'true', hidden: !!el });
      const pop = bubble(lock ? lockedStep(s, lock) : s, el);
      VT.dom.mount(host, dim, spot, pop);
      if (el && !state.scrolled && typeof el.scrollIntoView === 'function') { state.scrolled = true; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      if (el && typeof el.focus === 'function' && /^(input|textarea|select)$/i.test(el.tagName || el.tag || '') && root.document.activeElement !== el) el.focus();
    }
    const kids = host.children;
    place(kids[1], kids[2], el);
  }

  /** One poll: keeps the screen on the step's view, redraws, and advances when the step's check passes. @returns {Promise<void>} */
  async function tick() {
    if (!isActive() || state.busy) return;
    state.busy = true;
    try {
      const s = step();
      // done first: the action that completes a step may itself leave the step's view (e.g. creating a version opens it)
      if (s.done && !revisiting() && (await s.done(findTarget(s.target), state.ctx))) { if (step() === s) { state.busy = false; await go(state.index + 1); } return; }
      if (!isActive() || step() !== s) return;
      if (s.view && currentView() !== s.view && !modalOpen()) await state.ctx.nav(s.view, s.params);
      if (!isActive() || step() !== s) return;
      draw();
    } catch (e) {
      toast.reportError('הדרכה', e);
    } finally { state.busy = false; }
  }

  /** @param {number} i step index; past the last step ends the tour as finished */
  async function go(i) {
    if (!isActive()) return;
    if (i >= state.steps.length) { stop('finished'); return; }
    state.index = Math.max(0, i);
    state.reached = Math.max(state.reached, state.index);
    state.lastTarget = undefined;
    state.lastLock = null;
    state.lock = null;
    state.scrolled = false;
    VT.dom.clear(rootEl());
    await enter();
  }

  /** Runs the current step's `prepare`, then the first poll. */
  async function enter() {
    const s = step();
    state.busy = true;
    try { if (s.prepare) await s.prepare(s); } catch (e) { toast.reportError('הדרכה', e); } finally { state.busy = false; }
    if (step() === s) await tick();
  }

  function onKey(e) { if (isActive() && e.key === 'Escape' && !modalOpen()) stop('closed'); }
  function onLayout() { if (isActive()) { const host = rootEl(); if (host && host.children.length === 3) place(host.children[1], host.children[2], findTarget(step().target)); } }

  /**
   * Starts a tour (replacing a running one).
   * @param {Object} ctx app context @param {TourStep[]} steps @param {{label?:string, onEnd?:(how:'finished'|'closed')=>void}} [opts]
   * @returns {Promise<void>}
   */
  async function start(ctx, steps, opts) {
    if (isActive()) stop('replaced');
    Object.assign(state, { lock: null, lastLock: null, steps, index: 0, reached: 0, ctx, busy: false, onEnd: (opts && opts.onEnd) || null, lastTarget: undefined, scrolled: false, opts: opts || {} });
    const doc = root.document;
    if (doc.addEventListener) doc.addEventListener('keydown', onKey);
    if (root.addEventListener) { root.addEventListener('resize', onLayout); root.addEventListener('scroll', onLayout, true); }
    if (typeof root.setInterval === 'function') state.timer = root.setInterval(() => { tick(); }, POLL_MS);
    await enter();
  }

  /** @param {'finished'|'closed'|'replaced'} how */
  function stop(how) {
    if (!isActive()) return;
    const onEnd = state.onEnd;
    if (state.timer !== null && typeof root.clearInterval === 'function') root.clearInterval(state.timer);
    const doc = root.document;
    if (doc.removeEventListener) doc.removeEventListener('keydown', onKey);
    if (root.removeEventListener) { root.removeEventListener('resize', onLayout); root.removeEventListener('scroll', onLayout, true); }
    Object.assign(state, { steps: null, index: 0, timer: null, onEnd: null, lastTarget: null, lock: null, lastLock: null });
    const host = rootEl();
    if (host) VT.dom.clear(host);
    if (onEnd && how !== 'replaced') onEnd(how);
  }

  VT.ui.tour = { start, stop, tick, setRevealer, next: () => go(state.index + 1), isActive, current: () => (isActive() ? { index: state.index, step: step(), total: state.steps.length } : null), findTarget };
})(window);
