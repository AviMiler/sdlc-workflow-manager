// Per-field-type config editors: renders the controls described by VT.fieldConfig.schemaFor(type) and edits a draft config object in place; removed saved options/entries are hidden, and can also be deleted. Also exports renderColumns (the table-column editor alone, for the side lists panel) and renderOptions (a select's options alone, for the component builder's fields); the column editor takes env.columnKinds (the component tables add a checkbox kind).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const FC = root.VT.fieldConfig;
  const C = root.VT.ui.controls;

  /**
   * @typedef {Object} ConfigEnv
   * @property {{id:string,name:string,hidden?:boolean}[]} roles all roles from settings (hidden ones are shown only when already selected)
   * @property {(entryId:string)=>boolean} [isSaved] true if the option/entry exists in the saved field (removing it then hides it);
   *   default: entries present when the editor opened count as saved
   * @property {()=>void} [changed] called after a confirmed permanent delete: it happens after the dialog, so the host gets no click/change event for it
   */

  /** Permanent delete of a saved option / entry / column: confirmed, then `drop` removes it from the draft (it is gone when the form is saved). */
  function erase(env, what, drop) {
    root.VT.ui.permanentDelete.confirm('מחיקה', what, 'ערכים שנבחרו או מולאו בו נמחקים איתו. המחיקה תתבצע בשמירה.').then((ok) => {
      if (!ok) return;
      drop();
      if (env.changed) env.changed();
    });
  }

  const eraseButton = (label, onClick) => h('button', { type: 'button', class: 'btn btn-small btn-ghost', 'aria-label': 'מחיקה לצמיתות: ' + label, onClick }, 'מחיקה');

  /** Takes a deleted id out of the other lists of a config that point at it (e.g. the "done" options). */
  function forget(config, id) {
    Object.keys(config).forEach((k) => { if (Array.isArray(config[k]) && config[k].indexOf(id) !== -1) config[k] = config[k].filter((x) => x !== id); });
  }

  const roleChoices = (env, selected) => env.roles.filter((r) => !r.hidden || selected.indexOf(r.id) !== -1);

  function roleSelect(ctl, config, env) {
    return C.row(ctl.label, C.roleSelect(env.roles, config[ctl.key] || null, (v) => { config[ctl.key] = v; }, ctl.required ? '(בחרו תפקיד)' : '(ללא הגבלה)'));
  }

  function rolesChecks(ctl, config, env) {
    const selected = () => config[ctl.key] || [];
    const boxes = roleChoices(env, selected()).map((r) => C.checkbox(r.name, selected().indexOf(r.id) !== -1, (on) => {
      config[ctl.key] = on ? selected().concat([r.id]) : selected().filter((x) => x !== r.id);
    }));
    return C.row(ctl.label, h('div', { class: 'check-group' }, boxes));
  }

  /**
   * Editable list of {id,label} (checklist entries, select options) with add, remove/restore and reorder; calls refresh() after structural
   * changes. Removing a saved entry sets hidden:true (restorable) so existing values stay readable;
   * "מחיקה" deletes it for good (FIELD_TYPES); an entry that was never saved is dropped outright.
   */
  function listEditor(ctl, type, config, refresh, env) {
    const host = h('div', { class: 'list-editor' });
    const list = () => { config[ctl.key] = config[ctl.key] || []; return config[ctl.key]; };
    const atOpen = {};
    list().forEach((e) => { atOpen[e.id] = true; });
    const isSaved = env.isSaved || ((id) => !!atOpen[id]);
    const changed = () => { draw(); refresh(); };
    function swap(i, j) {
      const l = list();
      if (j < 0 || j >= l.length) return;
      const t = l[i]; l[i] = l[j]; l[j] = t;
      changed();
    }
    function remove(i) {
      const entry = list()[i];
      if (isSaved(entry.id)) entry.hidden = true;
      else list().splice(i, 1);
      changed();
    }
    function restore(entry) {
      delete entry.hidden;
      changed();
    }
    const small = (label, onClick, aria) => h('button', { type: 'button', class: 'btn btn-small btn-ghost', 'aria-label': aria || null, title: aria || null, onClick }, label);
    function draw() {
      const rows = list().map((entry, i) => h('div', { class: 'list-row' + (entry.hidden ? ' is-hidden' : '') },
        C.text(entry.label, (v) => { entry.label = v; refresh(); }, { placeholder: 'תווית', disabled: !!entry.hidden }),
        small('↑', () => swap(i, i - 1), 'למעלה'),
        small('↓', () => swap(i, i + 1), 'למטה'),
        entry.hidden ? small('שחזור', () => restore(entry)) : C.removeButton({ onClick: () => remove(i) }),
        isSaved(entry.id) ? eraseButton(entry.label || '', () => erase(env, 'את "' + (entry.label || '') + '"', () => { list().splice(list().indexOf(entry), 1); forget(config, entry.id); changed(); })) : null,
        entry.hidden ? h('span', { class: 'muted' }, 'מוסתר') : null));
      const add = h('button', { type: 'button', class: 'btn btn-small', onClick: () => { list().push(FC.newEntry(type, ctl.key)); changed(); } }, '+ הוספה');
      root.VT.dom.mount(host, rows, add);
    }
    draw();
    return C.row(ctl.label, host);
  }

  const COLUMN_KINDS = [
    { id: 'text', label: 'טקסט' }, { id: 'number', label: 'מספר' }, { id: 'date', label: 'תאריך' },
    { id: 'select', label: 'בחירה' }, { id: 'person', label: 'אדם' }, { id: 'link', label: 'קישור' }
  ];

  /**
   * Editor of a list_table's columns: label, kind (locked once the column is saved, unless env.kindEditable: a component table, whose saved options are then kept on a non-select kind), reorder, remove/restore, and for a select column its options
   * (the list editor above). Removing a saved column hides it (its cells stay in the rows) and "מחיקה" deletes it with them; an unsaved one is dropped.
   */
  function columnsEditor(ctl, config, refresh, env) {
    const host = h('div', { class: 'columns-editor' });
    const list = () => { config[ctl.key] = config[ctl.key] || []; return config[ctl.key]; };
    const atOpen = {};
    list().forEach((c) => { atOpen[c.id] = true; (c.options || []).forEach((o) => { atOpen[o.id] = true; }); });
    const isSaved = env.isSaved || ((id) => !!atOpen[id]);
    const nested = Object.assign({}, env, { isSaved });
    const changed = () => { draw(); refresh(); };
    function swap(i, j) {
      const l = list();
      if (j < 0 || j >= l.length) return;
      const t = l[i]; l[i] = l[j]; l[j] = t;
      changed();
    }
    function setKind(col, kind) {
      col.kind = kind;
      if (kind === 'select') col.options = col.options || [];
      else if (!env.kindEditable || !(col.options || []).some((o) => isSaved(o.id))) delete col.options; // a component table keeps saved options (frozen select cells, switching back)
      changed();
    }
    const small = (label, onClick, aria) => h('button', { type: 'button', class: 'btn btn-small btn-ghost', 'aria-label': aria || null, title: aria || null, onClick }, label);
    function draw() {
      const rows = list().map((col, i) => {
        const hidden = !!col.hidden;
        const head = h('div', { class: 'col-head' },
          C.text(col.label, (v) => { col.label = v; refresh(); }, { placeholder: 'שם העמודה', disabled: hidden, 'aria-label': 'שם העמודה' }),
          C.select(env.columnKinds || COLUMN_KINDS, col.kind, (v) => setKind(col, v), { disabled: hidden || (isSaved(col.id) && !env.kindEditable) }),
          small('↑', () => swap(i, i - 1), 'למעלה'),
          small('↓', () => swap(i, i + 1), 'למטה'),
          hidden ? small('שחזור', () => { delete col.hidden; changed(); }) : C.removeButton({ onClick: () => {
            if (isSaved(col.id)) col.hidden = true; else list().splice(i, 1);
            changed();
          } }),
          isSaved(col.id) ? eraseButton(col.label || '', () => erase(env, 'את העמודה "' + (col.label || '') + '"', () => { list().splice(list().indexOf(col), 1); changed(); })) : null,
          hidden ? h('span', { class: 'muted' }, 'מוסתר') : null);
        const options = col.kind === 'select' && !hidden ? h('div', { class: 'col-options' }, listEditor({ key: 'options', label: 'אפשרויות', idPrefix: 'opt' }, 'list_table', col, refresh, nested)) : null;
        return h('div', { class: 'col-row' + (hidden ? ' is-hidden' : '') }, head, options);
      });
      const add = h('button', { type: 'button', class: 'btn btn-small', onClick: () => { list().push(root.VT.listTypes.newColumn('text')); changed(); } }, '+ עמודה');
      root.VT.dom.mount(host, rows, add);
    }
    draw();
    return C.row(ctl.label, host);
  }

  /** Checkboxes over the options currently defined in config.options; redrawn through the returned refresh(). */
  function optionSubset(ctl, config) {
    const host = h('div', { class: 'check-group' });
    const draw = () => {
      const chosen = config[ctl.key] || [];
      const boxes = (config.options || []).filter((o) => String(o.label || '').trim() !== '' && (!o.hidden || chosen.indexOf(o.id) !== -1)).map((o) => C.checkbox(o.label, chosen.indexOf(o.id) !== -1, (on) => {
        const now = config[ctl.key] || [];
        config[ctl.key] = on ? now.concat([o.id]) : now.filter((x) => x !== o.id);
      }));
      root.VT.dom.mount(host, boxes.length ? boxes : h('span', { class: 'muted' }, 'הגדירו קודם אפשרויות'));
    };
    draw();
    return { el: C.row(ctl.label, host), redraw: draw };
  }

  function numberControl(ctl, config) {
    return C.row(ctl.label, C.numberInput(config[ctl.key], (n) => { config[ctl.key] = n; }, { int: ctl.int, min: ctl.min, max: ctl.max }));
  }

  /**
   * Renders the config editor for one field type. `config` is a draft object that is edited in place.
   * @param {string} type field type id @param {Object} config draft config (starts from FieldTypes.defaultConfig or the saved config)
   * @param {ConfigEnv} env
   * @returns {HTMLElement}
   */
  function render(type, config, env) {
    const host = h('div', { class: 'config-editor' });
    const dependents = [];
    const refresh = () => dependents.forEach((fn) => fn());
    FC.schemaFor(type).forEach((ctl) => {
      let el;
      if (ctl.kind === 'bool') el = C.checkbox(ctl.label, !!config[ctl.key], (v) => { config[ctl.key] = v; });
      else if (ctl.kind === 'text') el = C.row(ctl.label, C.text(config[ctl.key], (v) => { config[ctl.key] = v; }, ctl.ltr ? { class: 'ltr' } : {}));
      else if (ctl.kind === 'textarea') el = C.row(ctl.label, C.textarea(config[ctl.key], (v) => { config[ctl.key] = v; }));
      else if (ctl.kind === 'number') el = numberControl(ctl, config);
      else if (ctl.kind === 'role') el = roleSelect(ctl, config, env);
      else if (ctl.kind === 'roles') el = rolesChecks(ctl, config, env);
      else if (ctl.kind === 'select') el = C.row(ctl.label, C.select(ctl.options, config[ctl.key], (v) => { config[ctl.key] = v; }));
      else if (ctl.kind === 'entries' || ctl.kind === 'options') el = listEditor(ctl, type, config, refresh, env);
      else if (ctl.kind === 'columns') el = columnsEditor(ctl, config, refresh, env);
      else if (ctl.kind === 'optionSubset') { const sub = optionSubset(ctl, config); dependents.push(sub.redraw); el = sub.el; }
      else throw new Error('configEditors: unknown control kind ' + ctl.kind);
      host.appendChild(el);
    });
    return host;
  }

  /**
   * The list_table columns editor alone (the side lists have no minRows / "no content" settings): the very editor of the builder.
   * @param {{columns?:Object[]}} config draft edited in place @param {ConfigEnv & {columnKinds?:{id:string,label:string}[]}} env columnKinds: the kinds offered (default: the list_table kinds; a component table adds a checkbox); kindEditable: a saved column's kind may change (component tables) @param {()=>void} [refresh] called after each structural change @returns {HTMLElement}
   */
  function renderColumns(config, env, refresh) {
    return columnsEditor({ key: 'columns', label: 'עמודות' }, config, refresh || (() => {}), env);
  }

  /**
   * The options editor of a select field alone (no "done" subset): add, rename, reorder, remove, restore or delete.
   * @param {{options?:Object[]}} config draft edited in place @param {ConfigEnv} env @param {()=>void} [refresh] called after each structural change @returns {HTMLElement}
   */
  function renderOptions(config, env, refresh) {
    return listEditor({ key: 'options', label: 'אפשרויות', idPrefix: 'opt' }, 'select', config, refresh || (() => {}), env);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.configEditors = { render, renderColumns, renderOptions };
})(window);
