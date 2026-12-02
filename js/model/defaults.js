// Default templates (DEFAULT_TEMPLATES.md): regular, hotfix, emergency with deterministic ids, and install-if-absent into templates/.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const T = isNode ? require('./templates.js') : root.VT.templates;

  const SYSTEM_ACTOR = { id: 'system', name: 'מערכת' };
  const TEMPLATE_IDS = { regular: 'tpl_default_regular', hotfix: 'tpl_default_hotfix', emergency: 'tpl_default_emergency' };

  /** cyrb53 string hash -> non-negative integer below 2^53 (deterministic ids, no randomness). */
  function hash53(str) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }

  /** @param {string} prefix @param {string} key @returns {string} "<prefix>_<8 base36 chars>" derived from key, stable across runs */
  function detId(prefix, key) {
    return prefix + '_' + hash53(key).toString(36).padStart(8, '0').slice(-8);
  }

  // ---- compact field DSL -------------------------------------------------------------------------------------------
  /** @typedef {{label:string,type:string,req:string,role?:string,approvers?:string[],na?:boolean,cfg?:Object,offset?:number,help?:string}} FieldSpec  role = the responsible position (default: the stage role); approvers = positions that may approve / vote (approval and go/no-go fields) */
  /** @param {string[]} ids position ids @returns {{kind:'position', id:string}[]} plain position rows (templates hold position rows only) */
  const rows = (ids) => ids.map((id) => ({ kind: 'position', id }));
  const f = (label, type, req, extra) => Object.assign({ label, type, req }, extra || {});
  const yesNo = () => ({ options: [{ k: 'yes', label: 'כן' }, { k: 'no', label: 'לא' }] });
  const DB_HELP = 'אם אין שינויי DB בגירסה, בחרו "לא" וסמנו "לא רלוונטי" בשאר שדות השלב.';

  const SPECS = {
    regular: {
      def: { name: 'שחרור רגיל', description: 'תבנית לשחרור גירסה רגילה (minor/major)', versionType: 'minor' },
      stages: [
        { title: 'תכנון ופתיחה', role: null, items: [
          f('קישור Epic / Jira', 'link', 'warn'),
          f('תכולת הגירסה', 'textarea', 'warn'),
          f('מערכות מושפעות', 'multiselect', 'optional', { help: 'הוסיפו אפשרויות לפי הארגון.' }),
          f('אחראי פיתוח', 'person', 'warn', { cfg: { role: 'dev' } }),
          f('אחראי QA', 'person', 'warn', { cfg: { role: 'qa' } })
        ] },
        { title: 'פיתוח', role: 'dev', items: [
          f('Branch', 'text', 'warn'),
          f('Code Freeze', 'date', 'warn', { offset: -14 }),
          f('Code Review הושלם', 'task', 'block'),
          f('בדיקות יחידה עוברות', 'task', 'warn', { na: true }),
          f('מספר Build סופי', 'text', 'block'),
          f('סטטוס פיתוח', 'status', 'warn')
        ] },
        { title: 'בדיקות QA', role: 'qa', items: [
          f('תוכנית בדיקות', 'link', 'warn', { na: true }),
          f('בדיקות רגרסיה', 'status', 'block'),
          f('תוצאות בדיקות אוטומטיות', 'testResults', 'warn', { na: true, cfg: { maxFailed: 0 } }),
          f('באגים קריטיים פתוחים', 'number', 'block', { cfg: { mustEqual: 0 } }),
          f('באגים פתוחים (סה"כ)', 'number', 'optional'),
          f('אישור QA', 'approval', 'block', { role: 'qa', approvers: ['qa'] })
        ] },
        { title: 'אבטחת מידע וביצועים', role: 'security', items: [
          f('סריקת אבטחה', 'status', 'warn', { na: true }),
          f('בדיקות עומס / ביצועים', 'status', 'warn', { na: true, role: 'qa' }),
          f('ממצאים פתוחים', 'textarea', 'optional'),
          f('אישור אבטחת מידע', 'approval', 'warn', { na: true, approvers: ['security'] })
        ] },
        { title: 'DBA', role: 'dba', items: [
          f('יש שינויי DB בגירסה?', 'select', 'block', { na: true, role: 'dev', help: DB_HELP, cfg: yesNo() }),
          f('סקריפטים מוכנים (נתיב)', 'link', 'block', { na: true, role: 'dev' }),
          f('סקריפטים נבדקו בסביבת TEST', 'task', 'block', { na: true }),
          f('גיבוי לפני הרצה', 'task', 'block', { na: true }),
          f('עדכון DBA', 'approval', 'block', { na: true, approvers: ['dba'] })
        ] },
        { title: 'תשתיות ו־NOC', role: 'noc', items: [
          f('חלון התקנה', 'datetime', 'block'),
          f('NOC עודכן על השחרור', 'task', 'block', { role: null }),
          f('עדכון ניטור / התראות', 'task', 'warn', { na: true }),
          f('בדיקת NOC לפני התקנה', 'approval', 'block', { approvers: ['noc'] })
        ] },
        { title: 'Change Management / CAB', role: 'cab', items: [
          f('בקשת שינוי (CR)', 'link', 'block', { role: null }),
          f('תוכנית Rollback', 'link', 'block', { role: 'dev' }),
          f('הערכת סיכון', 'select', 'warn', { role: null, cfg: { options: [{ k: 'low', label: 'נמוך' }, { k: 'mid', label: 'בינוני' }, { k: 'high', label: 'גבוה' }] } }),
          f('אישור CAB', 'approval', 'block', { approvers: ['cab'] })
        ] },
        { title: 'תיעוד, הדרכה ותקשורת', role: 'docs', items: [
          f('Release Notes', 'link', 'warn'),
          f('עדכון תיעוד משתמש', 'task', 'warn', { na: true }),
          f('תדרוך צוות תמיכה', 'task', 'warn', { na: true, role: 'support' }),
          f('הודעה ללקוחות / גורמים', 'task', 'optional', { na: true, role: null })
        ] },
        { title: 'שחרור לייצור', role: null, items: [
          f('החלטת Go/No-Go', 'gonogo', 'block', { approvers: ['qa', 'dba', 'noc'] }),
          f('מועד התקנה בפועל', 'datetime', 'block', { role: 'noc' }),
          f('הותקן על ידי', 'person', 'warn', { role: 'noc', cfg: { role: 'noc' } }),
          f('בדיקות Smoke בייצור', 'checklist', 'block', { role: 'qa', cfg: { entries: ['כניסה למערכת', 'תהליך מרכזי', 'ממשקים', 'לוגים'] } }),
          f('בדיקת NOC אחרי התקנה', 'approval', 'block', { approvers: ['noc'] })
        ] },
        { title: 'אחרי שחרור', role: null, items: [
          f('ניטור 24 שעות', 'status', 'warn', { role: 'noc' }),
          f('בעיות שנמצאו', 'textarea', 'optional'),
          f('נדרש Rollback?', 'select', 'warn', { cfg: yesNo() }),
          f('סגירת גירסה', 'task', 'warn')
        ] }
      ]
    },
    hotfix: {
      def: { name: 'Hotfix', description: 'תבנית לתיקון דחוף (hotfix)', versionType: 'hotfix' },
      stages: [
        { title: 'תקלה ותיקון', role: 'dev', items: [
          f('קישור לתקלה/אירוע', 'link', 'block'), f('תיאור התיקון', 'textarea', 'block'), f('Branch', 'text', 'warn'),
          f('Code Review', 'task', 'block'), f('מספר Build', 'text', 'block')
        ] },
        { title: 'בדיקות ממוקדות', role: 'qa', items: [
          f('בדיקת התיקון', 'status', 'block'), f('רגרסיה מצומצמת', 'status', 'warn', { na: true }),
          f('אישור QA', 'approval', 'block', { approvers: ['qa'] })
        ] },
        { title: 'DBA', role: 'dba', items: [
          f('יש שינויי DB?', 'select', 'block', { na: true, role: 'dev', help: DB_HELP, cfg: yesNo() }),
          f('סקריפטים', 'link', 'block', { na: true, role: 'dev' }),
          f('עדכון DBA', 'approval', 'block', { na: true, approvers: ['dba'] })
        ] },
        { title: 'אישורים', role: null, items: [
          f('בקשת שינוי', 'link', 'warn'), f('תוכנית Rollback', 'link', 'block', { role: 'dev' }),
          f('אישור CAB', 'approval', 'warn', { na: true, approvers: ['cab'] })
        ] },
        { title: 'שחרור', role: null, items: [
          f('Go/No-Go', 'gonogo', 'block', { approvers: ['qa', 'noc'] }),
          f('חלון התקנה', 'datetime', 'block', { role: 'noc' }), f('NOC עודכן', 'task', 'block'),
          f('Smoke', 'checklist', 'block', { role: 'qa', cfg: { entries: ['כניסה למערכת', 'תהליך מרכזי', 'ממשקים', 'לוגים'] } }),
          f('בדיקת NOC אחרי התקנה', 'approval', 'block', { approvers: ['noc'] })
        ] },
        { title: 'סגירה', role: null, items: [
          f('Release Notes', 'link', 'warn', { role: 'docs' }), f('סגירת גירסה', 'task', 'warn')
        ] }
      ]
    },
    emergency: {
      def: { name: 'חירום', description: 'שחרור מיידי; רוב התיעוד נעשה בדיעבד', versionType: 'emergency' },
      stages: [
        { title: 'אירוע ותיקון', role: null, items: [
          f('קישור לאירוע', 'link', 'block'), f('מה תוקן', 'textarea', 'block'), f('מי אישר טלפונית', 'person', 'block')
        ] },
        { title: 'התקנה', role: 'noc', items: [
          f('מועד התקנה', 'datetime', 'block'), f('NOC עודכן', 'task', 'block', { role: null }),
          f('Smoke', 'checklist', 'warn', { role: 'qa', cfg: { entries: ['כניסה למערכת', 'תהליך מרכזי', 'ממשקים', 'לוגים'] } })
        ] },
        { title: 'בדיעבד (תוך 48 שעות)', role: null, items: [
          f('בקשת שינוי רטרואקטיבית', 'link', 'warn', { offset: 2 }),
          f('אישור CAB בדיעבד', 'approval', 'warn', { approvers: ['cab'] }),
          f('Release Notes', 'link', 'warn', { role: 'docs' }), f('תחקיר', 'textarea', 'optional')
        ] }
      ]
    }
  };

  /** Turns the DSL config (option keys, entry labels) into real config with deterministic opt_/ent_ ids. */
  function resolveConfig(spec, key) {
    const cfg = Object.assign({}, spec.cfg || {});
    if (cfg.options) cfg.options = cfg.options.map((o) => ({ id: detId('opt', key + '.' + o.k), label: o.label }));
    if (cfg.entries) cfg.entries = cfg.entries.map((label, n) => ({ id: detId('ent', key + '.e' + n), label }));
    return cfg;
  }

  /** @param {string} name key in SPECS @param {string} now @returns {Object} one template document */
  function buildTemplate(name, now) {
    const spec = SPECS[name];
    const tpl = T.newTemplate(spec.def, SYSTEM_ACTOR, now, { id: TEMPLATE_IDS[name] });
    let prev = null;
    spec.stages.forEach((s, si) => {
      const stageKey = name + '.s' + si;
      const stage = T.newStage({
        title: s.title, order: (si + 1) * 10, access: { responsible: rows(s.role ? [s.role] : []) },
        dependsOn: prev ? [{ stageId: prev, mode: 'warn' }] : []
      }, SYSTEM_ACTOR, now, { id: detId('stg', stageKey) });
      s.items.forEach((it, ii) => {
        const key = stageKey + '.i' + ii;
        const role = Object.prototype.hasOwnProperty.call(it, 'role') ? it.role : it.type === 'approval' ? it.approvers[0] : s.role; // role: null = nobody listed
        const access = { responsible: rows(role ? [role] : []) };
        if (it.type === 'approval' || it.type === 'gonogo') access.approvers = rows(it.approvers || []);
        stage.items.push(T.newItem(it.type, {
          label: it.label, help: it.help || '', requirement: it.req, allowNA: !!it.na, access,
          dueOffsetDays: it.offset === undefined ? null : it.offset, order: (ii + 1) * 10, config: resolveConfig(it, key)
        }, SYSTEM_ACTOR, now, { id: detId('itm', key) }));
      });
      tpl.stages.push(stage);
      prev = stage.id;
    });
    return tpl;
  }

  /**
   * @param {string} now ISO timestamp
   * @returns {{path:string, doc:Object}[]} the three default templates (regular, hotfix, emergency) with their file paths
   */
  function buildDefaultTemplates(now) {
    return ['regular', 'hotfix', 'emergency'].map((name) => {
      const doc = buildTemplate(name, now);
      return { path: 'templates/' + doc.id + '.json', doc };
    });
  }

  /**
   * Writes each default template only if its file is absent (an edited or corrupt file is never touched).
   * @param {{createDocument:(path:string, doc:Object)=>Promise<{status:string,error?:string}>}} store
   * @param {string} now ISO timestamp
   * @returns {Promise<{created:string[], existing:string[], failed:{id:string,error?:string}[]}>}
   */
  async function installDefaults(store, now) {
    const out = { created: [], existing: [], failed: [] };
    for (const t of buildDefaultTemplates(now)) {
      const r = await store.createDocument(t.path, t.doc);
      if (r.status === 'created') out.created.push(t.doc.id);
      else if (r.status === 'exists') out.existing.push(t.doc.id);
      else out.failed.push({ id: t.doc.id, error: r.error });
    }
    return out;
  }

  const api = { SYSTEM_ACTOR, TEMPLATE_IDS, detId, buildDefaultTemplates, installDefaults };
  const VT = (root.VT = root.VT || {});
  VT.defaults = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
