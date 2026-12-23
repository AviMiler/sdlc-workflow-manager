// Floating listbox placement (js/ui/floatingList.js): an open list is placed again when an ancestor's animation or transition ends (a dialog that is still popping in when its first field is focused).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const H = require('./helpers/uiHarness.js');

test('floatingList: placed again when an ancestor finishes animating, not for other elements, and not after stop()', async () => {
  const app = await H.boot();
  const doc = app.doc;
  const dialog = doc.createElement('div');
  const anchor = doc.createElement('div');
  dialog.appendChild(anchor);
  let top = 100;
  anchor.getBoundingClientRect = () => ({ top, bottom: top + 40, left: 10, width: 200 });
  const list = doc.createElement('div');
  app.win.innerHeight = 600;
  const float = app.VT.ui.floatingList.attach(anchor, list);
  const end = (target, type) => (doc.listeners[type] || []).slice().forEach((fn) => fn({ target }));
  float.start();
  assert.strictEqual(list.style.top, '144px');
  top = 200;
  end(doc.createElement('div'), 'animationend');
  assert.strictEqual(list.style.top, '144px', 'an unrelated element');
  end(dialog, 'animationend');
  assert.strictEqual(list.style.top, '244px');
  top = 300;
  end(dialog, 'transitionend');
  assert.strictEqual(list.style.top, '344px');
  float.stop();
  top = 100;
  end(dialog, 'animationend');
  assert.strictEqual(list.style.top, '344px');
});
