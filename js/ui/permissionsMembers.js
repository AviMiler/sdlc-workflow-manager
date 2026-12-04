// Permissions screen, memberships part: a pointer card only. The version team and managers are managed in the "צוות" tab of each version, system owners in the settings screen (system membership data stays in the file, unused for access).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;

  /** @param {Object} env @returns {Promise<HTMLElement>} the memberships card: text only, no editing */
  async function membersCard() {
    return h('div', { class: 'card' }, h('h3', null, 'חברויות'),
      h('p', { class: 'muted' }, 'צוות הגירסה והמנהלים מנוהלים בטאב \'צוות\' של כל גירסה. אחראי מערכת מוגדרים במסך \'הגדרות\'.'));
  }

  VT.ui.permissionsMembers = { membersCard };
})(window);
