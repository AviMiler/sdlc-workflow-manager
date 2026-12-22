// Server detection and the start-up screens without a server: a page served over http(s) reads vt-server.json from its own web host and checks <api>/api/health; a page opened any other way (file://, or a host without vt-server.json) gets the "הכלי עובד דרך השרת בלבד" screen and sends no request to an API; "השרת לא זמין" when the web host names an API that does not answer.
(function (root) {
  'use strict';

  /** Served by VersionTracker.Web next to tracker.html: {api:"http://127.0.0.1:5080"}. */
  const CONFIG_PATH = 'vt-server.json';
  /** How long the health check may take before the API counts as not answering. */
  const TIMEOUT_MS = 5000;

  /** @param {*} e @returns {string} */
  const messageOf = (e) => (e && e.message ? e.message : String(e));

  /**
   * Finds the data server the page works against (the only way the tool runs).
   * @param {{location?:{protocol?:string}, fetch?:Function, AbortController?:Function, setTimeout?:Function, clearTimeout?:Function}} win the browser window
   * @returns {Promise<{mode:'server', api:string, version:string} | {mode:'no-server'} | {mode:'unavailable', api:string, error:string}>}
   *   no-server: not served over http(s), no fetch, or no vt-server.json (not the app's web host): nothing is asked of an API; unavailable: the web host names an API that does not answer as the server
   */
  async function detect(win) {
    const protocol = win.location ? win.location.protocol : '';
    if ((protocol !== 'http:' && protocol !== 'https:') || typeof win.fetch !== 'function') return { mode: 'no-server' };
    let cfgText;
    try {
      const res = await win.fetch(CONFIG_PATH, { cache: 'no-store' });
      if (!res.ok) return { mode: 'no-server' };
      cfgText = await res.text();
    } catch (e) {
      return { mode: 'no-server' };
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
   * The only screen when the page was not opened from the app's web host (e.g. tracker.html straight from the folder): how to start the server. No button.
   * @param {HTMLElement} container @returns {void}
   */
  function renderNoServer(container) {
    const h = root.VT.dom.h;
    root.VT.dom.mount(container, h('div', { class: 'banner banner-error', role: 'alert' },
      h('p', null, h('strong', null, 'הכלי עובד דרך השרת בלבד')),
      h('p', null, 'הפעילו את server/start-local.ps1 ופתחו את הכתובת של האתר המקומי (למשל http://localhost:5081). פתיחת tracker.html ישירות מהתיקייה אינה נתמכת עוד.')));
  }

  /**
   * The only screen when the web host's API does not answer.
   * @param {HTMLElement} container @param {{api:string, error:string}} info @param {()=>void} onRetry @returns {void}
   */
  function renderUnavailable(container, info, onRetry) {
    const h = root.VT.dom.h;
    root.VT.dom.mount(container, h('div', { class: 'banner banner-error', role: 'alert' },
      h('p', null, h('strong', null, 'השרת לא זמין')),
      h('p', null, 'הדף נפתח מהאתר המקומי, אבל שרת הנתונים לא ענה. ודאו ששרת הנתונים פועל (סקריפט ההפעלה server/start-local.ps1) ונסו שוב.'),
      h('div', { class: 'ltr' }, info.api || CONFIG_PATH),
      info.error ? h('div', { class: 'muted' }, root.VT.format.errorText(info.error)) : null),
    h('button', { type: 'button', class: 'btn btn-primary', onClick: onRetry }, 'נסו שוב'));
  }

  const api = { detect, renderNoServer, renderUnavailable, CONFIG_PATH, TIMEOUT_MS };
  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.serverMode = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
