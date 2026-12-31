// Settings tab (SPEC 5.1/5.4): panels in a grid (ONE systems card: a row per system with colour dot + name, owners (searchable combo); tags, roles, parameters; a row's actions sit in its "⋯" menu) for products (add/rename/hide/delete), owners (removed ones can be deleted), tags (add/rename/delete), roles (add by name only, the id is generated; rename/hide/guarded delete), archive-after-days and refresh seconds; form errors show in a line inside the card (never as a toast); saved to config/settings.json via saveFlow.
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
  const ROLE_ERRORS = { name: 'יש להזין שם', duplicate: 'תפקיד בשם הזה כבר קיים', unknown: 'התפקיד לא נמצא', in_use: 'התפקיד בשימוש ולא ניתן למחוק אותו. אפשר להסתיר אותו במקום (הסתרה).' };

  /** Inline error line of a card (role=alert, hidden when there is no message). @param {string} [text] @returns {HTMLElement} */
  function errorLine(text) {
    return h('p', { class: 'form-error', role: 'alert', hidden: !text }, text || '');
  }

  /**
   * The last cell of a row: one "⋯" menu (C.menu) with rename, then hide/restore and delete when the list supports them.
   * @param {{name:string,hidden?:boolean}} item @param {{rename:function, toggle?:function, remove?:function}} actions
   * @returns {HTMLTableCellElement}
   */
  function actionsCell(item, actions) {
    const items = [{ label: 'שינוי שם', icon: 'edit', onSelect: () => actions.rename(item) }];
    if (actions.toggle) items.push({ label: item.hidden ? 'שחזור' : 'הסתרה', icon: item.hidden ? 'eye' : 'eye-off', onSelect: () => actions.toggle(item) });
    if (actions.remove) items.push('separator', { label: 'מחיקה', icon: 'trash', danger: true, onSelect: () => actions.remove(item) });
    return h('td', { class: 'settings-actions' }, C.menu({ icon: 'more', title: 'פעולות: ' + item.name }, items));
  }

  /**
   * A card with a table of items (name, hidden badge, "⋯" menu) and the add form under it.
   * @param {string} title @param {{id:string,name:string,hidden?:boolean}[]} items
   * @param {{readOnly:boolean, idTip?:boolean, onRename:function, onToggle?:function, onDelete?:function, addForm:Node, hint?:string, wide?:boolean, error?:HTMLElement}} o idTip shows each item's id as the name's tooltip; onDelete adds a delete entry; hint = a line under the title; wide = the panel spans the whole grid row
   */
  function listCard(title, items, o) {
    const rows = items.map((x) => h('tr', { class: x.hidden ? 'is-hidden' : '' },
      h('td', { class: 'settings-name', title: o.idTip ? 'מזהה: ' + x.id : null }, x.name),
      h('td', { class: 'settings-status' }, x.hidden ? h('span', { class: 'badge badge-readonly' }, 'מוסתר') : null),
      o.readOnly ? null : actionsCell(x, { rename: o.onRename, toggle: o.onToggle, remove: o.onDelete })));
    const table = h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' },
      h('thead', null, h('tr', null,
        h('th', { class: 'settings-name' }, 'שם'), h('th', { class: 'settings-status' }, 'סטטוס'), o.readOnly ? null : h('th', { class: 'settings-actions' }, 'פעולות'))),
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
    async function deleteProduct(p) {
      const remove = (s) => {
        const r = SET.deleteProduct(s.working, p.id);
        if (!r.ok) return;
        s.set('products', r.content);
        r.ownerPaths.forEach((path) => s.remove(path));
      };
      const PD = root.VT.ui.permanentDelete;
      if (await PD.inUse(ctx, PATH, session.base, remove)) return;
      if (await PD.confirm('מחיקת מערכת', 'את המערכת "' + p.name + '"', 'אחראי המערכת יוסרו איתה. גירסאות בארכיון לא נבדקו, ובהן יוצג מזהה במקום שם המערכת. המחיקה תתבצע בשמירה.')) remove(session);
    }
    /** A removed (hidden) owner stays in the file; this deletes the record. */
    async function deleteOwner(p, id, name) {
      if (await root.VT.ui.permanentDelete.confirm('מחיקת אחראי מערכת', 'את הרשומה של ' + name + ' כאחראי "' + p.name + '"', 'המחיקה תתבצע בשמירה.')) session.remove(SET.ownerPath(p.id, id));
    }
    async function renameTag(t) {
      const name = await modal.prompt('שינוי שם תגית', 'שם התגית', { initial: t.name });
      if (name) applyResult('tags', 'tags', SET.renameTag(settings(), t.id, name), TAG_ERRORS);
    }
    async function deleteTag(t) {
      const ok = await root.VT.ui.permanentDelete.confirm('מחיקת תגית', 'את התגית "' + t.name + '"', 'התגית תפסיק להופיע בגירסאות שהשתמשו בה.');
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
          const count = root.VT.format.countText;
          const parts = [usage.users ? count(usage.users, 'משתמש אחד', 'משתמשים') : '', usage.templates ? count(usage.templates, 'תבנית אחת', 'תבניות') : '', usage.versions ? count(usage.versions, 'גירסה פעילה אחת', 'גירסאות פעילות') : ''].filter(Boolean);
          msgs.roles = ROLE_ERRORS.in_use + ' בשימוש אצל: ' + parts.join(', ') + '.';
        } else applyResult('roles', SET.positionsPath(settings()), blocked, ROLE_ERRORS);
        return;
      }
      const notes = ['בדקנו משתמשים, תבניות וגירסאות פעילות, ולא נמצא שימוש בתפקיד.'];
      if (docs.unreadable) notes.push('שימו לב: ' + (docs.unreadable === 1 ? 'קובץ אחד לא נקרא ולא נבדק.' : docs.unreadable + ' קבצים לא נקראו ולא נבדקו.'));
      const ok = await root.VT.ui.permanentDelete.confirm('מחיקת תפקיד', 'את התפקיד "' + r.name + '"', notes.join(' ') +
        '\nגירסאות בארכיון, ושלבים ושדות מוסתרים, לא נבדקו ועדיין עשויים להפנות לתפקיד, ולכן הסתרה בטוחה יותר.');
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
      const name = C.text('', () => {}, { placeholder: 'שם תפקיד חדש', 'data-tour': 'role-name' });
      const add = () => {
        const held = Object.values((ctx.usersDoc && ctx.usersDoc.users) || {}).flatMap(root.VT.users.positionsOf); // an id a user still holds is never handed out again
        const id = SET.newPositionId(settings(), held);
        if (applyResult('roles', SET.positionsPath(settings()), SET.addRole(settings(), id, name.value), ROLE_ERRORS)) name.value = '';
      };
      return h('div', { class: 'list-row' }, name, h('button', { type: 'button', class: 'btn btn-small', 'data-tour': 'role-add', onClick: guard('הוספת תפקיד', add) }, '+ הוספה'));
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
        C.row('ארכוב גירסאות בסטטוס שוחרר או בוטל אחרי (ימים)', C.numberInput(params.archiveAfterDays, change('archiveAfterDays'), numberOpts('archiveAfterDays', { int: true, min: 1 }))),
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
     * The single "מערכות" card (SPEC 5.1): a row per system with colour dot + name, owners (searchable multi-select; removing an owner hides the element, which can then be deleted)
     * and a "⋯" menu (rename, hide, delete); the add form is under the table. Errors show in a line inside the card. The risk rule is set per template (template builder), not here.
     */
    function systemsCard() {
      const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
      const nameOf = (id) => (users[id] ? users[id].name : id);
      const active = Object.keys(users).filter((id) => !users[id].hidden && root.VT.users.statusOf(users[id]) === 'active');
      const ownersCell = (p) => {
        const owners = root.VT.versionAccess.ownersOf(settings(), p.id);
        const options = active.concat(owners.filter((id) => active.indexOf(id) === -1 && users[id])).map((id) => ({ id, label: nameOf(id) }));
        const removed = Object.keys(settings().owners || {}).filter((k) => k.indexOf(p.id + ':') === 0 && settings().owners[k].hidden).map((k) => k.slice(p.id.length + 1));
        const combo = root.VT.ui.multiCombo.create(options, owners, (ids) => {
          owners.filter((id) => ids.indexOf(id) === -1).forEach((id) => session.set(SET.ownerPath(p.id, id), SET.ownerContent(true)));
          ids.filter((id) => owners.indexOf(id) === -1).forEach((id) => session.set(SET.ownerPath(p.id, id), SET.ownerContent(false)));
          draw();
        }, { readOnly: productsReadOnly, label: 'אחראי מערכת ' + p.name, placeholder: 'חיפוש משתמש…', emptyCatalogText: 'אין משתמשים' });
        return [combo, productsReadOnly ? null : root.VT.ui.permanentDelete.removed(removed.map((id) => ({ name: nameOf(id), onDelete: guard('מחיקת אחראי מערכת', () => deleteOwner(p, id, nameOf(id))) })))];
      };
      const actions = {
        rename: guard('שינוי שם מערכת', renameProduct),
        toggle: guard('הסתרת מערכת', (p) => { applyResult('systems', 'products', SET.setProductHidden(settings(), p.id, !p.hidden), PRODUCT_ERRORS); }),
        remove: guard('מחיקת מערכת', deleteProduct)
      };
      const rows = settings().products.list.map((p) => h('tr', { class: p.hidden ? 'is-hidden' : '', dataset: { product: p.id } },
        h('td', { class: 'settings-name' }, sysDot(p), p.name, p.hidden ? h('span', { class: 'badge badge-readonly' }, 'מוסתר') : null),
        p.hidden ? h('td', { class: 'muted' }, '') : h('td', null, ownersCell(p)),
        productsReadOnly ? null : actionsCell(p, actions)));
      const skipped = root.VT.versionAccess.malformedOwners(settings());
      return h('div', { class: 'card settings-panel is-wide' }, h('h3', null, 'מערכות'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי אחראי מערכת פגומים דולגו: ' + skipped.join(', ')) : null,
        h('p', { class: 'muted settings-hint' }, 'לכל מערכת: אחראים (פותחים בה גירסאות ומנהלים את כולן; מינוי מוסיף ולא מחליף). כלל הסיכון ("בסיכון") נקבע בכל תבנית, בבונה התבניות.'),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table settings-systems' },
          h('thead', null, h('tr', null, h('th', { class: 'settings-name' }, 'מערכת'), h('th', null, 'אחראים'), productsReadOnly ? null : h('th', { class: 'settings-actions' }, 'פעולות'))),
          h('tbody', null, rows))) : h('p', { class: 'muted' }, 'אין מערכות'),
        productsReadOnly ? null : productForm(), errorLine(msgs.systems));
    }

    function draw() {
      root.VT.dom.mount(container,
        h('div', { class: 'view-header dash-head' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'הגדרות'), h('p', { class: 'view-subtitle muted' }, 'מערכות, תגיות, תפקידים, פרמטרים ותיקיות ייצוא. שינוי כאן חל על כל הגירסאות.')), status, h('span', { class: 'topbar-spacer' }),
          productsReadOnly && settingsReadOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null),
        h('div', { class: 'settings-grid' },
          systemsCard(),
          listCard('תגיות', SET.tagsOf(settings()), { readOnly: productsReadOnly, hint: 'לסינון ולקיבוץ במסך השחרורים.', onRename: guard('שינוי שם תגית', renameTag), onDelete: guard('מחיקת תגית', deleteTag), addForm: tagForm(), error: errorLine(msgs.tags) }),
          listCard('תפקידים', SET.positionsOf(settings()).list, { readOnly: settingsReadOnly, wide: true, idTip: true, onDelete: guard('מחיקת תפקיד', deleteRole), onRename: guard('שינוי שם תפקיד', renameRole), onToggle: guard('הסתרת תפקיד', (r) => { applyResult('roles', SET.positionsPath(settings()), SET.setRoleHidden(settings(), r.id, !r.hidden), ROLE_ERRORS); }), addForm: roleForm(), error: errorLine(msgs.roles) }),
          paramsCard(),
          root.VT.ui.settingsExportFolders.create({ session, ctx, readOnly: settingsReadOnly, onChange: updateStatus })),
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
