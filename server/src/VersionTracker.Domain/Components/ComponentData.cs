// A component's data in a version (port of js/model/componentData.js): the values of its fields (`componentData.<cmp>.fields.<fld>` = {data, kind}, path `cmp:<cmp>.field:<fld>`) and the rows of its tables (`componentData.<cmp>.records.<rec>` = {blockId, cells, kinds, order, hidden}, path `cmp:<cmp>.rec:<rec>`), rows in order, row numbers, a new row at the end, and the kind each value was entered under (an older-kind value is frozen until edited under the new one).
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Components
{
    /// <summary>One table row of a component in a version: its stored element and normalized content.</summary>
    public sealed record ComponentRow(string Id, JsObject El, string BlockId, JsObject Cells, JsObject Kinds, double Order, bool Hidden)
    {
        /// <summary>The content to write for this row (keys in the order the page writes them).</summary>
        public JsObject Content() => Js.Obj(("blockId", BlockId), ("cells", Js.DeepClone(Cells)), ("kinds", Js.DeepClone(Kinds)), ("order", Order), ("hidden", Hidden));
    }

    /// <summary>Same behaviour as js/model/componentData.js.</summary>
    public static class ComponentData
    {
        /// <summary>ROW_PATH: the dirty path of a table row.</summary>
        public static string RowPath(string cmpId, string recId) => "cmp:" + cmpId + ".rec:" + recId;

        /// <summary>FIELD_PATH: the dirty path of a field's value.</summary>
        public static string FieldPath(string cmpId, string fieldId) => "cmp:" + cmpId + ".field:" + fieldId;

        private static double Num(JsValue? v) => v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : 0;

        /// <summary>mapOf: the stored map ('records' or 'fields') of a component (empty when absent).</summary>
        private static JsObject MapOf(JsValue? doc, string cmpId, string key)
        {
            JsValue? d = doc is JsObject o && o.Get("componentData") is JsObject all ? all.Get(cmpId) : null;
            return d is JsObject c && c.Get(key) is JsObject m ? m : new JsObject();
        }

        /// <summary>contentOf: a row element's content, normalized.</summary>
        public static ComponentRow Read(string id, JsObject el) => new ComponentRow(id, el, Js.ToJsString(Js.Or(el.Get("blockId"), new JsString(""))),
            el.Get("cells") is JsObject cells ? (JsObject)Js.DeepClone(cells)! : new JsObject(),
            el.Get("kinds") is JsObject kinds ? (JsObject)Js.DeepClone(kinds)! : new JsObject(),
            Num(el.Get("order")), Js.StrictEquals(el.Get("hidden"), JsBoolean.True));

        private static bool Sound(JsObject m, string id) => IdFactory.IsId(id, "rec") && m.Get(id) is JsObject el && el.Get("blockId") is JsString b && IdFactory.IsId(b.Value, "blk");

        /// <summary>rows: the rows of one table in order (order, creation time, id); damaged entries skipped; hidden ones on request.</summary>
        public static List<ComponentRow> Rows(JsValue? doc, string cmpId, string blockId, bool includeHidden = false)
        {
            JsObject m = MapOf(doc, cmpId, "records");
            string At(ComponentRow r) => Js.ToJsString(Js.Or(r.El.Get("at"), new JsString("")));
            return m.Keys.Where(id => Sound(m, id)).Select(id => Read(id, (JsObject)m.Get(id)!)).Where(r => r.BlockId == blockId).Where(r => includeHidden || !r.Hidden)
                .Select((r, i) => (r, i)).OrderBy(p => p.r.Order).ThenBy(p => At(p.r), StringComparer.Ordinal).ThenBy(p => p.r.Id, StringComparer.Ordinal).ThenBy(p => p.i).Select(p => p.r).ToList();
        }

        /// <summary>One sound row of the component by id (any table, hidden ones too), or null.</summary>
        public static ComponentRow? Row(JsValue? doc, string cmpId, string recId)
        {
            JsObject m = MapOf(doc, cmpId, "records");
            return Sound(m, recId) ? Read(recId, (JsObject)m.Get(recId)!) : null;
        }

        /// <summary>skippedCount: rows skipped as damaged (not an object, bad key, no block).</summary>
        public static int SkippedCount(JsValue? doc, string cmpId)
        {
            JsObject m = MapOf(doc, cmpId, "records");
            return m.Keys.Count(id => !Sound(m, id));
        }

        /// <summary>numbers: row id -> 1, 2, 3... over the rows of one table in order; hidden rows have none.</summary>
        public static Dictionary<string, int> Numbers(IEnumerable<ComponentRow> tableRows)
        {
            var output = new Dictionary<string, int>(StringComparer.Ordinal);
            int n = 0;
            foreach (ComponentRow r in tableRows) if (!r.Hidden) output[r.Id] = ++n;
            return output;
        }

        /// <summary>newRow: a new, empty row at the end of the table (not stored).</summary>
        public static NewPart NewRow(JsValue? doc, string cmpId, string blockId, Func<double>? rng = null)
        {
            double order = Rows(doc, cmpId, blockId, true).Aggregate(0.0, (m, r) => Math.Max(m, r.Order)) + 10;
            return new NewPart(IdFactory.NewId("rec", rng), Js.Obj(("blockId", blockId), ("cells", new JsObject()), ("kinds", new JsObject()), ("order", order), ("hidden", false)));
        }

        /// <summary>The kinds of a row after its cells changed: a cell written now (in written) takes the column's current kind (columnKinds: column id -> kind); an untouched cell keeps the kind it was entered under; a cell no longer there drops its kind (cells and kinds keep the same keys). Same rule as componentData.setCell.</summary>
        public static JsObject KindsAfter(JsObject cells, JsObject oldKinds, IEnumerable<string> written, IReadOnlyDictionary<string, string> columnKinds)
        {
            var writtenSet = new HashSet<string>(written, StringComparer.Ordinal);
            var kinds = new JsObject();
            foreach (string k in cells.Keys)
            {
                if (writtenSet.Contains(k) && columnKinds.TryGetValue(k, out string? now)) kinds.Set(k, now);
                else if (oldKinds.Get(k) is JsString old) kinds.Set(k, old.Value);
                else if (columnKinds.TryGetValue(k, out string? cur)) kinds.Set(k, cur);
            }
            return kinds;
        }

        /// <summary>frozenCellKind: the older kind a non-empty cell was entered under when it differs from the column's current kind (shown frozen until edited); null otherwise.</summary>
        public static string? FrozenCellKind(JsObject cells, JsObject kinds, string columnId, string columnKind)
        {
            JsValue? v = cells.Get(columnId);
            return kinds.Get(columnId) is JsString k && k.Value != columnKind && !ListRows.IsEmptyCell(v) ? k.Value : null;
        }

        /// <summary>The stored value element of a field (null when nothing was ever written).</summary>
        public static JsObject? ValueElement(JsValue? doc, string cmpId, string fieldId) => MapOf(doc, cmpId, "fields").Get(fieldId) as JsObject;

        /// <summary>valueOf: the stored value data of a field ({} when nothing was written).</summary>
        public static JsObject ValueOf(JsValue? doc, string cmpId, string fieldId) => ValueElement(doc, cmpId, fieldId)?.Get("data") as JsObject ?? new JsObject();

        /// <summary>valueKindOf: the field type the stored value was entered under (null when nothing was written).</summary>
        public static string? ValueKindOf(JsValue? doc, string cmpId, string fieldId) => Js.AsString(ValueElement(doc, cmpId, fieldId)?.Get("kind"));

        /// <summary>frozenFieldKind: the older field type a non-empty stored value was entered under when it differs from the field's current type (shown frozen until edited); null otherwise.</summary>
        public static string? FrozenFieldKind(JsValue? doc, string cmpId, JsValue field)
        {
            string id = Js.AsString(Js.Get(field, "id")) ?? "";
            string? k = ValueKindOf(doc, cmpId, id);
            return k is not null && k != Js.AsString(Js.Get(field, "type")) && ValueOf(doc, cmpId, id).Count > 0 ? k : null;
        }

        /// <summary>fieldItem: the field as a field item for editing under its current type: over its stored value, or empty when that value is frozen under an older type (componentBlocks.fieldItem).</summary>
        public static JsObject FieldItem(JsValue? doc, string cmpId, JsValue field) =>
            ComponentBlocks.FieldItem(field, FrozenFieldKind(doc, cmpId, field) is not null ? new JsObject() : ValueOf(doc, cmpId, Js.AsString(Js.Get(field, "id")) ?? ""));
    }
}
