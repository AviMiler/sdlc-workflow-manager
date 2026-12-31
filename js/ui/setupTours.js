// Guided tours for the setup guide (SPEC 5.11): per setup step, the spotlight steps on the real screens (VT.ui.tour), each advancing when the user has done it; parts chain into the next open setup step; plus the first-run welcome.
(function (root) {
  'use strict';
  const VT = root.VT;
  const SET = VT.settings;
  const tour = VT.ui.tour;
  const WELCOME_KEY = 'vt.setup.welcomed';

  const filled = (el) => !!el && String(el.value || '').trim() !== '';
  const enterPressed = new WeakSet();
  const hooked = new WeakSet();
  /** @param {Object} el a text field @returns {boolean} non-blank AND the user is done typing: the field lost focus, or Enter was pressed in it (the bubble stays while a character is typed) */
  function typed(el) {
    if (!el) return false;
    if (!hooked.has(el) && typeof el.addEventListener === 'function') {
      hooked.add(el);
      el.addEventListener('keydown', (e) => { if (e && e.key === 'Enter') enterPressed.add(el); });
    }
    if (!filled(el)) return false;
    return enterPressed.has(el) || root.document.activeElement !== el;
  }
  /** @returns {(el:Object)=>boolean} done-check of a list-name step: `typed`, and it stays true once the field was left holding a name ("הוספה" empties and redraws it before the next poll) */
  function nameEntered() {
    let left = false;
    const watched = new WeakSet();
    return (el) => {
      if (el && !watched.has(el) && typeof el.addEventListener === 'function') {
        watched.add(el);
        // a blur of the whole window leaves the field active: that is still typing
        el.addEventListener('blur', () => { if (filled(el) && root.document.activeElement !== el) left = true; });
      }
      return typed(el) || left;
    };
  }
  const present = (name) => !!tour.findTarget(name);
  const saveShown = () => !!VT.ui.shortcuts.saveButton(root.document);
  const route = () => VT.ui.routeHash.parseHash((root.location && root.location.hash) || '') || { name: 'dashboard', params: {} };
  /** @param {Object} el the "מי מבצע" block @returns {boolean} a position is checked, or the first switch ("כל חברי הגירסה") is on; the "not relevant" switch does not count */
  function performersChosen(el) {
    if (!el) return false;
    const inputs = [];
    (function walk(n) { Array.from(n.children || []).forEach((c) => { if ((c.tagName || c.tag || '').toLowerCase() === 'input') inputs.push(c); walk(c); }); })(el);
    const switches = inputs.filter((i) => i.getAttribute('role') === 'switch');
    return inputs.some((i) => i.checked && i.getAttribute('role') !== 'switch') || (!!switches[0] && !!switches[0].checked);
  }
  const SAVE_TEXT = 'לחצו "שמירה" בשורת השמירה, או פשוט Ctrl+S.';

  /** @param {Object} ctx @returns {number} */
  const productCount = (ctx) => SET.activeProducts(ctx.settings).length;
  const roleCount = (ctx) => SET.activeRoles(ctx.settings).length;

  /** @param {Object} ctx @returns {(el:Object)=>Promise<boolean>} true once a ready template is saved; reads the folder at most every 1.5s and only while nothing is left unsaved */
  function templateSaved(ctx) {
    let last = 0;
    return async () => {
      if (saveShown() || Date.now() - last < 1500) return false;
      last = Date.now();
      const r = await ctx.store.loadTemplates();
      return r.entries.some((e) => e.state === 'ok' && VT.setupSteps.templateReady(e.doc));
    };
  }

  /**
   * The spotlight steps of one setup step (without the closing bubble).
   * @param {Object} ctx @param {string} id setup step id @returns {Object[]} TourStep list ([] for a step with no screen)
   */
  function stepsFor(ctx, id) {
    if (id === 'products') {
      const before = productCount(ctx);
      return [
        { view: 'settings', target: 'product-name', title: 'שם המערכת', text: 'הקלידו כאן את שם המערכת שאתם משחררים לה גירסאות, למשל "שכר" או "גבייה".', done: nameEntered(), waitText: 'מקלידים שם…' },
        { view: 'settings', target: 'product-add', title: 'הוספה לרשימה', text: 'לחצו "הוספה". המערכת תופיע בטבלה, ואפשר להוסיף עוד מערכות באותה דרך.', done: () => saveShown(), waitText: 'ממתין ללחיצה על "הוספה"' },
        { view: 'settings', target: 'save', title: 'שמירה', text: 'השינוי עדיין לא נשמר בשרת. ' + SAVE_TEXT, done: () => productCount(ctx) > before, waitText: 'ממתין לשמירה' }
      ];
    }
    if (id === 'roles') {
      const before = roleCount(ctx);
      return [
        { view: 'settings', target: 'role-name', title: 'שם התפקיד', text: 'השם שכולם יראו, למשל "בודק QA" או "ראש צוות פיתוח".', done: nameEntered(), waitText: 'מקלידים שם…' },
        { view: 'settings', target: 'role-add', title: 'הוספה לרשימה', text: 'לחצו "הוספה". מומלץ להוסיף כבר עכשיו את כל התפקידים שמשתתפים בשחרור.', done: () => saveShown(), waitText: 'ממתין ללחיצה על "הוספה"' },
        { view: 'settings', target: 'save', title: 'שמירה', text: SAVE_TEXT, done: () => roleCount(ctx) > before, waitText: 'ממתין לשמירה' }
      ];
    }
    if (id === 'people') {
      return [
        { target: '.user-btn', title: 'התפקידים שלי', text: 'כל משתמש בוחר לעצמו את התפקידים שלו מתפריט המשתמש, בתחתית סרגל הצד. נתחיל איתכם: סמנו את התפקידים שלכם ושמרו.',
          done: () => ((ctx.user && ctx.user.roles) || []).length > 0, waitText: 'ממתין לבחירת תפקיד ושמירה',
          actions: [{ label: 'פתיחת "התפקידים שלי"', primary: true, run: () => ctx.editRoles() }] },
        { title: 'ושאר הצוות?', text: 'כל חבר צוות פותח את הכלי מול אותו שרת, נרשם עם שם ות"ז, ובוחר את התפקידים שלו באותה דרך. רק מי שמחזיק בתפקיד יופיע בשיבוץ הצוות של גירסה. כשניהול ההרשאות פעיל, מנהל ההרשאות קובע תפקידים במסך "הרשאות".' }
      ];
    }
    if (id === 'template') {
      return [
        { view: 'templates', target: 'tpl-new', title: 'תבנית חדשה', text: 'תבנית היא "המתכון" של השחרור: השלבים והשדות. לחצו כאן, תנו לתבנית שם (למשל "שחרור רגיל"), והבונה ייפתח.',
          done: () => route().name === 'templates' && !!route().params.templateId, waitText: 'ממתין ליצירת התבנית' },
        { view: 'templates', target: 'stage-add', title: 'שלב ראשון', text: 'תהליך בנוי משלבים, למשל פיתוח, בדיקות, שחרור. לחצו כדי להוסיף את השלב הראשון.', done: () => present('stage-title'), waitText: 'ממתין ללחיצה' },
        { view: 'templates', target: 'stage-title', title: 'שם השלב', text: 'תנו לשלב שם, למשל "פיתוח" או "בדיקות".', done: (el) => typed(el) || present('field-add'), waitText: 'מקלידים שם…' },
        { view: 'templates', target: 'stage-apply', title: 'הוספת השלב', text: 'לחצו "הוספה". השלב יופיע במרכז הבונה וברשימת השלבים.', done: () => present('field-add'), waitText: 'ממתין ללחיצה על "הוספה"' },
        { view: 'templates', target: 'field-add', title: 'שדה ראשון', text: 'בכל שלב יש שדות למילוי: משימה, אישור, תאריך, טקסט ועוד. לחצו ובחרו סוג שדה, למשל "משימה".', done: () => present('field-label'), waitText: 'ממתין לבחירת סוג שדה' },
        { view: 'templates', target: 'field-label', title: 'שם השדה', text: 'מה צריך לעשות? למשל "בדיקות רגרסיה" או "אישור מנהל".', done: (el) => typed(el) || present('.b-field'), waitText: 'מקלידים שם…' },
        { view: 'templates', target: 'field-performers', title: 'מי מבצע', text: 'החלק החשוב: בחרו את התפקידים שממלאים את השדה, או "כל חברי הגירסה". בלי מבצע אי אפשר לפתוח גירסה מהתבנית.', done: performersChosen, waitText: 'ממתין לבחירת מבצע' },
        { view: 'templates', target: 'field-apply', title: 'הוספת השדה', text: 'לחצו "הוספה". אפשר להוסיף עוד שדות ועוד שלבים באותה דרך, גם אחר כך.', done: () => present('.b-field'), waitText: 'ממתין ללחיצה על "הוספה"' },
        { view: 'templates', target: 'save', title: 'שמירת התבנית', text: SAVE_TEXT, done: templateSaved(ctx), waitText: 'ממתין לשמירה' }
      ];
    }
    if (id === 'permissions') {
      return [
        { view: 'permissions', target: 'perms-init', title: 'הפעלת ניהול הרשאות', text: 'רשות. אחרי ההפעלה אתם מנהלי הכלי, ותוכלו לקבוע מי מנהל הגדרות, תבניות וגירסאות. אפשר גם לדלג ולהפעיל מאוחר יותר.',
          done: () => ctx.permsState === 'ok', waitText: 'ממתין להפעלה' }
      ];
    }
    if (id === 'version') {
      return [
        { view: 'versionNew', target: 'version-form', title: 'פרטי הגירסה', text: 'כאן בוחרים לאיזו מערכת הגירסה שייכת ומאיזו תבנית היא נבנית. תאריך שחרור מתוכנן, תגיות וקישור ל־Jira הם רשות.' },
        { view: 'versionNew', target: 'version-template', title: 'בחירת תבנית', text: 'בחרו מאיזו תבנית הגירסה תיבנה. אחרי הבחירה יופיע צוות הגירסה.', done: () => present('version-team'), waitText: 'ממתין לבחירת תבנית' },
        { view: 'versionNew', target: 'version-name', title: 'שם הגירסה', text: 'שם קצר שיזהה את הגירסה במסך "שחרורים", למשל "שכר דצמבר".', done: typed, waitText: 'מקלידים שם…' },
        { view: 'versionNew', target: 'version-number', title: 'מספר גירסה', text: 'למשל 1.0.0. מספר הגירסה ייחודי לכל מערכת.', done: typed, waitText: 'מקלידים מספר…' },
        { view: 'versionNew', target: 'version-team', title: 'צוות הגירסה', text: 'שבצו אדם לכל תפקיד שמופיע בתבנית. מי שמשובץ יראה את המשימות שלו ב"המשימות שלי".' },
        { view: 'versionNew', target: 'version-create', title: 'יצירה', text: 'לחצו "צור גירסה". הגירסה תיפתח, ותופיע במסך "שחרורים".', done: () => route().name === 'version', waitText: 'ממתין ליצירת הגירסה' }
      ];
    }
    return [];
  }

  /** The closing bubble of a part: "not completed" with a retry while its setup step is not done, else on to the next open step, or "all done". */
  function closing(ctx, id, title, nextModel) {
    const toGuide = { label: 'חזרה למדריך', run: () => { tour.stop('finished'); return ctx.nav('setup'); } };
    if (!nextModel.steps.find((s) => s.id === id).done) {
      return { tone: '', title: title + ': לא הושלם', text: 'השלב עדיין לא הושלם. אפשר לנסות שוב, או לחזור למדריך ההקמה.',
        actions: [toGuide, { label: 'ניסיון נוסף', primary: true, run: () => startPart(ctx, id) }] };
    }
    const next = nextModel.steps.find((s) => s.id === nextModel.currentId);
    if (!next) {
      return { tone: 'success', title: 'המערכת מוכנה!', text: 'כל שלבי ההקמה הושלמו והגירסה הראשונה נוצרה. מעכשיו העבודה מתנהלת במסך "שחרורים" ובטופס הגירסה. המדריך זמין תמיד מתפריט המשתמש.',
        actions: [{ label: 'לשחרורים', primary: true, run: () => { tour.stop('finished'); return ctx.nav('dashboard'); } }] };
    }
    return { tone: 'success', title: title + ': הושלם', text: 'השלב הבא: ' + next.title + '. ' + next.text,
      actions: [
        toGuide,
        { label: 'המשך: ' + next.title, primary: true, run: () => startPart(ctx, next.id) }
      ] };
  }

  /**
   * Runs the tour of one setup step; when its last spotlight step is done, shows a closing bubble that chains to the next open step.
   * @param {Object} ctx @param {string} id setup step id @returns {Promise<void>}
   */
  async function startPart(ctx, id) {
    const model = VT.setupSteps.computeSteps(await VT.ui.setupGuide.loadFacts(ctx));
    const part = model.steps.find((s) => s.id === id);
    const steps = stepsFor(ctx, id);
    if (!part || !steps.length) return;
    // the closing bubble is filled in when it is reached: the folder has changed by then
    const finish = { title: '', text: '', prepare: async (s) => Object.assign(s, closing(ctx, id, part.title, VT.setupSteps.computeSteps(await VT.ui.setupGuide.loadFacts(ctx)))) };
    await tour.start(ctx, steps.concat([finish]), { label: part.title });
  }

  /** @param {Object} ctx @returns {Promise<void>} the tour from the first open setup step */
  async function startFromCurrent(ctx) {
    const model = VT.setupSteps.computeSteps(await VT.ui.setupGuide.loadFacts(ctx));
    if (model.currentId) await startPart(ctx, model.currentId);
  }

  /**
   * First run: a centered welcome bubble offering the guided tour, once per browser.
   * @param {Object} ctx @returns {Promise<boolean>} true when shown
   */
  async function welcome(ctx) {
    const ls = root.localStorage;
    if (tour.isActive() || (ls && ls.getItem(WELCOME_KEY))) return false;
    const seen = () => { try { if (ls) ls.setItem(WELCOME_KEY, '1'); } catch (e) { /* private mode: the welcome may show again, nothing else breaks */ } };
    await tour.start(ctx, [{
      title: 'ברוכים הבאים למעקב גירסאות',
      text: 'בכמה דקות נקים יחד את המערכת: מערכות, תפקידים ותבנית תהליך, ועד הגירסה הראשונה. ההדרכה מצביעה על כל כפתור במסך ומתקדמת לבד כשאתם מבצעים את הפעולה.',
      actions: [
        { label: 'אסתדר לבד', run: () => { seen(); tour.stop('closed'); } },
        { label: 'התחלת ההדרכה', primary: true, run: () => { seen(); return startFromCurrent(ctx); } }
      ]
    }], { onEnd: seen });
    return true;
  }

  VT.ui.setupTours = { stepsFor, startPart, startFromCurrent, welcome, performersChosen, typed, WELCOME_KEY };
})(window);
