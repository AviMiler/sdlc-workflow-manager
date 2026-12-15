// View registry for the tab router (VT.ui.registerView), tracking of editing sessions with unsaved changes (beforeunload / leave guard), and pure route <-> URL hash conversion (#/<view>?k=v).
(function (root) {
  'use strict';

  /**
   * View renderer: builds the view inside `container`. May return a cleanup function (called when the user navigates away).
   * @callback ViewRender
   * @param {HTMLElement} container
   * @param {Object} ctx app context (VT.ui.app.ctx): store, user, settings, usersDoc, nav, toast...
   * @param {Object} params navigation parameters, e.g. {templateId}
   * @returns {void|function():void}
   */

  /** @returns {{registerView:Function,getView:Function,viewNames:Function,trackSession:Function,untrackSession:Function,hasUnsaved:Function,unsavedSessions:Function}} */
  function createRouter() {
    const views = {};
    const sessions = [];
    const savers = new Map(); // session -> save function (optional: lets the leave dialog offer "שמירה ומעבר")

    /** @param {string} name view id (e.g. 'dashboard') @param {ViewRender} render replaces any earlier registration of the same name */
    function registerView(name, render) {
      if (!name || typeof name !== 'string') throw new Error('registerView: name is required');
      if (typeof render !== 'function') throw new Error('registerView: render must be a function');
      views[name] = render;
    }

    /** @param {string} name @returns {ViewRender|null} */
    function getView(name) {
      return Object.prototype.hasOwnProperty.call(views, name) ? views[name] : null;
    }

    /** @param {{isDirty:()=>boolean}} session add to the leave guard @param {()=>(void|Promise<void>)} [save] the owner's save for this session (the leave dialog's "שמירה ומעבר") */
    function trackSession(session, save) {
      if (!session || typeof session.isDirty !== 'function') throw new Error('trackSession: session must have isDirty()');
      if (save !== undefined && typeof save !== 'function') throw new Error('trackSession: save must be a function');
      if (sessions.indexOf(session) === -1) sessions.push(session);
      if (save) savers.set(session, save);
    }

    /** @param {Object} session */
    function untrackSession(session) {
      const i = sessions.indexOf(session);
      if (i !== -1) sessions.splice(i, 1);
      savers.delete(session);
    }

    /** @returns {Object[]} tracked sessions that currently have unsaved edits */
    function unsavedSessions() {
      return sessions.filter((s) => s.isDirty());
    }

    /** @returns {boolean} true when every session with unsaved edits has a save function (so "שמירה ומעבר" can be offered) */
    function canSaveUnsaved() {
      const dirty = unsavedSessions();
      return dirty.length > 0 && dirty.every((s) => savers.has(s));
    }

    /**
     * Runs the save of every session with unsaved edits, one after the other. A failed or refused save (conflict, validation) leaves its session dirty and stops the run.
     * @returns {Promise<boolean>} true only when nothing is left unsaved afterwards
     */
    async function saveUnsaved() {
      for (const s of unsavedSessions()) {
        const save = savers.get(s);
        if (!save) return false;
        await save();
        if (s.isDirty()) return false;
      }
      return !unsavedSessions().length;
    }

    return {
      registerView, getView, viewNames: () => Object.keys(views),
      trackSession, untrackSession, unsavedSessions, hasUnsaved: () => unsavedSessions().length > 0, canSaveUnsaved, saveUnsaved
    };
  }

  const VIEW_NAME = /^[A-Za-z][A-Za-z0-9]*$/;

  /**
   * Route -> URL hash, "#/<view>?k=v&...". Values are URL-encoded; `true` is written as 1; undefined, null and false params are left out.
   * @param {string} name view id @param {Object<string,string|boolean>} [params] @returns {string}
   */
  function formatHash(name, params) {
    if (!VIEW_NAME.test(String(name))) throw new Error('formatHash: bad view name');
    const p = params || {};
    const pairs = Object.keys(p).filter((k) => p[k] !== undefined && p[k] !== null && p[k] !== false)
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(p[k] === true ? '1' : String(p[k])));
    return '#/' + name + (pairs.length ? '?' + pairs.join('&') : '');
  }

  /**
   * URL hash -> route (inverse of formatHash). `archived` comes back as boolean true; every other value is a string.
   * @param {string} hash e.g. location.hash @returns {{name:string, params:Object}|null} null for an empty or malformed hash
   */
  function parseHash(hash) {
    if (typeof hash !== 'string' || hash.charAt(0) !== '#' || hash.charAt(1) !== '/') return null;
    const body = hash.slice(2);
    const q = body.indexOf('?');
    const name = q === -1 ? body : body.slice(0, q);
    if (!VIEW_NAME.test(name)) return null;
    const params = {};
    const query = q === -1 ? '' : body.slice(q + 1);
    if (query === '') return { name, params };
    for (const pair of query.split('&')) {
      const eq = pair.indexOf('=');
      if (eq < 1) return null;
      let key; let val;
      try { key = decodeURIComponent(pair.slice(0, eq)); val = decodeURIComponent(pair.slice(eq + 1)); } catch (e) { return null; }
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return null;
      if (key === 'archived') { if (val !== '1') return null; params.archived = true; } else params[key] = val;
    }
    return { name, params };
  }

  /**
   * Props for an <a> that is a real link to a route (QA 43): `href` is the route hash, so Ctrl/Shift/middle click and "open in new tab" use the browser; a plain left click is intercepted and runs `open` (same as before).
   * @param {string} name view id @param {Object} [params] route params @param {()=>void} open called on a plain click @returns {{href:string, onClick:(e:Object)=>void}}
   */
  function linkProps(name, params, open) {
    return {
      href: formatHash(name, params),
      onClick: (e) => {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || (typeof e.button === 'number' && e.button !== 0)) return;
        e.preventDefault();
        open();
      }
    };
  }

  const router = createRouter();
  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.router = router;
  VT.ui.registerView = router.registerView;
  VT.ui.routeHash = { formatHash, parseHash, linkProps };
  if (typeof module !== 'undefined' && module.exports) module.exports = { createRouter, router, formatHash, parseHash, linkProps };
})(typeof window !== 'undefined' ? window : globalThis);
