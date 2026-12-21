// js/model/mcpAdmin.js (SPEC 5.16): the tool policy read from config/mcp-admin.json, the explanation rule, request states with the 24-hour expiry, the rail count, the decision a person sends, and the dashboard's grouping and filters.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const M = require('../js/model/mcpAdmin.js');

const T0 = '2026-12-21T08:00:00.000Z';
const el = (content, rev) => Object.assign({ rev: rev || 1, by: { id: 'usr_dana0001', name: 'דנה' }, at: T0, note: '', history: [] }, content);
const req = (status, createdAt, extra) => el(Object.assign({ tool: 'add_tag', label: 'הוספת תגית', explanation: 'x', args: { a: 1 }, argsKey: '{"a":1}', createdAt: createdAt || T0, status }, extra || {}));
const later = (h) => new Date(Date.parse(T0) + h * 3600000).toISOString();

test('policyOf: no file or no entry = on and no approval; off only for enabled false, approval only for approval true', () => {
  assert.deepStrictEqual(M.policyOf(null, 'add_tag'), { enabled: true, approval: false, explanation: '', rev: null });
  const doc = { schemaVersion: 1, tools: { add_tag: el({ enabled: false, approval: true, explanation: 'מסביר' }, 3) } };
  assert.deepStrictEqual(M.policyOf(doc, 'add_tag'), { enabled: false, approval: true, explanation: 'מסביר', rev: 3 });
  assert.deepStrictEqual(M.policyOf(doc, 'whoami'), { enabled: true, approval: false, explanation: '', rev: null });
  assert.strictEqual(M.policyOf(doc, 'constructor').enabled, true, 'prototype names are not entries');
});

test('entryProblem: approval needs a non-blank explanation; the explanation is capped at 2000', () => {
  assert.strictEqual(M.entryProblem({ enabled: true, approval: false, explanation: '' }), null);
  assert.ok(M.entryProblem({ enabled: true, approval: true, explanation: '  ' }));
  assert.strictEqual(M.entryProblem({ enabled: true, approval: true, explanation: 'הסבר' }), null);
  assert.ok(M.entryProblem({ enabled: true, approval: false, explanation: 'x'.repeat(2001) }));
});

test('stateOf: pending and approved expire 24 hours after creation; closed states never change', () => {
  assert.strictEqual(M.stateOf({ createdAt: T0, status: 'pending' }, later(23.99)), 'pending');
  assert.strictEqual(M.stateOf({ createdAt: T0, status: 'pending' }, later(24)), 'expired');
  assert.strictEqual(M.stateOf({ createdAt: T0, status: 'approved' }, later(24)), 'expired');
  assert.strictEqual(M.stateOf({ createdAt: T0, status: 'used' }, later(48)), 'used');
  assert.strictEqual(M.stateOf({ createdAt: 'garbage', status: 'pending' }, T0), 'expired');
  assert.strictEqual(M.expiresAt({ createdAt: T0 }), later(24));
});

test('requestList is newest first; openRequests keeps pending/approved unexpired; pendingCount counts only pending', () => {
  const doc = { schemaVersion: 1, requests: {
    apr_aaaaaaaa: req('pending', later(-30)), apr_bbbbbbbb: req('pending', later(1)), apr_cccccccc: req('approved', later(2)), apr_dddddddd: req('used', later(3))
  } };
  assert.deepStrictEqual(M.requestList(doc, 'u').map((r) => r.id), ['apr_dddddddd', 'apr_cccccccc', 'apr_bbbbbbbb', 'apr_aaaaaaaa']);
  assert.deepStrictEqual(M.openRequests(doc, 'u', later(4)).map((r) => r.id), ['apr_cccccccc', 'apr_bbbbbbbb']);
  assert.strictEqual(M.pendingCount(doc, later(4)), 1);
  assert.strictEqual(M.pendingCount(null, T0), 0);
});

test('decision changes only the status (and on a rejection an optional reason, capped at 500), on the stored rev', () => {
  const r = M.requestList({ requests: { apr_aaaaaaaa: req('pending') } }, 'u')[0];
  const ok = M.decision(r, 'approved');
  assert.deepStrictEqual(Object.keys(ok), ['mcpRequest:apr_aaaaaaaa']);
  assert.strictEqual(ok['mcpRequest:apr_aaaaaaaa'].baseRev, 1);
  assert.deepStrictEqual(ok['mcpRequest:apr_aaaaaaaa'].newContent, Object.assign({}, r.content, { status: 'approved' }));
  const no = M.decision(r, 'rejected', 'y'.repeat(600))['mcpRequest:apr_aaaaaaaa'].newContent;
  assert.strictEqual(no.status, 'rejected');
  assert.strictEqual(no.reason.length, 500);
  assert.strictEqual('reason' in M.decision(r, 'rejected', '')['mcpRequest:apr_aaaaaaaa'].newContent, false, 'an empty reason is left out');
});

test('groupTools keeps catalog order, drops empty groups, searches Hebrew and English names and filters write tools', () => {
  const cat = { categories: ['א', 'ב', 'ג'], tools: [
    { name: 'whoami', category: 'א', label: 'מי אני', write: false }, { name: 'add_tag', category: 'ב', label: 'הוספת תגית', write: true },
    { name: 'list_tags', category: 'ב', label: 'רשימת תגיות', write: false }
  ] };
  assert.deepStrictEqual(M.groupTools(cat, {}).map((g) => g.category), ['א', 'ב']);
  assert.deepStrictEqual(M.groupTools(cat, { text: 'תגית' }).map((g) => g.tools.map((t) => t.name)), [['add_tag']]);
  assert.deepStrictEqual(M.groupTools(cat, { text: 'WHO' }).map((g) => g.tools.map((t) => t.name)), [['whoami']]);
  assert.deepStrictEqual(M.groupTools(cat, { writeOnly: true }).map((g) => g.tools.map((t) => t.name)), [['add_tag']]);
});
