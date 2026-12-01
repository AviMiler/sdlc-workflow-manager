// Tests for js/core/urls.js: the single http/https guard for every user-supplied link.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const urls = require('../js/core/urls.js');

test('isWebUrl accepts http and https urls, any case, with surrounding spaces', () => {
  assert.strictEqual(urls.isWebUrl('http://a'), true);
  assert.strictEqual(urls.isWebUrl('HTTPS://x.y/p?q=1#z'), true);
  assert.strictEqual(urls.isWebUrl('  https://example.com/app  '), true);
});

test('isWebUrl rejects script, file, data and malformed urls', () => {
  ['javascript:alert(1)', 'JavaScript:alert(1)', 'file:///C:/x', 'data:text/html,hi', 'vbscript:x', 'http://', 'https://a b',
    '//host/path', 'M:\\x', '', '   ', null, undefined, 42, {}].forEach((u) => {
    assert.strictEqual(urls.isWebUrl(u), false, String(u));
  });
});

test('isWebUrl still guards when the URL class is unavailable (bare vm)', () => {
  const saved = globalThis.URL;
  globalThis.URL = undefined;
  try {
    assert.strictEqual(urls.isWebUrl('https://a.b'), true);
    assert.strictEqual(urls.isWebUrl('javascript:alert(1)'), false);
    assert.strictEqual(urls.isWebUrl('file:///x'), false);
  } finally { globalThis.URL = saved; }
});

test('webUrl returns the trimmed url, or null when it is not a web url', () => {
  assert.strictEqual(urls.webUrl('  https://a.b/c '), 'https://a.b/c');
  assert.strictEqual(urls.webUrl('javascript:alert(1)'), null);
  assert.strictEqual(urls.webUrl(null), null);
});

test('isWebUrl rejects urls carrying a username or password (the shown host would not be the real one)', () => {
  ['https://trusted.com@evil.com/', 'http://user:pw@a.b', 'https://a.b\@evil.com/'].forEach((u) => assert.strictEqual(urls.isWebUrl(u), false, u));
  assert.strictEqual(urls.isWebUrl('https://a.b/p?email=x@y.z'), true, 'an @ after the host is fine');
});

test('the credentials rule also holds when the URL class is unavailable', () => {
  const saved = globalThis.URL;
  globalThis.URL = undefined;
  try {
    assert.strictEqual(urls.isWebUrl('https://trusted.com@evil.com/'), false);
    assert.strictEqual(urls.isWebUrl('https://a.b/p?email=x@y.z'), true);
  } finally { globalThis.URL = saved; }
});
