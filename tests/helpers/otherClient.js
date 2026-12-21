// Test-only: another browser (another user) acting through the test API: makes sure the user has a record in config/users.json (written straight to the data folder) and returns a store that acts as that user; newWorld = a fresh data folder with such users.
'use strict';
const E = require('../../js/core/elements.js');
const NET = require('./serverFetch.js');
const { createDataFolder, bootstrapConfig } = require('./dataFolder.js');

/** A valid national id (check digit ok) for users added by this helper; the UI checks uniqueness, the API does not. */
const NATIONAL_ID = '000000018';

/**
 * @param {import('./dataFolder.js').DataFolder} mem the world @param {{id:string, name:string}} actor
 * @param {{status?:string}} [o] status: written into a NEW record (e.g. 'active'); an existing record is left as it is
 * @returns {Promise<Object>} an httpStore whose calls carry X-VT-User = actor.id
 */
async function otherClient(mem, actor, o) {
  const doc = mem.peek('config/users.json');
  doc.users = doc.users || {};
  if (!doc.users[actor.id]) {
    const content = { name: actor.name, nationalId: NATIONAL_ID, hidden: false };
    if (doc.schemaVersion >= 2) content.positions = []; else content.roles = [];
    if (o && o.status) content.status = o.status;
    doc.users[actor.id] = E.newElement(content, actor, new Date().toISOString());
    mem.put('config/users.json', JSON.stringify(doc, null, 2));
  }
  return NET.createServerStore(mem, actor.id);
}

/**
 * A fresh data folder (config files as the server creates them at start-up) with every given user registered, and a store acting as the first.
 * @param {...{id:string, name:string}} actors at least one
 * @returns {Promise<{fs:import('./dataFolder.js').DataFolder, store:Object}>}
 */
async function newWorld(...actors) {
  const fs = createDataFolder();
  bootstrapConfig(fs);
  for (const a of actors.slice(1)) await otherClient(fs, a);
  return { fs, store: await otherClient(fs, actors[0]) };
}

module.exports = { otherClient, newWorld };
