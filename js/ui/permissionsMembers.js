// Permissions screen, memberships part: a pointer card only. Version members and managers are managed in the "אחריות וחברים" tab of each version, system owners in the settings screen (system membership data stays in the file, unused for access).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;

  /** @param {Object} env @returns {Promise<HTMLElement>} the memberships card: text only, no editing */
  async function membersCard() {
    return h('div', { class: 'card' }, h('h3', null, 'חברויות'),
      h('p', { class: 'muted' }, 'חברי גירסה ומנהלים מנוהלים בטאב \'אחריות וחברים\' של כל גירסה. אחראי מערכת מוגדרים במסך \'הגדרות\'.'));
  }

  VT.ui.permissionsMembers = { membersCard };
})(window);
