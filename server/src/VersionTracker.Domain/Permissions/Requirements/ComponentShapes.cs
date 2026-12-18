// Content shapes of the component library (port of the content-check half of js/model/permissionsRequiredComponents.js): list entries, plan records and cells, general-info values and rows, component defs, sections, extra fields, statuses, environments, whole new library files, a new template's list, a new version's list, and an archive copy's snapshot.
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using static VersionTracker.Domain.Permissions.Requirements.ShapeChecks;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Same behaviour as the content checks of js/model/permissionsRequiredComponents.js.</summary>
    public static class ComponentShapes
    {
        private static readonly string[] EntryKeys = { "order", "hidden" };
        private static readonly string[] RecordKeys = { "sectionId", "cells", "responsible", "status", "order", "hidden" };
        private static readonly string[] DefKeys = { "kind", "name", "description", "hidden" };
        private static readonly string[] FieldKeys = { "label", "order", "hidden", "type", "config" };
        private static readonly string[] RowKeys = { "hidden", "order", "data" };
        private static readonly string[] SectionKeys = { "label", "order", "hidden", "columns" };
        private static readonly string[] StatusKeys = { "id", "label", "done", "hidden" };
        private static readonly string[] EnvKeys = { "label", "order", "hidden" };
        private static readonly string[] SnapshotKeys = { "at", "environments", "components" };
        private const int MaxStatuses = 50;
        private const int MaxFields = 100;
        private const int MaxValue = 40000;
        private const int MaxCells = 100;
        private const int MaxText = 10000;

        /// <summary>entryOk: a list entry (template or version): exactly {order:number, hidden:boolean}.</summary>
        public static bool EntryOk(JsValue? c) => AllKeys(c, EntryKeys) && IsFiniteNumber(Js.Get(c, "order")) && IsBool(Js.Get(c, "hidden"));

        /// <summary>cellOk: empty (null), a finite number, a string (max 10000), or a link {url, label} of such strings.</summary>
        private static bool CellOk(JsValue? v)
        {
            if (v is JsNull) return true;
            if (v is JsNumber) return IsFiniteNumber(v);
            if (v is JsString s) return s.Value.Length <= MaxText;
            return OnlyKeys(v, "url", "label") && ((JsObject)v!).Keys.All(k => ((JsObject)v).Get(k) is JsString t && t.Value.Length <= MaxText);
        }

        /// <summary>recordOk: exactly the record keys: a sec_ section (never changed once stored), cells keyed by col_ ids, a responsible user id or null, a status per env_ id given as a sts_ id, a numeric order, hidden.</summary>
        public static bool RecordOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, RecordKeys)) return false;
            var r = (JsObject)c!;
            if (!IsId(r.Get("sectionId"), "sec") || r.Get("cells") is not JsObject cells || r.Get("status") is not JsObject status || !IsFiniteNumber(r.Get("order")) || !IsBool(r.Get("hidden"))) return false;
            if (stored is JsObject && !Js.StrictEquals(Js.Get(stored, "sectionId"), r.Get("sectionId"))) return false;
            if (cells.Count > MaxCells || !cells.Keys.All(k => IsId(new JsString(k), "col") && CellOk(cells.Get(k)))) return false;
            if (!(r.Get("responsible") is JsNull || NonBlank(r.Get("responsible"), 64))) return false;
            return status.Keys.All(k => IsId(new JsString(k), "env") && IsId(status.Get(k), "sts"));
        }

        /// <summary>fieldValueOk: the value of a general-info field: exactly {data}, a plain object, JSON at most 40000 units.</summary>
        public static bool FieldValueOk(JsValue? c) => AllKeys(c, "data") && Js.Get(c, "data") is JsObject && JsonLength(c) <= MaxValue;

        /// <summary>fieldRowOk: one row of a list field: {hidden?, order?, data} with a plain data object, JSON at most 40000 units.</summary>
        public static bool FieldRowOk(JsValue? c) =>
            OnlyKeys(c, RowKeys) && Has(c, "data") && Js.Get(c, "data") is JsObject && (!Has(c, "hidden") || IsBool(Js.Get(c, "hidden"))) && (!Has(c, "order") || IsFiniteNumber(Js.Get(c, "order"))) && JsonLength(c) <= MaxValue;

        /// <summary>defOk: a component def: kind (known, never changed), a name, a description (max 2000), hidden.</summary>
        public static bool DefOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, DefKeys) || !ComponentCatalog.IsKnownKind(Js.Get(c, "kind")) || !NonBlank(Js.Get(c, "name")) || Js.Get(c, "description") is not JsString d || d.Value.Length > 2000 || !IsBool(Js.Get(c, "hidden"))) return false;
            return stored is not JsObject || Js.StrictEquals(Js.Get(stored, "kind"), Js.Get(c, "kind"));
        }

        /// <summary>sectionOk: a label, order, hidden, and table columns (the list_table rules: saved columns kept with their kind).</summary>
        public static bool SectionOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, SectionKeys) || !NonBlank(Js.Get(c, "label")) || !IsFiniteNumber(Js.Get(c, "order")) || !IsBool(Js.Get(c, "hidden"))) return false;
            return SideListRules.ConfigOk(new JsString("list_table"), ColumnsOnly(Js.Get(c, "columns")), stored is JsObject ? ColumnsOnly(Js.Get(stored, "columns")) : JsNull.Instance);
        }

        /// <summary>{columns: v} (an undefined value leaves the key out, as JSON would).</summary>
        private static JsObject ColumnsOnly(JsValue? columns)
        {
            var o = new JsObject();
            if (columns is not null) o.Set("columns", columns);
            return o;
        }

        /// <summary>fieldOk: an extra field of a general-info component: label, an allowed type (never changed once stored), order, hidden, and the type's config (only a select has one: its options).</summary>
        public static bool FieldOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, FieldKeys) || !NonBlank(Js.Get(c, "label")) || !JsProps.Includes(ComponentCatalog.ExtraTypes, Js.Get(c, "type")) || !IsFiniteNumber(Js.Get(c, "order")) || !IsBool(Js.Get(c, "hidden")) || Js.Get(c, "config") is not JsObject config) return false;
            if (stored is JsObject && !Js.StrictEquals(Js.Get(stored, "type"), Js.Get(c, "type"))) return false;
            return Js.IsString(Js.Get(c, "type"), "select") ? OnlyKeys(config, "options") && SideListRules.OptionsOk(config.Get("options")) : config.Count == 0;
        }

        /// <summary>statusesOk: {list} of sts_ entries with a label and a "done" flag (max 50), unique ids, saved ids never dropped, at least one visible.</summary>
        public static bool StatusesOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, "list") || Js.Get(c, "list") is not JsArray list || list.Count > MaxStatuses) return false;
            if (!list.Items.All(s => OnlyKeys(s, StatusKeys) && IsId(Js.Get(s, "id"), "sts") && NonBlank(Js.Get(s, "label")) && IsBool(Js.Get(s, "done")) && (!Has(s, "hidden") || IsBool(Js.Get(s, "hidden"))))) return false;
            var ids = list.Items.Select(s => ((JsString)Js.Get(s, "id")!).Value).ToList();
            for (int i = 0; i < ids.Count; i++) if (ids.IndexOf(ids[i]) != i) return false;
            if (!list.Items.Any(s => !Js.StrictEquals(Js.Get(s, "hidden"), JsBoolean.True))) return false;
            JsValue? storedList = stored is JsObject ? Js.Get(stored, "list") : null;
            return storedList is not JsArray was || was.Items.Where(x => x is JsObject).All(s => Js.Get(s, "id") is JsString id && ids.Contains(id.Value));
        }

        /// <summary>envOk: an environment: label, order, hidden.</summary>
        public static bool EnvOk(JsValue? c) => AllKeys(c, EnvKeys) && NonBlank(Js.Get(c, "label")) && IsFiniteNumber(Js.Get(c, "order")) && IsBool(Js.Get(c, "hidden"));

        /// <summary>componentDocOk: a sound new component file: schemaVersion 1, id = file name, a valid def / extra fields (form only) / sections / statuses.</summary>
        public static bool ComponentDocOk(JsValue? doc, string file)
        {
            string? id = ComponentRules.ComponentIdOf(file);
            if (id is null || doc is not JsObject d || !Js.StrictEquals(d.Get("schemaVersion"), new JsNumber(1)) || !Js.IsString(d.Get("id"), id) || d.Get("def") is not JsObject def || !DefOk(ElementModel.ContentOf(def), null)) return false;
            if (d.Has("fields"))
            {
                if (!Js.IsString(ElementModel.ContentOf(def).Get("kind"), "form") || d.Get("fields") is not JsObject fields || fields.Count > MaxFields
                    || !fields.Keys.All(k => IsId(new JsString(k), "fld") && fields.Get(k) is JsObject f && FieldOk(ElementModel.ContentOf(f), null))) return false;
            }
            if (d.Has("sections") && (d.Get("sections") is not JsObject sections || !sections.Keys.All(k => IsId(new JsString(k), "sec") && sections.Get(k) is JsObject s && SectionOk(ElementModel.ContentOf(s), null)))) return false;
            return !d.Has("statuses") || (d.Get("statuses") is JsObject st && StatusesOk(ElementModel.ContentOf(st), null));
        }

        /// <summary>environmentsDocOk: schemaVersion 1 and sound environments.</summary>
        public static bool EnvironmentsDocOk(JsValue? doc)
        {
            if (doc is not JsObject d || !Js.StrictEquals(d.Get("schemaVersion"), new JsNumber(1)) || (d.Has("environments") && d.Get("environments") is not JsObject)) return false;
            JsValue m = Js.Or(d.Get("environments"), () => new JsObject())!;
            return Js.OwnKeys(m).All(k => IsId(new JsString(k), "env") && Js.Get(m, k) is JsObject e && EnvOk(ElementModel.ContentOf(e)));
        }

        /// <summary>templateDocOk: a new template's component list (when present) is a map of sound entries keyed by cmp_ ids.</summary>
        public static bool TemplateDocOk(JsValue? doc)
        {
            if (!Has(doc, "components")) return true;
            JsValue? m = Js.Get(doc, "components");
            return m is JsObject map && map.Keys.All(k => IsId(new JsString(k), "cmp") && map.Get(k) is JsObject e && EntryOk(ElementModel.ContentOf(e)));
        }

        /// <summary>newVersionOk: a new version's list is exactly the template's visible entries (`want`, versionComponents.visibleContent of the template), with no records and no snapshot.</summary>
        public static bool NewVersionOk(JsValue? doc, JsValue? want)
        {
            if (Has(doc, "componentSnapshot")) return false;
            if (Has(doc, "componentData") && !(Js.Get(doc, "componentData") is JsObject cd && cd.Count == 0)) return false;
            JsValue? m = Has(doc, "components") ? Js.Get(doc, "components") : new JsObject();
            if (m is not JsObject map) return false;
            JsValue wantMap = Js.Or(want, () => new JsObject())!;
            if (map.Count != Js.OwnKeys(wantMap).Count) return false;
            return map.Keys.All(k => Has(want, k) && map.Get(k) is JsObject e && ElementModel.ContentEquals(ElementModel.ContentOf(e), Js.Get(want, k)));
        }

        /// <summary>snapshotOk: an archived version's componentSnapshot has the expected shape {at, environments:[], components:{cmp_ -&gt; definition}}.</summary>
        public static bool SnapshotOk(JsValue? snap)
        {
            if (!OnlyKeys(snap, SnapshotKeys) || Js.Get(snap, "at") is not JsString || Js.Get(snap, "environments") is not JsArray || Js.Get(snap, "components") is not JsObject components) return false;
            return components.Keys.All(k => IsId(new JsString(k), "cmp") && components.Get(k) is JsObject);
        }
    }
}
