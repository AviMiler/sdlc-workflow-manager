// Guard against a structure edit that introduces a dependency deadlock (field moved, made required, unhidden, duplicated...): the real runtime wait graph, the fields an edit newly deadlocks, and the Hebrew refusal the builder shows.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const S = isNode ? require('../core/session.js') : root.VT.session;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const ST = isNode ? require('./structure.js') : root.VT.structure;

  const NAMED_FIELDS = 4;

  /**
   * What really blocks at run time (rules.itemEditState, compute.stageState): a visible field waits for the visible fields it depends on and for the stages its stage
   * depends on; a visible stage is done only when its counted (block/warn) fields are, so it waits for those alone (an optional field holds nothing back). Hidden and
   * missing targets count as met. The dependency mode is ignored (no cycles with warn either). Stricter lists for CHOOSING a dependency are in structure.js.
   * @param {Object} doc @returns {{graph:Map<string,string[]>, fields:{id:string, name:string}[]}} fields = the visible value fields of visible stages, in order
   */
  function waitGraph(doc) {
    const stages = ST.stagesOf(doc).filter((s) => !s.def.hidden);
    const itemsOf = (s) => ST.itemsOf(s).filter((i) => !i.def.hidden && !F.isDisplayOnly(i.def.type));
    const stageIds = new Set(stages.map((s) => s.id));
    const itemIds = new Set();
    stages.forEach((s) => itemsOf(s).forEach((i) => itemIds.add(i.id)));
    const graph = new Map();
    const fields = [];
    stages.forEach((s) => {
      const stageDeps = (s.def.dependsOn || []).map((d) => d.stageId).filter((id) => stageIds.has(id));
      graph.set(s.id, itemsOf(s).filter(C.isCounted).map((i) => i.id));
      itemsOf(s).forEach((i) => {
        graph.set(i.id, (i.def.dependsOn || []).map((d) => d.itemId).filter((id) => itemIds.has(id)).concat(stageDeps));
        fields.push({ id: i.id, name: s.def.title + ' › ' + (i.def.label || i.id) });
      });
    });
    return { graph, fields };
  }

  /** @param {Map<string,string[]>} graph @param {string} from @returns {Set<string>} every node reached from `from` in one step or more */
  function reachable(graph, from) {
    const seen = new Set();
    const todo = (graph.get(from) || []).slice();
    while (todo.length) {
      const id = todo.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      (graph.get(id) || []).forEach((next) => todo.push(next));
    }
    return seen;
  }

  /** @param {Object} w waitGraph result @returns {{reach:Map<string,Set<string>>, cyclic:Set<string>, stuck:Set<string>}} per field: what it waits for; on a cycle; waits for a cycle (never completable) */
  function analyse(w) {
    const reach = new Map(w.fields.map((f) => [f.id, reachable(w.graph, f.id)]));
    const cyclic = new Set(w.fields.filter((f) => reach.get(f.id).has(f.id)).map((f) => f.id));
    const stuck = new Set(w.fields.filter((f) => cyclic.has(f.id) || Array.from(reach.get(f.id)).some((id) => cyclic.has(id))).map((f) => f.id));
    return { reach, cyclic, stuck };
  }

  /**
   * The fields a change deadlocks that were not deadlocked by it before: (1) a field that was there and could be completed now waits for a cycle, or (2) a cycle none of
   * whose fields was on a cycle before. So a document that already has a cycle stays editable and fixable; only a change that spreads it or adds another one is reported.
   * @param {Object} before document @param {Object} after document @returns {string[]} field ids in document order; empty = the change is fine
   */
  function newDeadlock(before, after) {
    const wb = waitGraph(before);
    const wa = waitGraph(after);
    const a = analyse(wa);
    if (!a.cyclic.size) return [];
    const b = analyse(wb);
    const was = new Set(wb.fields.map((f) => f.id));
    const knotWasThere = (id) => Array.from(a.reach.get(id)).concat([id]).some((other) => b.cyclic.has(other) && (other === id || (a.reach.has(other) && a.reach.get(other).has(id))));
    return wa.fields.map((f) => f.id).filter((id) => (was.has(id) && a.stuck.has(id) && !b.stuck.has(id)) || (a.cyclic.has(id) && !knotWasThere(id)));
  }

  /** @param {Object} doc @param {string[]} ids field ids @returns {string[]} "stage › field" of each */
  function fieldNames(doc, ids) {
    const byId = new Map(waitGraph(doc).fields.map((f) => [f.id, f.name]));
    return ids.map((id) => byId.get(id) || id);
  }

  /**
   * Tries an edit on a throwaway copy of the session's working document.
   * @param {Object} session editing session @param {(session:Object)=>*} edit the change, made through the session it is given
   * @returns {string|null} why the edit must not be made (Hebrew, names the fields), or null when it introduces no deadlock
   */
  function refusal(session, edit) {
    const trial = S.createSession(session.working, { actor: { id: 'trial', name: '' } });
    edit(trial);
    const ids = newDeadlock(session.working, trial.working);
    if (!ids.length) return null;
    const { cyclic } = analyse(waitGraph(trial.working));
    // the fields of the cycle itself are named first, then the ones waiting behind it
    const names = fieldNames(trial.working, ids.filter((id) => cyclic.has(id)).concat(ids.filter((id) => !cyclic.has(id))));
    const more = names.length > NAMED_FIELDS ? ' ועוד ' + (names.length - NAMED_FIELDS) : '';
    return 'הפעולה לא בוצעה: היא הייתה יוצרת מעגל תלויות, והשדות האלה היו ממתינים בלי סוף: '
      + names.slice(0, NAMED_FIELDS).map((n) => '"' + n + '"').join(', ') + more + '. יש לשנות קודם את התלויות.';
  }

  const api = { newDeadlock, fieldNames, refusal };
  const VT = (root.VT = root.VT || {});
  VT.dependencyCycles = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
