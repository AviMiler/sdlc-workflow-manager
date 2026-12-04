// Process builder shared bits: requirement/group texts, type label and icon tile, icon buttons, field/stage chips (performers, invalid marks), and the drop-position helper used by drag & drop.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const F = root.VT.fieldTypes;
  const SET = root.VT.settings;
  const C = root.VT.ui.controls;
  const TEAM = root.VT.team;

  const REQUIREMENTS = [{ id: 'block', label: 'חובה חוסמת' }, { id: 'warn', label: 'חובה עם אזהרה' }, { id: 'optional', label: 'רשות' }];
  const REQ_TEXT = { block: 'חובה חוסמת', warn: 'חובה עם אזהרה', optional: 'רשות' };
  const REQ_TONE = { block: 'danger', warn: 'warn', optional: 'neutral' };
  const GROUP_LABELS = { tracking: 'ביצוע ומעקב', approval: 'אישורים', data: 'נתונים', lists: 'רשימות', display: 'תצוגה בלבד' };

  /** @param {string} type @returns {{id:string,label:string,group:string,description:string}|null} catalog entry */
  const typeInfo = (type) => F.catalog().find((x) => x.id === type) || null;
  /** @param {string} type @returns {string} Hebrew type name (the id for an unknown type) */
  const typeLabel = (type) => { const t = typeInfo(type); return t ? t.label : type; };

  /** @param {string} name icon modifier (.icon-<name>) @returns {HTMLSpanElement} decorative line icon */
  const icon = (name) => h('span', { class: 'icon icon-' + name, 'aria-hidden': 'true' });

  /** @param {string} type @param {string} [size] 'sm' | 'lg' @returns {HTMLSpanElement} rounded tile with the field type's icon (.icon-ft-<type>), tinted by group */
  function typeTile(type, size) {
    const t = typeInfo(type);
    return h('span', { class: 'ft-tile ft-group-' + (t ? t.group : 'unknown') + (size ? ' ft-tile-' + size : ''), 'aria-hidden': 'true' }, icon('ft-' + type));
  }

  /**
   * Icon-only button with an accessible name (aria-label + tooltip).
   * @param {string} iconName @param {string} label @param {()=>void} onClick @param {string} [extraClass] @returns {HTMLButtonElement}
   */
  function iconBtn(iconName, label, onClick, extraClass) {
    return h('button', { type: 'button', class: 'btn btn-ghost btn-icon b-icon-btn' + (extraClass ? ' ' + extraClass : ''), 'aria-label': label, title: label, onClick }, icon(iconName));
  }

  /** @param {number|null} n dueOffsetDays @returns {string} "5 ימים לפני השחרור" style text */
  function dueText(n) {
    if (n === 0) return 'ביום השחרור';
    const days = Math.abs(n) === 1 ? 'יום' : Math.abs(n) + ' ימים';
    return n < 0 ? days + ' לפני השחרור' : days + ' אחרי השחרור';
  }

  /**
   * Chips of a field card: requirement, who performs it (positions, "כל חברי הגירסה", or the danger chip "ללא מבצעים"), the approval kind, due offset (templates), dependencies, N/A allowed, hidden.
   * @param {Object} item the field (its access element is read) @param {Object} ctx app context (settings) @param {'template'|'version'} kind @returns {HTMLElement[]}
   */
  function fieldChips(item, ctx, kind) {
    const def = item.def;
    const out = [];
    if (!F.isDisplayOnly(def.type)) out.push(C.chip(REQ_TEXT[def.requirement] || def.requirement, REQ_TONE[def.requirement]));
    if (def.type === 'approval' && TEAM.approvalModeOf(item) === 'all') out.push(C.chip('אישור של כולם', 'primary'));
    if (!F.isDisplayOnly(def.type)) root.VT.ui.teamChips.specChips(ctx, item).forEach((c) => out.push(c));
    if (kind === 'template' && typeof def.dueOffsetDays === 'number') out.push(C.chip('יעד: ' + dueText(def.dueOffsetDays), 'neutral'));
    if ((def.dependsOn || []).length) out.push(C.chip('תלוי ב-' + def.dependsOn.length + ' שדות', 'primary'));
    if (def.allowNA) out.push(C.chip('"לא רלוונטי" מותר', 'neutral'));
    if (def.hidden) out.push(C.chip('מוסתר', 'warn'));
    return out;
  }

  /** @param {Object} item @returns {boolean} a value field with missing or invalid performers (drawn as invalid; a template with any cannot be saved) */
  const isInvalid = (item) => !F.isDisplayOnly(item.def.type) && TEAM.performersSpec(item).damaged;

  /** @param {Object} doc @param {string} stageId @returns {number} how many visible fields of the stage have no valid performers */
  const invalidCount = (doc, stageId) => TEAM.itemsWithoutPerformers(doc).filter((r) => r.stageId === stageId).length;

  /** @param {Object} stage @param {Object} ctx @param {Object} doc the document the stage is in @returns {HTMLElement[]} positions of its fields (derived, not set on the stage), invalid-field count, dependencies, hidden */
  function stageChips(stage, ctx, doc) {
    const def = stage.def;
    const out = [];
    TEAM.stagePositions(stage).forEach((p) => out.push(C.chip(SET.roleName(ctx.settings, p), 'info')));
    const bad = invalidCount(doc, stage.id);
    if (bad) out.push(C.chip(bad === 1 ? 'שדה אחד ללא מבצעים' : bad + ' שדות ללא מבצעים', 'danger'));
    if ((def.dependsOn || []).length) out.push(C.chip('תלוי ב-' + def.dependsOn.length + ' שלבים', 'primary'));
    if (def.hidden) out.push(C.chip('מוסתר', 'warn'));
    return out;
  }

  /**
   * Where a drop lands among the shown cards: the first card whose vertical middle is below the pointer.
   * @param {HTMLElement[]} cards shown cards in order @param {number} clientY @returns {number} 0..cards.length
   */
  function dropSlot(cards, clientY) {
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect ? cards[i].getBoundingClientRect() : null;
      if (r && clientY < r.top + r.height / 2) return i;
    }
    return cards.length;
  }

  /**
   * Converts a slot among the shown siblings to an index among all siblings (hidden ones included), without the moved node.
   * @param {string[]} allIds every sibling id in order @param {string[]} shownIds the shown sibling ids in order @param {number} slot @param {string} movedId
   * @returns {number}
   */
  function slotToIndex(allIds, shownIds, slot, movedId) {
    const all = allIds.filter((id) => id !== movedId);
    const shown = shownIds.filter((id) => id !== movedId);
    const shownBefore = shownIds.slice(0, slot).filter((id) => id !== movedId).length;
    if (shownBefore >= shown.length) return all.length;
    return all.indexOf(shown[shownBefore]);
  }

  let indicator = null;
  /**
   * Shows the single drop indicator line inside `container`, before `beforeNode` (or at the end).
   * @param {HTMLElement} container @param {HTMLElement|null} beforeNode @param {string} [tag] element tag fitting the container (li inside lists)
   */
  function showDrop(container, beforeNode, tag) {
    if (indicator && indicator.parentNode === container && indicator.nextSibling === (beforeNode || null)) return; // already there (dragover repeats)
    clearDrop();
    indicator = h(tag || 'div', { class: 'b-drop-indicator', 'aria-hidden': 'true' });
    if (beforeNode && typeof container.insertBefore === 'function') container.insertBefore(indicator, beforeNode);
    else container.appendChild(indicator);
  }
  /** Removes the drop indicator, wherever it is. */
  function clearDrop() {
    if (indicator && indicator.parentNode) indicator.parentNode.removeChild(indicator);
    else if (indicator && indicator.parent) indicator.parent.removeChild(indicator);
    indicator = null;
  }

  /** Disables every form control and button under `node` (the compact previews are look-only). */
  function disableTree(node) {
    const tag = String(node.tagName || node.tag || '').toLowerCase();
    if (['input', 'select', 'textarea', 'button'].indexOf(tag) !== -1) { node.disabled = true; node.tabIndex = -1; }
    Array.prototype.forEach.call(node.children || [], disableTree);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderKit = { REQUIREMENTS, REQ_TEXT, GROUP_LABELS, typeInfo, typeLabel, icon, typeTile, iconBtn, dueText, fieldChips, stageChips, isInvalid, invalidCount, dropSlot, slotToIndex, showDrop, clearDrop, disableTree };
})(window);
