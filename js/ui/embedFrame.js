// Embedded screens (VT.ui.embedFrame): a sandboxed iframe with full-screen and "open in new window", used by the linked-screens panel (screensPanel.js).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const U = root.VT.urls;

  const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
  const HINT = 'אם המסך ריק, ייתכן שהאתר חוסם הטמעה — פתחו בחלון חדש';

  /** Frames currently in full screen or overlay: while any is open the form must not rebuild itself (the page would reload). */
  const activeFrames = new Set();

  /** @returns {boolean} true while an embedded screen is shown full-screen (real or overlay) */
  const isActive = () => activeFrames.size > 0;

  /** Ends every open full-screen / overlay (the form is being rebuilt or left, so no frame may keep the key listeners or block the auto-refresh). */
  function closeAll() {
    Array.from(activeFrames).forEach((f) => f.destroy());
  }

  /** @param {string} url @returns {string} the host part of a web url, for the frame header ('' when it is not one) */
  function hostOf(url) {
    const t = String(url || '').trim();
    if (typeof URL === 'function') {
      try { return new URL(t).host; } catch (e) { return ''; }
    }
    const m = /^https?:\/\/([^/?#\s]+)/i.exec(t);
    return m ? m[1] : '';
  }

  /**
   * @typedef {Object} FrameOptions
   * @property {string} url address to show (anything that is not http/https is refused, never loaded)
   * @property {string} title shown in the header and as the iframe title
   */

  /**
   * Builds the frame (it fills the available space): header (title, host, full-screen, open in a new window), the sandboxed iframe, and a hint about sites that refuse embedding.
   * Full screen never moves the iframe in the DOM (that would reload it): the wrapper itself goes full screen, or gets the `is-overlay` class.
   * @param {FrameOptions} o
   * @returns {{el:HTMLElement, setUrl:(url:string)=>void, destroy:()=>void}}
   */
  function frame(o) {
    const doc = () => root.document;
    let url = String(o.url || '').trim();
    let mode = null; // 'fullscreen' | 'overlay' | null

    const wrapper = h('div', { class: 'embed-frame' });
    const host = h('span', { class: 'embed-host ltr' });
    const full = h('button', { type: 'button', class: 'btn btn-primary embed-full', onClick: () => enter() }, 'מסך מלא');
    const close = h('button', { type: 'button', class: 'btn btn-command embed-close', onClick: () => exit() }, 'סגירה');
    close.hidden = true;
    const open = h('a', { class: 'btn btn-command embed-open', target: '_blank', rel: 'noopener noreferrer' }, 'פתיחה בחלון חדש ↗');
    const head = h('div', { class: 'embed-head' }, h('span', { class: 'embed-title' }, o.title || ''), host, h('span', { class: 'embed-actions' }, full, close, open));
    const body = h('div', { class: 'embed-body' });
    const hint = h('div', { class: 'embed-hint muted' }, HINT);
    wrapper.appendChild(head);
    wrapper.appendChild(body);
    wrapper.appendChild(hint);

    function paintClass() {
      wrapper.className = 'embed-frame' + (mode === 'overlay' ? ' is-overlay' : '') + (mode === 'fullscreen' ? ' is-fullscreen' : '');
      close.hidden = mode === null;
    }

    function paintBody() {
      const ok = U.isWebUrl(url);
      host.textContent = ok ? hostOf(url) : '';
      full.disabled = !ok;
      open.hidden = !ok;
      if (ok) open.setAttribute('href', url); else open.removeAttribute('href');
      hint.hidden = !ok;
      let content;
      if (ok) {
        const props = { class: 'embed-iframe', title: o.title || 'מסך מוטמע', sandbox: SANDBOX, referrerpolicy: 'no-referrer', loading: 'lazy' };
        props.src = url; // last: every restriction is in place before the page starts loading
        content = h('iframe', props);
      } else if (url === '') content = h('div', { class: 'embed-empty muted' }, 'לא הוגדרה כתובת');
      else content = h('div', { class: 'embed-empty muted' }, 'כתובת לא חוקית — מוצגות רק כתובות http/https');
      root.VT.dom.mount(body, content);
    }

    function onKey(e) {
      if (e && e.key === 'Escape') exit();
    }

    function onFullscreenChange() {
      if (mode === 'fullscreen' && doc().fullscreenElement !== wrapper) exit();
    }

    function openOverlay() {
      mode = 'overlay';
      activeFrames.add(api);
      doc().addEventListener('keydown', onKey);
      paintClass();
    }

    function enter() {
      if (!U.isWebUrl(url) || mode !== null) return;
      if (typeof wrapper.requestFullscreen !== 'function') { openOverlay(); return; }
      mode = 'fullscreen';
      activeFrames.add(api);
      doc().addEventListener('fullscreenchange', onFullscreenChange);
      paintClass();
      let pending;
      try { pending = wrapper.requestFullscreen(); } catch (e) { pending = Promise.reject(e); }
      Promise.resolve(pending).then(() => {
        // closed before the browser granted it: do not stay stuck in full screen with nothing listening
        if (mode !== 'fullscreen' && doc().fullscreenElement === wrapper && typeof doc().exitFullscreen === 'function') Promise.resolve(doc().exitFullscreen()).catch(() => {});
      }, () => {
        if (mode !== 'fullscreen') return; // refused after the user already closed the frame: nothing to fall back to
        leave();
        openOverlay();
      });
    }

    /** Clears the current mode and its listeners without touching the browser's full-screen state. */
    function leave() {
      doc().removeEventListener('keydown', onKey);
      doc().removeEventListener('fullscreenchange', onFullscreenChange);
      mode = null;
      activeFrames.delete(api);
      paintClass();
    }

    function exit() {
      if (mode === null) return;
      const wasFullscreen = mode === 'fullscreen';
      leave();
      if (wasFullscreen && doc().fullscreenElement === wrapper && typeof doc().exitFullscreen === 'function') {
        Promise.resolve(doc().exitFullscreen()).catch(() => {});
      }
    }

    const api = {
      el: wrapper,
      setUrl(next) { url = String(next || '').trim(); paintBody(); },
      destroy() { exit(); }
    };
    paintBody();
    paintClass();
    return api;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.embedFrame = { frame, isActive, closeAll, SANDBOX };
})(window);
