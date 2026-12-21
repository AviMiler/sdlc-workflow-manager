// Prefixed random identifiers (stg_, itm_, tpl_, ver_, usr_, prd_, opt_, ent_, row_, col_, scr_, lst_ for side lists, rol_, req_, tag_, and the component library's cmp_ / blk_ / sts_ / env_ / rec_ / fld_; sec_ is kept for ids already issued) and the 4-char file-name suffix.
(function (root) {
  'use strict';

  const PREFIXES = ['stg', 'itm', 'tpl', 'ver', 'usr', 'prd', 'opt', 'ent', 'row', 'col', 'scr', 'lst', 'rol', 'req', 'tag', 'cmp', 'sec', 'sts', 'env', 'rec', 'fld', 'blk'];
  const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

  /** @param {number} n @param {() => number} rng @returns {string} n random base36 chars */
  function randomChars(n, rng) {
    let out = '';
    for (let i = 0; i < n; i++) out += ALPHABET[Math.floor(rng() * 36) % 36];
    return out;
  }

  /**
   * New identifier "<prefix>_<8 base36 chars>". Ids are never reused or changed.
   * @param {string} prefix one of PREFIXES
   * @param {() => number} [rng] random source in [0,1), injectable for tests
   * @returns {string}
   */
  function newId(prefix, rng) {
    if (PREFIXES.indexOf(prefix) === -1) throw new Error('Unknown id prefix: ' + prefix);
    return prefix + '_' + randomChars(8, rng || Math.random);
  }

  /** @param {*} value @param {string} [prefix] @returns {boolean} true if value looks like an id (optionally of that prefix) */
  function isId(value, prefix) {
    if (typeof value !== 'string') return false;
    const m = /^([a-z]{3})_[a-z0-9]{8}$/.exec(value);
    return !!m && (!prefix || m[1] === prefix);
  }

  /** @param {() => number} [rng] @returns {string} 4 random base36 chars (version file name suffix) */
  function rand4(rng) {
    return randomChars(4, rng || Math.random);
  }

  const api = { PREFIXES, newId, isId, rand4 };
  const VT = (root.VT = root.VT || {});
  VT.ids = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
