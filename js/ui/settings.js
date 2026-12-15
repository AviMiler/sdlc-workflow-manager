// Settings tab (SPEC 5.1/5.4): panels in a grid (ONE systems card: a row per system with colour dot + name, owners (searchable combo), risk rule, rename/hide actions; tags, roles, parameters) for products (add/rename/hide), owners, the risk rule of each system, tags (add/rename/delete), roles (add/rename/hide/guarded delete), archive-after-days and refresh seconds; form errors show in a line inside the card (never as a toast); saved to config/settings.json via saveFlow.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const S = root.VT.session;
  const SET = root.VT.settings;
  const C = root.VT.ui.controls;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const PATH = 'config/settings.json';
  const PRODUCT_ERRORS = { name: 'יש להזין שם', duplicate: 'מערכת בשם הזה כבר קיימת', unknown: 'המערכת לא נמצאה' };
  const TAG_ERRORS = { name: 'יש להזין שם', duplicate: 'תגית בשם הזה כבר קיימת', unknown: 'התגית לא נמצאה' };
  const RISK_ERRORS = { unknown: 'המערכת לא נמצאה', rule: 'כלל סיכון לא תקין' };
  const RISK_DAYS_MESSAGE = 'ימים לשחרור קרוב: מספר שלם בין 0 ל-60';
  const ROLE_ERRORS = { id: 'מזהה תפקיד: אותיות לטיניות קטנות, ספרות וקו תחתון, מתחיל באות', name: 'יש להזין שם', duplicate: 'תפקיד עם המזהה הזה כבר קיים', unknown: 'התפקיד לא נמצא', in_use: 'התפקיד בשימוש ולא ניתן למחוק אותו. אפשר להסתיר אותו במקום (הסתרה).' };

  /** Inline error line of a card (role=alert, hidden when there is no message). @param {string} [text] @returns {HTMLElement} */
  function errorLine(text) {
    return h('p', { class: 'form-error', role: 'alert', hidden: !text }, text || '');
  }

  /**
   * A card with a table of items (name, optional id, hidden badge, actions) and the add form under it.
   * @param {string} title @param {{id:string,name:string,hidden?:boolean}[]} items
   * @param {{readOnly:boolean, showId?:boolean, onRename:function, onToggle:function, onDelete?:function, addForm:Node, hint?:string, dot?:(x:Object)=>Node, wide?:boolean, error?:HTMLElement}} o onDelete adds a delete button; hint = a line under the title; dot = a marker before the name; wide = the panel spans the whole grid row
   */
  function listCard(title, items, o) {
    const actions = (x) => h('td', { class: 'settings-actions' }, h('div', { class: 'settings-actions-row' },
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => o.onRename(x) }, 'שינוי שם'),
      o.onToggle ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => o.onToggle(x) }, x.hidden ? 'שחזור' : 'הסתרה') : null,
      o.onDelete ? h('button', { type: 'button', class: 'btn btn-small settings-delete', onClick: () => o.onDelete(x) }, 'מחיקה') : null));
    const rows = items.map((x) => h('tr', { class: x.hidden ? 'is-hidden' : '' },
      h('td', { class: 'settings-name' }, o.dot ? o.dot(x) : null, x.name),
      o.showId ? h('td', { class: 'settings-id' }, h('code', null, x.id)) : null,
      h('td', { class: 'settings-status' }, x.hidden ? h('span', { class: 'badge badge-readonly' }, 'מוסתר') : null),
      o.readOnly ? null : actions(x)));
    const table = h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' },
      h('thead', null, h('tr', null,
        h('th', { class: 'settings-name' }, 'שם'), o.showId ? h('th', { class: 'settings-id' }, 'מזהה') : null,
        h('th', { class: 'settings-status' }, 'סטטוס'), o.readOnly ? null : h('th', { class: 'settings-actions' }, 'פעולות'))),
      h('tbody', null, rows)));
    return h('div', { class: 'card settings-panel' + (o.wide ? ' is-wide' : '') }, h('h3', null, title), o.hint ? h('p', { class: 'muted settings-hint' }, o.hint) : null, rows.length ? table : h('p', { class: 'muted' }, 'אין פריטים'), o.readOnly ? null : o.addForm, o.error || null);
  }

  /** View renderer for the 'settings' tab. @param {HTMLElement} container @param {Object} ctx @returns {function():void} cleanup */
  function render(container, ctx) {
    const session = S.createSession(ctx.settings, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session, () => save());
    const readOnly = !!ctx.readOnly;
    const A = root.VT.ui.access;
    const productsReadOnly = readOnly || !A.can(ctx, 'products.manage');
    const settingsReadOnly = readOnly || !A.can(ctx, 'settings.manage');
    const guard = (label, fn) => (arg) => Promise.resolve().then(() => fn(arg)).then(draw).catch((e) => toast.reportError(label, e));
    const settings = () => session.working;
    const msgs = {}; // inline form errors per card (systems|tags|roles), kept across redraws; a successful change clears the card's message
    /** Applies a settings-model result to the session, or keeps its error for the card's error line. @returns {boolean} true when applied */
    function applyResult(key, path, result, errors) {
      if (!result.ok) { msgs[key] = errors[result.error] || result.error; return false; }
      delete msgs[key];
      session.set(path, result.content);
      return true;
    }

    async function renameProduct(p) {
      const name = await modal.prompt('שינוי שם מערכת', 'שם המערכת', { initial: p.name });
      if (name) applyResult('systems', 'products', SET.renameProduct(settings(), p.id, name), PRODUCT_ERRORS);
    }
    async function renameTag(t) {
      const name = await modal.prompt('שינוי שם תגית', 'שם התגית', { initial: t.name });
      if (name) applyResult('tags', 'tags', SET.renameTag(settings(), t.id, name), TAG_ERRORS);
    }
    async function deleteTag(t) {
      const ok = await modal.confirm('מחיקת תגית', 'למחוק את התגית "' + t.name + '"?\nהתגית תפסיק להופיע בגירסאות שהשתמשו בה.', { okLabel: 'מחיקה', danger: true });
      if (ok) applyResult('tags', 'tags', SET.deleteTag(settings(), t.id), TAG_ERRORS);
    }
    async function renameRole(r) {
      const name = await modal.prompt('שינוי שם תפקיד', 'שם התפקיד', { initial: r.name });
      if (name) applyResult('roles', SET.positionsPath(settings()), SET.renameRole(settings(), r.id, name), ROLE_ERRORS);
    }

    /** Loads templates and active versions to count references. @returns {Promise<{templates:Object[], versions:Object[], unreadable:number}>} */
    async function loadReferenceDocs() {
      if (!ctx.store) return { templates: [], versions: [], unreadable: 0 };
      const [t, v] = await Promise.all([ctx.store.loadTemplates(), ctx.store.loadVersions()]);
      const all = t.entries.concat(v.entries);
      return { templates: t.entries.filter((e) => e.state === 'ok').map((e) => e.doc), versions: v.entries.filter((e) => e.state === 'ok').map((e) => e.doc), unreadable: all.filter((e) => e.state !== 'ok').length };
    }

    async function deleteRole(r) {
      const docs = await loadReferenceDocs();
      const usage = SET.roleUsage(r.id, { usersDoc: ctx.usersDoc, templates: docs.templates, versions: docs.versions });
      const blocked = SET.deleteRole(settings(), r.id, usage);
      if (!blocked.ok) {
        if (blocked.error === 'in_use') {
          const parts = [usage.users ? usage.users + ' משתמשים' : '', usage.templates ? usage.templates + ' תבניות' : '', usage.versions ? usage.versions + ' גירסאות פעילות' : ''].filter(Boolean);
          msgs.roles = ROLE_ERRORS.in_use + ' בשימוש אצל: ' + parts.join(', ') + '.';
        } else applyResult('roles', SET.positionsPath(settings()), blocked, ROLE_ERRORS);
        return;
      }
      const notes = ['בדקנו משתמשים, תבניות וגירסאות פעילות, ולא נמצא שימוש בתפקיד.'];
      if (docs.unreadable) notes.push('שימו לב: ' + docs.unreadable + ' קבצים לא נקראו ולא נבדקו.');
      const ok = await modal.confirm('מחיקת תפקיד', 'למחוק את התפקיד "' + r.name + '" (' + r.id + ')?\n' + notes.join(' ') +
        '\nהמחיקה היא סופית. גירסאות בארכיון ותבניות מוסתרות לא נבדקו ועדיין עשויות להפנות לתפקיד, ולכן הסתרה בטוחה יותר.' +
        '\nאין להוסיף מחדש תפקיד עם אותו מזהה.', { okLabel: 'מחיקה', danger: true });
      if (ok) applyResult('roles', SET.positionsPath(settings()), SET.deleteRole(settings(), r.id, usage), ROLE_ERRORS);
    }

    function productForm() {
      const input = C.text('', () => {}, { placeholder: 'שם מערכת חדשה', 'data-tour': 'product-name' });
      const add = () => { if (applyResult('systems', 'products', SET.addProduct(settings(), input.value), PRODUCT_ERRORS)) input.value = ''; };
      return h('div', { class: 'list-row' }, input, h('button', { type: 'button', class: 'btn btn-small', 'data-tour': 'product-add', onClick: guard('הוספת מערכת', add) }, '+ הוספה'));
    }

    function tagForm() {
      const input = C.text('', () => {}, { placeholder: 'שם תגית חדשה' });
      const add = () => { if (applyResult('tags', 'tags', SET.addTag(settings(), input.value), TAG_ERRORS)) input.value = ''; };
      return h('div', { class: 'list-row' }, input, h('button', { type: 'button', class: 'btn btn-small', onClick: guard('הוספת תגית', add) }, '+ הוספה'));
    }

    function roleForm() {
      const id = C.text('', () => {}, { placeholder: 'מזהה (למשל team_lead)', class: 'ltr', 'data-tour': 'role-id' });
      const name = C.text('', () => {}, { placeholder: 'שם תפקיד', 'data-tour': 'role-name' });
      const add = () => { if (applyResult('roles', SET.positionsPath(settings()), SET.addRole(settings(), id.value.trim(), name.value), ROLE_ERRORS)) { id.value = ''; name.value = ''; } };
      return h('div', { class: 'list-row' }, id, name, h('button', { type: 'button', class: 'btn btn-small', 'data-tour': 'role-add', onClick: guard('הוספת תפקיד', add) }, '+ הוספה'));
    }

    function paramsCard() {
      const params = { archiveAfterDays: SET.getArchiveAfterDays(settings()), refreshSeconds: SET.getRefreshSeconds(settings()) };
      const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const MESSAGES = { archiveAfterDays: 'ימים לארכוב: מספר שלם, לפחות 1', refreshSeconds: 'רענון: לפחות ' + SET.MIN_REFRESH_SECONDS + ' שניות' };
      const showError = (key) => { error.textContent = MESSAGES[key]; error.hidden = false; };
      const change = (key) => (n) => {
        const next = Object.assign({}, params, { [key]: n === null ? NaN : n });
        if (SET.validateParams(next).indexOf(key) !== -1) { showError(key); return; }
        error.hidden = true;
        params[key] = n;
        session.set(key, n);
        updateStatus();
      };
      const numberOpts = (key, extra) => Object.assign({ disabled: settingsReadOnly, onInvalid: () => showError(key) }, extra);
      return h('div', { class: 'card form-grid settings-panel' }, h('h3', { style: { gridColumn: '1 / -1' } }, 'פרמטרים'),
        C.row('ארכוב גירסאות released/cancelled אחרי (ימים)', C.numberInput(params.archiveAfterDays, change('archiveAfterDays'), numberOpts('archiveAfterDays', { int: true, min: 1 }))),
        C.row('רענון אוטומטי (שניות)', C.numberInput(params.refreshSeconds, change('refreshSeconds'), numberOpts('refreshSeconds', { min: SET.MIN_REFRESH_SECONDS }))),
        error);
    }

    const status = h('span', { class: 'dirty-marker' });
    let savebar = null;
    function updateStatus() {
      status.textContent = session.isDirty() ? '● שינויים שלא נשמרו' : '';
      if (savebar) savebar.hidden = !session.isDirty();
    }

    async function save() {
      const out = await ctx.save(PATH, session);
      if (out.status === 'saved') ctx.setSettings(session.base);
    }
    const discard = () => { session.accept(session.base); };

    const sysDot = (p) => h('span', { class: 'sys-dot sys-' + SET.productTone(settings(), p.id), 'aria-hidden': 'true' });

    /**
     * The single "מערכות" card (SPEC 5.1): a row per system with colour dot + name, owners (searchable multi-select; an owner element is hidden, never deleted),
     * the risk rule (two checkboxes + the "soon" window, 0-60 days) and rename/hide; the add form is under the table. Errors show in a line inside the card.
     */
    function systemsCard() {
      const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
      const nameOf = (id) => (users[id] ? users[id].name : id);
      const active = Object.keys(users).filter((id) => !users[id].hidden && root.VT.users.statusOf(users[id]) === 'active');
      const riskError = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const applyRisk = (p, patch) => { riskError.hidden = true; applyResult('systems', 'products', SET.setProductRiskRule(settings(), p.id, Object.assign({}, SET.riskRuleOf(settings(), p.id), patch)), RISK_ERRORS); };
      const ownersCell = (p) => {
        const owners = root.VT.versionAccess.ownersOf(settings(), p.id);
        const options = active.concat(owners.filter((id) => active.indexOf(id) === -1 && users[id])).map((id) => ({ id, label: nameOf(id) }));
        return root.VT.ui.multiCombo.create(options, owners, (ids) => {
          owners.filter((id) => ids.indexOf(id) === -1).forEach((id) => session.set(SET.ownerPath(p.id, id), SET.ownerContent(true)));
          ids.filter((id) => owners.indexOf(id) === -1).forEach((id) => session.set(SET.ownerPath(p.id, id), SET.ownerContent(false)));
          draw();
        }, { readOnly: productsReadOnly, label: 'אחראי מערכת ' + p.name, placeholder: 'חיפוש משתמש…', emptyCatalogText: 'אין משתמשים' });
      };
      const riskCell = (p) => {
        const rule = SET.riskRuleOf(settings(), p.id);
        const reject = () => { riskError.textContent = RISK_DAYS_MESSAGE; riskError.hidden = false; }; // while typing: only the message; the field goes back to the stored value on blur (below)
        const daysInput = C.numberInput(rule.soonDays, (n) => { if (n === null) { reject(); daysInput.setAttribute('aria-invalid', 'true'); return; } guard('כלל סיכון', () => applyRisk(p, { soonDays: n }))(); },
          { disabled: productsReadOnly, int: true, min: 0, max: 60, onInvalid: reject });
        daysInput.addEventListener('change', () => { if (daysInput.getAttribute('aria-invalid') === 'true') { daysInput.value = String(SET.riskRuleOf(settings(), p.id).soonDays); daysInput.setAttribute('aria-invalid', 'false'); } });
        daysInput.style.width = '6rem';
        return h('div', { class: 'settings-risk' },
          C.checkbox('שדה חסום', rule.blocked, (on) => guard('כלל סיכון', () => applyRisk(p, { blocked: on }))(), productsReadOnly),
          C.checkbox('שחרור קרוב כשלא מוכן', rule.soon, (on) => guard('כלל סיכון', () => applyRisk(p, { soon: on }))(), productsReadOnly),
          h('label', { class: 'settings-days' }, 'ימים לשחרור קרוב ', daysInput));
      };
      const actionsCell = (p) => h('td', { class: 'settings-actions' }, h('div', { class: 'settings-actions-row' },
        h('button', { type: 'button', class: 'btn btn-small', onClick: guard('שינוי שם מערכת', () => renameProduct(p)) }, 'שינוי שם'),
        h('button', { type: 'button', class: 'btn btn-small', onClick: guard('הסתרת מערכת', () => { applyResult('systems', 'products', SET.setProductHidden(settings(), p.id, !p.hidden), PRODUCT_ERRORS); }) }, p.hidden ? 'שחזור' : 'הסתרה')));
      const rows = settings().products.list.map((p) => h('tr', { class: p.hidden ? 'is-hidden' : '', dataset: { product: p.id } },
        h('td', { class: 'settings-name' }, sysDot(p), p.name, p.hidden ? h('span', { class: 'badge badge-readonly' }, 'מוסתר') : null),
        p.hidden ? h('td', { colspan: 2, class: 'muted' }, '') : h('td', null, ownersCell(p)),
        p.hidden ? null : h('td', null, riskCell(p)),
        productsReadOnly ? null : actionsCell(p)));
      const skipped = root.VT.versionAccess.malformedOwners(settings());
      return h('div', { class: 'card settings-panel is-wide' }, h('h3', null, 'מערכות'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי אחראי מערכת פגומים דולגו: ' + skipped.join(', ')) : null,
        h('p', { class: 'muted settings-hint' }, 'לכל מערכת: אחראים (פותחים בה גירסאות ומנהלים את כולן; מינוי מוסיף ולא מחליף) וכלל סיכון. גירסה מוצגת "בסיכון" כשיש בה שדה חסום, או כשהשחרור המתוכנן בתוך מספר הימים שנקבע והגירסה עדיין לא "מוכן". "באיחור" ו"מושהה" לא משתנים. ברירת מחדל: שניהם פעילים, 7 ימים.'),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table settings-systems' },
          h('thead', null, h('tr', null, h('th', { class: 'settings-name' }, 'מערכת'), h('th', null, 'אחראים'), h('th', null, 'כלל סיכון'), productsReadOnly ? null : h('th', { class: 'settings-actions' }, 'פעולות'))),
          h('tbody', null, rows))) : h('p', { class: 'muted' }, 'אין מערכות'),
        productsReadOnly ? null : productForm(), errorLine(msgs.systems), riskError);
    }

    function draw() {
      root.VT.dom.mount(container,
        h('div', { class: 'view-header dash-head' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'הגדרות'), h('p', { class: 'view-subtitle muted' }, 'מערכות, תגיות, תפקידים ופרמטרים. שינוי כאן חל על כל הגירסאות.')), status, h('span', { class: 'topbar-spacer' }),
          productsReadOnly && settingsReadOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null),
        h('div', { class: 'settings-grid' },
          systemsCard(),
          listCard('תגיות', SET.tagsOf(settings()), { readOnly: productsReadOnly, hint: 'לסינון ולקיבוץ בדשבורד.', onRename: guard('שינוי שם תגית', renameTag), onDelete: guard('מחיקת תגית', deleteTag), addForm: tagForm(), error: errorLine(msgs.tags) }),
          listCard('תפקידים', SET.positionsOf(settings()).list, { readOnly: settingsReadOnly, wide: true, showId: true, onDelete: guard('מחיקת תפקיד', deleteRole), onRename: guard('שינוי שם תפקיד', renameRole), onToggle: guard('הסתרת תפקיד', (r) => { applyResult('roles', SET.positionsPath(settings()), SET.setRoleHidden(settings(), r.id, !r.hidden), ROLE_ERRORS); }), addForm: roleForm(), error: errorLine(msgs.roles) }),
          paramsCard()),
        productsReadOnly && settingsReadOnly ? null : (savebar = h('div', { class: 'savebar', hidden: true },
          h('span', { class: 'savebar-text', role: 'status' }, '● שינויים שלא נשמרו'),
          h('button', { type: 'button', class: 'btn btn-ghost', onClick: guard('ביטול שינויים', discard) }, 'בטל שינויים'),
          h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: guard('שמירת הגדרות', save) }, root.VT.ui.shortcuts.saveAttrs()), 'שמירה'))));
      updateStatus();
    }
    draw();
    return () => ctx.untrackSession(session);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.settings = { render };
  VT.ui.registerView('settings', render);
})(window);
