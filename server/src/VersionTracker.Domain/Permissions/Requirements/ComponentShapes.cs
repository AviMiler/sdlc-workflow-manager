// Content shapes of the component library (port of the content-check half of js/model/permissionsRequiredComponents.js): list entries, table rows and cells, field values, component defs, blocks (field groups and tables with their fields, columns and statuses), environments, whole new library files, a new template's list, a new version's list, and an archive copy's snapshot.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using static VersionTracker.Domain.Permissions.Requirements.ShapeChecks;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Same behaviour as the content checks of js/model/permissionsRequiredComponents.js.</summary>
    public static class ComponentShapes
    {
        private static readonly string[] EntryKeys = { "order", "hidden" };
        private static readonly string[] RecordKeys = { "blockId", "cells", "status", "order", "hidden" };
        private static readonly string[] DefKeys = { "name", "description", "hidden" };
        private static readonly string[] BlockKeys = { "type", "title", "order", "hidden", "config" };
        private static readonly string[] FieldKeys = { "id", "label", "type", "wide", "hidden", "options" };
        private static readonly string[] ColumnKeys = { "id", "label", "kind", "hidden", "options" };
        private static readonly string[] StatusKeys = { "id", "label", "hidden" };
        private static readonly string[] EnvKeys = { "label", "order", "hidden" };
        private static readonly string[] SnapshotKeys = { "at", "environments", "components" };
        /// <summary>The block types of js/model/componentBlocks.js BLOCK_TYPES.</summary>
        public static readonly string[] BlockTypes = { "fields", "table" };
        /// <summary>The field types of js/model/componentBlocks.js FIELD_TYPES.</summary>
        public static readonly string[] FieldTypes = { "text", "textarea", "number", "date", "person", "select", "link", "checkbox" };
        /// <summary>The column kinds of js/model/componentBlocks.js COLUMN_KINDS (the list_table kinds and a checkbox).</summary>
        public static readonly string[] ColumnKinds = { "text", "number", "date", "select", "person", "link", "bool" };
        private static readonly double[] Layouts = { 1, 2, 3 };
        private const int MaxStatuses = 50;
        private const int MaxFields = 100;
        private const int MaxColumns = 50;
        private const int MaxBlocks = 100;
        private const int MaxValue = 40000;
        private const int MaxCells = 100;
        private const int MaxText = 10000;

        /// <summary>entryOk: a list entry (template or version): exactly {order:number, hidden:boolean}.</summary>
        public static bool EntryOk(JsValue? c) => AllKeys(c, EntryKeys) && IsFiniteNumber(Js.Get(c, "order")) && IsBool(Js.Get(c, "hidden"));

        /// <summary>cellOk: empty (null), a boolean (a checkbox column), a finite number, a string (max 10000), or a link {url, label} of such strings.</summary>
        private static bool CellOk(JsValue? v)
        {
            if (v is JsNull || v is JsBoolean) return true;
            if (v is JsNumber) return IsFiniteNumber(v);
            if (v is JsString s) return s.Value.Length <= MaxText;
            return OnlyKeys(v, "url", "label") && ((JsObject)v!).Keys.All(k => ((JsObject)v).Get(k) is JsString t && t.Value.Length <= MaxText);
        }

        /// <summary>recordOk: exactly the row keys: a blk_ table (never changed once stored), cells keyed by col_ ids, a status per env_ id given as a sts_ id, a numeric order, hidden.</summary>
        public static bool RecordOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, RecordKeys)) return false;
            var r = (JsObject)c!;
            if (!IsId(r.Get("blockId"), "blk") || r.Get("cells") is not JsObject cells || r.Get("status") is not JsObject status || !IsFiniteNumber(r.Get("order")) || !IsBool(r.Get("hidden"))) return false;
            if (stored is JsObject && !Js.StrictEquals(Js.Get(stored, "blockId"), r.Get("blockId"))) return false;
            if (cells.Count > MaxCells || !cells.Keys.All(k => IsId(new JsString(k), "col") && CellOk(cells.Get(k)))) return false;
            return status.Keys.All(k => IsId(new JsString(k), "env") && IsId(status.Get(k), "sts"));
        }

        /// <summary>fieldValueOk: the value of a component field: exactly {data}, a plain object, JSON at most 40000 units.</summary>
        public static bool FieldValueOk(JsValue? c) => AllKeys(c, "data") && Js.Get(c, "data") is JsObject && JsonLength(c) <= MaxValue;

        /// <summary>defOk: a component def: a name, a description (max 2000), hidden.</summary>
        public static bool DefOk(JsValue? c) =>
            AllKeys(c, DefKeys) && NonBlank(Js.Get(c, "name")) && Js.Get(c, "description") is JsString d && d.Value.Length <= 2000 && IsBool(Js.Get(c, "hidden"));

        /// <summary>partsOk: a list of a block's config (fields, columns or statuses): an array of at most `max` entries passing `ok`, distinct ids, and every saved entry still there with the same `same` key (null for none).</summary>
        private static bool PartsOk(JsValue? list, JsValue? storedList, int max, Func<JsValue?, bool> ok, string? same)
        {
            if (list is not JsArray arr || arr.Count > max || !arr.Items.All(ok)) return false;
            var ids = arr.Items.Select(x => Js.Get(x, "id")).ToList();
            for (int i = 0; i < ids.Count; i++) if (ids.FindIndex(x => Js.StrictEquals(x, ids[i])) != i) return false;
            List<JsValue> was = storedList is JsArray w ? w.Items.Where(x => x is JsObject).ToList() : new List<JsValue>();
            return was.All(wv => arr.Items.Any(x => Js.StrictEquals(Js.Get(x, "id"), Js.Get(wv, "id")) && (same is null || Js.StrictEquals(Js.Get(x, same), Js.Get(wv, same)))));
        }

        /// <summary>fieldOk: a field of a field group: fld_ id, a label, a known type, optional wide / hidden flags, options only (and always) for a select.</summary>
        public static bool FieldOk(JsValue? f)
        {
            if (!OnlyKeys(f, FieldKeys) || !IsId(Js.Get(f, "id"), "fld") || !NonBlank(Js.Get(f, "label")) || !(Js.Get(f, "type") is JsString t && FieldTypes.Contains(t.Value))
                || !IsOptionalBool(f, "wide") || !IsOptionalBool(f, "hidden")) return false;
            return Js.IsString(Js.Get(f, "type"), "select") ? SideListRules.OptionsOk(Js.Get(f, "options")) : !Has(f, "options");
        }

        /// <summary>columnOk: a table column: col_ id, a label (string, max 200), a known kind, optional hidden, options only (and always) for a select.</summary>
        public static bool ColumnOk(JsValue? c)
        {
            if (!OnlyKeys(c, ColumnKeys) || !IsId(Js.Get(c, "id"), "col") || Js.Get(c, "label") is not JsString l || l.Value.Length > 200 || !(Js.Get(c, "kind") is JsString k && ColumnKinds.Contains(k.Value))
                || !IsOptionalBool(c, "hidden")) return false;
            return Js.IsString(Js.Get(c, "kind"), "select") ? SideListRules.OptionsOk(Js.Get(c, "options")) : !Has(c, "options");
        }

        /// <summary>statusOk: a table status: sts_ id, a label, optional hidden.</summary>
        public static bool StatusOk(JsValue? s) => OnlyKeys(s, StatusKeys) && IsId(Js.Get(s, "id"), "sts") && NonBlank(Js.Get(s, "label")) && IsOptionalBool(s, "hidden");

        /// <summary>blockOk: exactly the block keys: a known type (never changed once stored), a title (may be empty, max 200), order, hidden, and the type's config: a field group {layout 1-3, fields}; a table {columns, numbered, statuses}. Saved fields keep their type, saved columns their kind, and no saved field, column or status is dropped.</summary>
        public static bool BlockOk(JsValue? c, JsValue? stored)
        {
            if (!AllKeys(c, BlockKeys) || !(Js.Get(c, "type") is JsString type && BlockTypes.Contains(type.Value)) || Js.Get(c, "title") is not JsString title || title.Value.Length > 200
                || !IsFiniteNumber(Js.Get(c, "order")) || !IsBool(Js.Get(c, "hidden")) || Js.Get(c, "config") is not JsObject k) return false;
            JsObject? was = stored as JsObject;
            if (was is not null && !Js.StrictEquals(was.Get("type"), type)) return false;
            JsValue? wasCfg = was is not null && was.Get("config") is JsObject wc ? wc : new JsObject();
            if (type.Value == "fields")
                return AllKeys(k, "layout", "fields") && k.Get("layout") is JsNumber n && Layouts.Contains(n.Value) && PartsOk(k.Get("fields"), Js.Get(wasCfg, "fields"), MaxFields, FieldOk, "type");
            return AllKeys(k, "columns", "numbered", "statuses") && IsBool(k.Get("numbered")) && PartsOk(k.Get("columns"), Js.Get(wasCfg, "columns"), MaxColumns, ColumnOk, "kind")
                && PartsOk(k.Get("statuses"), Js.Get(wasCfg, "statuses"), MaxStatuses, StatusOk, null);
        }

        /// <summary>envOk: an environment: label, order, hidden.</summary>
        public static bool EnvOk(JsValue? c) => AllKeys(c, EnvKeys) && NonBlank(Js.Get(c, "label")) && IsFiniteNumber(Js.Get(c, "order")) && IsBool(Js.Get(c, "hidden"));

        /// <summary>componentDocOk: a sound new component file: schemaVersion 1, id = file name, a valid def, and (when present) a map of at most 100 sound blk_ blocks.</summary>
        public static bool ComponentDocOk(JsValue? doc, string file)
        {
            string? id = ComponentRules.ComponentIdOf(file);
            if (id is null || doc is not JsObject d || !Js.StrictEquals(d.Get("schemaVersion"), new JsNumber(1)) || !Js.IsString(d.Get("id"), id) || d.Get("def") is not JsObject def || !DefOk(ElementModel.ContentOf(def))) return false;
            if (!d.Has("blocks")) return true;
            return d.Get("blocks") is JsObject blocks && blocks.Count <= MaxBlocks && blocks.Keys.All(k => IsId(new JsString(k), "blk") && blocks.Get(k) is JsObject b && BlockOk(ElementModel.ContentOf(b), null));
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
