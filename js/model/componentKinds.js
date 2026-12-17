// Component kind registry (component library, SPEC 5.13): the kinds a library component can be. A kind is code (its editor, its panel in the team notebook); a component is data (one file per component). "plan" (תוכנית עלייה) and "form" (מידע כללי) are built; "tfs" comes later.
(function (root) {
  'use strict';

  /**
   * @typedef {{id:string, label:string, description:string, icon:string}} ComponentKind
   * label = the Hebrew name of the kind; description = one line for the "new component" picker; icon = a css/shell.css icon name
   */

  /** @type {ComponentKind[]} the kinds that can be created and shown, in picker order */
  const KINDS = [
    { id: 'plan', label: 'תוכנית עלייה', description: 'חלקים עם רשומות ממוספרות לפי סדר הביצוע, אחראי וסטטוס לכל סביבה.', icon: 'flow' },
    { id: 'form', label: 'מידע כללי', description: 'כרטיס מידע לגירסה: מטרה, תאריכים ואחראים, קישורים, הערות וסיכונים, ושדות נוספים לבחירתכם.', icon: 'info' }
  ];
  const BY_ID = {};
  KINDS.forEach((k) => { BY_ID[k.id] = k; });

  /** @param {*} kind @returns {boolean} the kind is one this code knows how to show and edit */
  const isKnown = (kind) => typeof kind === 'string' && Object.prototype.hasOwnProperty.call(BY_ID, kind);

  /** @returns {ComponentKind[]} the kinds in picker order (copies) */
  const list = () => KINDS.map((k) => Object.assign({}, k));

  /** @param {string} kind @returns {string} the Hebrew label of a kind, or the raw kind when unknown */
  const labelOf = (kind) => (isKnown(kind) ? BY_ID[kind].label : String(kind || ''));

  /** @param {string} kind @returns {string} the icon name of a kind ('components' when unknown) */
  const iconOf = (kind) => (isKnown(kind) ? BY_ID[kind].icon : 'components');

  const api = { isKnown, list, labelOf, iconOf };
  const VT = (root.VT = root.VT || {});
  VT.componentKinds = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
