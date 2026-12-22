// Setup guide model (SPEC 5.11): the ordered steps from a fresh folder to the first version, each marked done from what the folder already holds; pure, no I/O.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const U = isNode ? require('./users.js') : root.VT.users;

  /**
   * What the folder holds, gathered by the screen (VT.ui.setupGuide.loadFacts).
   * @typedef {Object} SetupFacts
   * @property {Object} settings settings document
   * @property {Object} usersDoc users document
   * @property {Object[]} templates template documents that read ok
   * @property {boolean} hasVersion a version exists (active or archived)
   * @property {string} permsState how reading config/permissions.json went ('ok' = permissions are managed)
   */

  /**
   * One step of the guide.
   * @typedef {Object} SetupStep
   * @property {string} id
   * @property {string} title
   * @property {string} text what to do and why
   * @property {string[]} tips short how-to lines
   * @property {boolean} done
   * @property {boolean} optional an optional step never blocks the guide from completing
   * @property {string} action what the step's button does: a view name, or 'editRoles' (the "my roles" dialog)
   * @property {string} actionLabel
   * @property {string} [detail] the current state in words (e.g. "2 מערכות")
   */

  const visible = (x) => x && !x.hidden;
  const countText = (n, one, many) => (n === 1 ? one : n + ' ' + many);

  /** @param {Object} tpl @returns {number} visible fields in visible stages */
  function fieldCount(tpl) {
    return (tpl.stages || []).filter((s) => s.def && !s.def.hidden)
      .reduce((n, s) => n + (s.items || []).filter((i) => i.def && !i.def.hidden).length, 0);
  }

  /** @param {Object} tpl @returns {boolean} a visible template a version can be opened from: at least one field, and every field has valid performers */
  function templateReady(tpl) {
    return !!tpl && !!tpl.def && !tpl.def.hidden && fieldCount(tpl) > 0 && TEAM.itemsWithoutPerformers(tpl).length === 0;
  }

  /** @param {Object} usersDoc @returns {number} active users who hold at least one role */
  function usersWithRoles(usersDoc) {
    const users = (usersDoc && usersDoc.users) || {};
    return Object.keys(users).filter((id) => visible(users[id]) && U.statusOf(users[id]) === 'active' && U.positionsOf(users[id]).length > 0).length;
  }

  /**
   * @param {SetupFacts} f
   * @returns {{steps:SetupStep[], done:number, total:number, optionalTotal:number, complete:boolean, currentId:string|null}} done/total count the required steps only, optionalTotal the optional ones; currentId = the first required step not done
   */
  function computeSteps(f) {
    const settings = f.settings || {};
    const products = ((settings.products && settings.products.list) || []).filter(visible);
    const positionsDoc = settings.positions || settings.roles || {};
    const roles = (positionsDoc.list || []).filter(visible);
    const templates = (f.templates || []).filter((t) => t && t.def && !t.def.hidden);
    const ready = templates.filter(templateReady);
    const holders = usersWithRoles(f.usersDoc);
    const steps = [
      { id: 'folder', title: 'שרת ומשתמש', done: true, optional: false, action: '', actionLabel: '',
        text: 'הכלי מחובר לשרת הנתונים ואתם רשומים בו. כל המידע נשמר בשרת, כקובצי JSON בתיקיית הנתונים שלו, וכל מי שעובד מול אותו שרת רואה את אותם נתונים.',
        tips: ['לגיבוי: העתיקו את תיקיית הנתונים של השרת כולה.'] },
      { id: 'products', title: 'הוספת מערכות', done: products.length > 0, optional: false, action: 'settings', actionLabel: 'להגדרות: מערכות',
        detail: products.length ? countText(products.length, 'מערכת אחת', 'מערכות') : '',
        text: 'כל גירסה שייכת למערכת (למשל "שכר" או "גבייה"). הוסיפו את המערכות שאתם משחררים להן גירסאות.',
        tips: ['במסך ההגדרות, בכרטיס "מערכות": הקלידו שם ולחצו "הוספה".', 'אפשר לבחור לכל מערכת אחראי, שרק הוא יפתח לה גירסאות.', 'שמרו (Ctrl+S).'] },
      { id: 'roles', title: 'הגדרת תפקידים', done: roles.length > 0, optional: false, action: 'settings', actionLabel: 'להגדרות: תפקידים',
        detail: roles.length ? countText(roles.length, 'תפקיד אחד', 'תפקידים') : '',
        text: 'תפקידים הם מי שממלא את השדות בתהליך: למשל ראש צוות, בודק QA, DBA. כל שדה בתבנית משויך לתפקידים שמבצעים אותו.',
        tips: ['במסך ההגדרות, בכרטיס "תפקידים": מזהה קצר באנגלית (למשל qa) ושם בעברית.', 'שמרו (Ctrl+S).'] },
      { id: 'people', title: 'שיוך אנשים לתפקידים', done: holders > 0, optional: false, action: 'editRoles', actionLabel: 'התפקידים שלי',
        detail: holders ? countText(holders, 'משתמש אחד עם תפקיד', 'משתמשים עם תפקיד') : '',
        text: 'בצוות של גירסה אפשר לשבץ רק מי שמחזיק בתפקיד. כל אחד בוחר את התפקידים שלו, או שמנהל ההרשאות מגדיר אותם.',
        tips: ['כל משתמש: תפריט המשתמש (בתחתית סרגל הצד) ← "התפקידים שלי".', 'מנהל הרשאות: מסך "הרשאות" ← "משתמשים".', 'משתמשים חדשים נרשמים בפתיחה הראשונה של הכלי.'] },
      { id: 'template', title: 'בניית תבנית תהליך', done: ready.length > 0, optional: false, action: 'templates', actionLabel: 'לתבניות',
        detail: ready.length ? countText(ready.length, 'תבנית מוכנה', 'תבניות מוכנות') : templates.length ? 'יש תבנית, אבל בלי שדות או עם שדה ללא מבצע' : '',
        text: 'התבנית מגדירה את שלבי השחרור ואת השדות בכל שלב: משימות, אישורים, תאריכים ועוד. כל גירסה נפתחת מתבנית.',
        tips: ['"תבנית חדשה" ← תנו שם ← "פתח בבונה".', 'הוסיפו שלב, ובו שדות מסוגים שונים.', 'לכל שדה בחרו מבצעים (תפקידים) בחלונית המאפיינים.', 'שמרו (Ctrl+S).'] },
      { id: 'permissions', title: 'ניהול הרשאות', done: f.permsState === 'ok', optional: true, action: 'permissions', actionLabel: 'להרשאות',
        detail: f.permsState === 'ok' ? 'פעיל' : 'כבוי: כל המשתמשים רשאים לכל פעולה',
        text: 'רשות. כל עוד ניהול ההרשאות כבוי, כל משתמש יכול לעשות הכל. הפעלה מגדירה מי מנהל את ההגדרות, התבניות והגירסאות.',
        tips: ['מסך "הרשאות" ← "הפעל ניהול הרשאות".', 'מי שמפעיל הופך למנהל הכלי.'] },
      { id: 'version', title: 'יצירת הגירסה הראשונה', done: !!f.hasVersion, optional: false, action: 'versionNew', actionLabel: 'גירסה חדשה',
        text: 'בחרו מערכת ותבנית, מספר גירסה ותאריך יעד, ושבצו אנשים לכל תפקיד בצוות.',
        tips: ['אחרי היצירה הגירסה מופיעה במסך "שחרורים", וכל אחד רואה את המשימות שלו ב"המשימות שלי".'] }
    ];
    const required = steps.filter((s) => !s.optional);
    const done = required.filter((s) => s.done).length;
    const current = required.find((s) => !s.done);
    return { steps, done, total: required.length, optionalTotal: steps.length - required.length, complete: done === required.length, currentId: current ? current.id : null };
  }

  const api = { computeSteps, templateReady, fieldCount, usersWithRoles };
  const VT = (root.VT = root.VT || {});
  VT.setupSteps = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
