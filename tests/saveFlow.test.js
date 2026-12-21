// Tests for js/ui/saveFlow.js: runSave drives storage.save through conflict choices, override notes, and failure messages, through the real API over a scratch data folder.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const SF = require('../js/ui/saveFlow.js');
const S = require('../js/core/session.js');
const P = require('../js/core/paths.js');
const { createDataFolder, bootstrapConfig } = require('./helpers/dataFolder.js');
const { otherClient } = require('./helpers/otherClient.js');
const { DANA, YOSI, T0, T2, T3, makeVersionDoc } = require('./helpers/fixtures.js');

const PATH = 'versions/a.json';
const TASK = 'item:itm_task0001.value';
const TEXT = 'item:itm_text0001.value';

/** A data folder holding one version; `store` acts as YOSI (the saving user), `other` as DANA (a second browser). */
async function setup() {
  const fs = createDataFolder();
  bootstrapConfig(fs);
  const other = await otherClient(fs, DANA);
  const store = await otherClient(fs, YOSI);
  fs.put(PATH, JSON.stringify(makeVersionDoc()));
  const doc = fs.peek(PATH);
  const mine = S.createSession(doc, { actor: YOSI, now: () => T2 });
  const calls = { conflicts: [], notes: [], notify: [] };
  const dialogs = {
    resolveConflicts: async () => { throw new Error('resolveConflicts not expected'); },
    askNote: async () => { throw new Error('askNote not expected'); }
  };
  const notify = (kind, message) => calls.notify.push({ kind, message });
  const run = (extra) => SF.runSave(Object.assign({ store, path: PATH, session: mine, actor: YOSI, dialogs, notify }, extra || {}));
  return { fs, store, other, mine, calls, dialogs, notify, run };
}

/** Another user (DANA) loads the file and saves one change through the API, like a second browser would. */
async function otherSaves(env, edits) {
  const theirs = S.createSession(env.fs.peek(PATH), { actor: DANA, now: () => T3 });
  edits(theirs);
  const r = await env.other.save(PATH, { base: theirs.base, dirty: theirs.dirty, actor: DANA });
  assert.strictEqual(r.status, 'saved');
}

test('a clean save writes the change, clears the session dirty state and says "saved"', async () => {
  const env = await setup();
  env.mine.patch(TASK, { data: { done: true } });
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(env.mine.isDirty(), false);
  assert.deepStrictEqual(P.getAt(env.fs.peek(PATH), TASK).data, { done: true });
  assert.deepStrictEqual(env.calls.notify.map((n) => n.kind), ['success']);
});

test('saving with nothing dirty is a no-op that does not show a success message', async () => {
  const env = await setup();
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(env.fs.writeCount, 0);
  assert.deepStrictEqual(env.calls.notify, []);
});

test('two users editing different fields: both changes survive and no dialog is opened (acceptance 1)', async () => {
  const env = await setup();
  env.mine.patch(TASK, { data: { done: true } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'release/4.2' } }));
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  const disk = env.fs.peek(PATH);
  assert.deepStrictEqual(P.getAt(disk, TASK).data, { done: true });
  assert.deepStrictEqual(P.getAt(disk, TEXT).data, { text: 'release/4.2' });
});

test('same field: the dialog gets who/when/why and both values; choosing mine with a note saves my value over theirs (acceptance 2)', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }, 'כי כך'));
  env.dialogs.resolveConflicts = async (conflicts) => {
    env.calls.conflicts.push(conflicts);
    return { [TEXT]: { choice: 'mine', note: 'אני צודק' } };
  };
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  const c = env.calls.conflicts[0][0];
  assert.strictEqual(c.path, TEXT);
  assert.deepStrictEqual(c.mine, { data: { text: 'mine' }, na: null });
  assert.deepStrictEqual(c.theirs.data, { text: 'theirs' });
  assert.deepStrictEqual(c.by, DANA);
  assert.strictEqual(c.note, 'כי כך');
  const el = P.getAt(env.fs.peek(PATH), TEXT);
  assert.deepStrictEqual(el.data, { text: 'mine' });
  assert.strictEqual(el.note, 'אני צודק');
  assert.deepStrictEqual(el.history[0].value.data, { text: 'theirs' });
});

test('choosing mine without a note when overriding another user asks for the note, then saves with it', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }));
  env.dialogs.resolveConflicts = async () => ({ [TEXT]: { choice: 'mine' } });
  env.dialogs.askNote = async (paths) => { env.calls.notes.push(paths); return { [TEXT]: 'הסבר' }; };
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  assert.deepStrictEqual(env.calls.notes, [[TEXT]]);
  assert.strictEqual(P.getAt(env.fs.peek(PATH), TEXT).note, 'הסבר');
});

test('overriding a value another user set (no conflict) asks for a note; cancelling the prompt writes nothing and keeps my edit', async () => {
  const env = await setup();
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }));
  const fresh = S.createSession(env.fs.peek(PATH), { actor: YOSI, now: () => T2 });
  fresh.patch(TEXT, { data: { text: 'mine' } });
  env.dialogs.askNote = async (paths) => { env.calls.notes.push(paths); return null; };
  const writes = env.fs.writeCount;
  const r = await SF.runSave({ store: env.store, path: PATH, session: fresh, actor: YOSI, dialogs: env.dialogs, notify: env.notify });
  assert.strictEqual(r.status, 'cancelled');
  assert.deepStrictEqual(env.calls.notes, [[TEXT]]);
  assert.strictEqual(env.fs.writeCount, writes);
  assert.strictEqual(fresh.isDirty(), true);
});

test('choosing theirs drops my edit: nothing of mine is written and the session shows their value', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }));
  env.dialogs.resolveConflicts = async () => ({ [TEXT]: { choice: 'theirs' } });
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  assert.deepStrictEqual(r.dropped, [TEXT]);
  assert.deepStrictEqual(P.getAt(env.fs.peek(PATH), TEXT).data, { text: 'theirs' });
  assert.deepStrictEqual(P.getAt(env.mine.working, TEXT).data, { text: 'theirs' });
  assert.strictEqual(env.mine.isDirty(), false);
  assert.ok(env.calls.notify.some((n) => /לא נשמרו|הושארו/.test(n.message)), 'tells the user a change was dropped');
});

test('choosing edit returns to the form: the field is reloaded with their value, other edits stay dirty, nothing is written', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  env.mine.patch(TASK, { data: { done: true } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }));
  env.dialogs.resolveConflicts = async () => ({ [TEXT]: { choice: 'edit' } });
  const writes = env.fs.writeCount;
  const r = await env.run();
  assert.strictEqual(r.status, 'edit');
  assert.deepStrictEqual(r.paths, [TEXT]);
  assert.strictEqual(env.fs.writeCount, writes);
  assert.deepStrictEqual(P.getAt(env.mine.working, TEXT).data, { text: 'theirs' });
  assert.deepStrictEqual(env.mine.dirtyPaths(), [TASK]);
});

test('cancelling the conflict dialog writes nothing and keeps every edit', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }));
  env.dialogs.resolveConflicts = async () => null;
  const writes = env.fs.writeCount;
  const r = await env.run();
  assert.strictEqual(r.status, 'cancelled');
  assert.strictEqual(env.fs.writeCount, writes);
  assert.deepStrictEqual(env.mine.dirtyPaths(), [TEXT]);
});

test('if the field changes again while the dialog is open, the user is asked again about the newer value', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs 1' } }));
  const seen = [];
  env.dialogs.resolveConflicts = async (conflicts) => {
    seen.push(conflicts[0].theirs.data.text);
    if (seen.length === 1) await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs 2' } }));
    return { [TEXT]: { choice: 'mine', note: 'n' } };
  };
  const r = await env.run();
  assert.strictEqual(r.status, 'saved');
  assert.deepStrictEqual(seen, ['theirs 1', 'theirs 2']);
  assert.deepStrictEqual(P.getAt(env.fs.peek(PATH), TEXT).data, { text: 'mine' });
});

test('a dialog that leaves a conflict without a choice is a programming error and throws instead of guessing', async () => {
  const env = await setup();
  env.mine.patch(TEXT, { data: { text: 'mine' } });
  await otherSaves(env, (s) => s.patch(TEXT, { data: { text: 'theirs' } }));
  env.dialogs.resolveConflicts = async () => ({});
  await assert.rejects(() => env.run(), /choice/);
});

test('a write failure reports a visible error, says the edits stay in the form, and keeps them dirty', async () => {
  const env = await setup();
  env.mine.patch(TASK, { data: { done: true } });
  env.fs.hooks.failWrite = () => true;
  const r = await env.run();
  assert.strictEqual(r.status, 'failed');
  assert.strictEqual(env.mine.isDirty(), true);
  assert.strictEqual(env.calls.notify.length, 1);
  assert.strictEqual(env.calls.notify[0].kind, 'error');
  assert.match(env.calls.notify[0].message, /simulated write failure/);
  assert.match(env.calls.notify[0].message, /בטופס/);
});

test('corrupt, newer-schema and missing files give distinct error messages and never write', async () => {
  const env = await setup();
  env.mine.patch(TASK, { data: { done: true } });
  const writes = env.fs.writeCount;
  env.fs.put(PATH, '{"schemaVersion":1,');
  const corrupt = await env.run();
  env.fs.put(PATH, JSON.stringify(Object.assign(makeVersionDoc(), { schemaVersion: 9 })));
  const newer = await env.run();
  env.fs.files.delete(PATH);
  const missing = await env.run();
  assert.deepStrictEqual([corrupt.status, newer.status, missing.status], ['corrupt', 'readonly', 'missing']);
  assert.strictEqual(env.fs.writeCount, writes);
  const texts = env.calls.notify.map((n) => n.message);
  assert.strictEqual(new Set(texts).size, 3);
  env.calls.notify.forEach((n) => assert.strictEqual(n.kind, 'error'));
  assert.strictEqual(env.mine.isDirty(), true);
});

test('messageFor gives a non-empty Hebrew message for every failure status', () => {
  ['failed', 'corrupt', 'readonly', 'missing'].forEach((status) => {
    assert.match(SF.messageFor({ status, error: 'boom' }), /[֐-׿]/, status);
  });
});

test('buildResolutions attaches the rev of the value the user saw, so a newer change re-raises the conflict', () => {
  const conflicts = [{ path: TEXT, theirRev: 4 }, { path: TASK, theirRev: 2 }];
  assert.deepStrictEqual(
    SF.buildResolutions(conflicts, { [TEXT]: { choice: 'mine', note: 'x' }, [TASK]: { choice: 'theirs' } }),
    { [TEXT]: { choice: 'mine', rev: 4, note: 'x' }, [TASK]: { choice: 'theirs', rev: 2, note: undefined } }
  );
});

/** A store whose save pauses after the file is written, so a test can type "during the await". */
function slowStore(store, onWritten) {
  return { save: async (path, o) => { const r = await store.save(path, o); await onWritten(); return r; } };
}

test('an edit typed while the save is in flight stays in the session as dirty on top of the saved doc', async () => {
  const env = await setup();
  env.mine.set(TASK, { value: 'sent' }, '');
  const store = slowStore(env.store, async () => { env.mine.set(TEXT, { value: 'typed late' }, ''); });
  const out = await env.run({ store });
  assert.strictEqual(out.status, 'saved');
  assert.deepStrictEqual(env.mine.dirtyPaths(), [TEXT]);
  assert.strictEqual(P.getAt(env.mine.working, TEXT).value, 'typed late');
  assert.strictEqual(P.getAt(env.mine.base, TASK).value, 'sent');
  // the late edit saves cleanly afterwards (no self-conflict) and reaches the file
  const again = await env.run();
  assert.strictEqual(again.status, 'saved');
  assert.strictEqual(P.getAt(env.fs.peek(PATH), TEXT).value, 'typed late');
  assert.strictEqual(env.mine.isDirty(), false);
});

test('a second edit to a field that was being saved is kept over the saved value', async () => {
  const env = await setup();
  env.mine.set(TASK, { value: 'first' }, '');
  const store = slowStore(env.store, async () => { env.mine.set(TASK, { value: 'second' }, ''); });
  await env.run({ store });
  assert.deepStrictEqual(env.mine.dirtyPaths(), [TASK]);
  assert.strictEqual(P.getAt(env.mine.working, TASK).value, 'second');
  assert.strictEqual(P.getAt(env.mine.base, TASK).value, 'first');
  await env.run();
  assert.strictEqual(P.getAt(env.fs.peek(PATH), TASK).value, 'second');
});

test('with no edit during the save, accept still clears everything', async () => {
  const env = await setup();
  env.mine.set(TASK, { value: 'x' }, '');
  await env.run();
  assert.strictEqual(env.mine.isDirty(), false);
});
