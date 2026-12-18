// Server-mode detection and its start-up screen: a page served over http(s) reads vt-server.json from its own web host and checks <api>/api/health; file:// (or no vt-server.json) = folder mode, no probe. The "השרת לא זמין" screen when the web host names an API that does not answer.
(function (root) {
  'use strict';

  /** Served by VersionTracker.Web next to tracker.html: {api:"http://127.0.0.1:5080"}. */
  const CONFIG_PATH = 'vt-server.json';
  /** How long the health check may take before the API counts as not answering. */
  const TIMEOUT_MS = 5000;

  /** @param {*} e @returns {string} */
  const messageOf = (e) => (e && e.message ? e.message : String(e));

  /**
   * Decides the mode the page runs in.
   * @param {{location?:{protocol?:string}, fetch?:Function, AbortController?:Function, setTimeout?:Function, clearTimeout?:Function}} win the browser window
   * @returns {Promise<{mode:'folder'} | {mode:'server', api:string, version:string} | {mode:'unavailable', api:string, error:string}>}
   *   folder: not served over http(s), no fetch, or no vt-server.json (not the app's web host); unavailable: the web host names an API that does not answer as the server
   */
  async function detect(win) {
    const protocol = win.location ? win.location.protocol : '';
    if ((protocol !== 'http:' && protocol !== 'https:') || typeof win.fetch !== 'function') return { mode: 'folder' };
    let cfgText;
    try {
      const res = await win.fetch(CONFIG_PATH, { cache: 'no-store' });
      if (!res.ok) return { mode: 'folder' };
      cfgText = await res.text();
    } catch (e) {
      return { mode: 'folder' };
    }
    let api = '';
    try { const cfg = JSON.parse(cfgText); api = cfg && typeof cfg.api === 'string' ? cfg.api.replace(/\/+$/, '') : ''; } catch (e) { api = ''; }
    if (!/^https?:\/\/[^/?#]+$/.test(api)) return { mode: 'unavailable', api, error: CONFIG_PATH + ' does not name a valid API address' };

    const ctrl = typeof win.AbortController === 'function' ? new win.AbortController() : null;
    const timer = ctrl && typeof win.setTimeout === 'function' ? win.setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
    let res;
    let body = null;
    try {
      res = await win.fetch(api + '/api/health', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      try { body = JSON.parse(await res.text()); } catch (e) { body = null; }
    } catch (e) {
      return { mode: 'unavailable', api, error: messageOf(e) };
    } finally {
      if (timer !== null && typeof win.clearTimeout === 'function') win.clearTimeout(timer);
    }
    if (res.ok && body && body.ok === true && body.mode === 'server') return { mode: 'server', api, version: String(body.version || '') };
    return { mode: 'unavailable', api, error: 'HTTP ' + res.status + (body ? '' : ' (not the Version Tracker server)') };
  }

  /**
   * The only screen when the web host's API does not answer: never the folder picker.
   * @param {HTMLElement} container @param {{api:string, error:string}} info @param {()=>void} onRetry @returns {void}
   */
  function renderUnavailable(container, info, onRetry) {
    const h = root.VT.dom.h;
    root.VT.dom.mount(container, h('div', { class: 'banner banner-error', role: 'alert' },
      h('p', null, h('strong', null, 'השרת לא זמין')),
      h('p', null, 'הדף נפתח מהאתר המקומי, אבל שרת הנתונים לא ענה. ודאו ששרת הנתונים פועל (סקריפט ההפעלה server/start-local.ps1) ונסו שוב.'),
      h('div', { class: 'ltr' }, info.api || CONFIG_PATH),
      info.error ? h('div', { class: 'ltr muted' }, info.error) : null),
    h('button', { type: 'button', class: 'btn btn-primary', onClick: onRetry }, 'נסו שוב'));
  }

  const api = { detect, renderUnavailable, CONFIG_PATH, TIMEOUT_MS };
  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.serverMode = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
