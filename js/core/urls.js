// The single http/https guard for every user-supplied link (list links, link fields, embedded screens, linked screens).
(function (root) {
  'use strict';

  /**
   * True only for an absolute http: or https: URL with a host and no username/password ("https://trusted.com@evil.com" would show a false host). Anything else (javascript:, file:, data:, relative, malformed) is false.
   * @param {*} u candidate (surrounding spaces are ignored)
   * @returns {boolean}
   */
  function isWebUrl(u) {
    if (typeof u !== 'string') return false;
    const t = u.trim();
    if (!/^https?:\/\/[^\s]+$/i.test(t)) return false;
    const authority = /^https?:\/\/([^/?#]*)/i.exec(t)[1];
    if (authority.indexOf('@') !== -1) return false;
    if (typeof URL !== 'function') return true;
    try {
      const parsed = new URL(t);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname !== '' && parsed.username === '' && parsed.password === '';
    } catch (e) {
      return false;
    }
  }

  /** @param {*} u candidate @returns {string|null} the trimmed url when isWebUrl, else null */
  function webUrl(u) {
    return isWebUrl(u) ? u.trim() : null;
  }

  const api = { isWebUrl, webUrl };
  const VT = (root.VT = root.VT || {});
  VT.urls = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
