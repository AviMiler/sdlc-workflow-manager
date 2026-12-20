// A component's data in a version (port of js/model/componentData.js): the values of its fields (`componentData.<cmp>.fields.<fld>` = {data}, path `cmp:<cmp>.field:<fld>`) and the rows of its tables (`componentData.<cmp>.records.<rec>` = {blockId, cells, status, order, hidden}, path `cmp:<cmp>.rec:<rec>`; status = a status id per environment), rows in order, row numbers, a new row at the end, and a row's status in an environment.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>One table row of a component in a version: its stored element and normalized content.</summary>
    public sealed record ComponentRow(string Id, JsObject El, string BlockId, JsObject Cells, JsObject Status, double Order, bool Hidden)
    {
        /// <summary>The content to write for this row (keys in the order the page writes them).</summary>
        public JsObject Content() => Js.Obj(("blockId", BlockId), ("cells", Js.DeepClone(Cells)), ("status", Js.DeepClone(Status)), ("order", Order), ("hidden", Hidden));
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
            el.Get("status") is JsObject st ? (JsObject)Js.DeepClone(st)! : new JsObject(), Num(el.Get("order")), Js.StrictEquals(el.Get("hidden"), JsBoolean.True));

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
            return new NewPart(IdFactory.NewId("rec", rng), Js.Obj(("blockId", blockId), ("cells", new JsObject()), ("status", new JsObject()), ("order", order), ("hidden", false)));
        }

        private static JsArray Statuses(JsValue? block) => Js.Get(Js.Get(block, "config"), "statuses") as JsArray ?? new JsArray();

        /// <summary>statusOf: the row's status in an environment: the stored one when the table still defines it (hidden statuses too), else the first visible status; null when the table has none.</summary>
        public static string? StatusOf(JsValue? block, JsObject rowStatus, string envId)
        {
            JsValue? s = rowStatus.Get(envId);
            if (Js.Truthy(s) && Statuses(block).Items.Any(x => Js.StrictEquals(Js.Get(x, "id"), s))) return Js.AsString(s);
            List<JsObject> v = ComponentBlocks.VisibleStatuses(block);
            return v.Count > 0 ? Js.AsString(v[0].Get("id")) : null;
        }

        /// <summary>statusLabel: the label of a status of the table ('' for none).</summary>
        public static string StatusLabel(JsValue? block, string? statusId) =>
            Statuses(block).Items.FirstOrDefault(x => statusId is not null && Js.IsString(Js.Get(x, "id"), statusId)) is JsValue s ? Js.ToJsString(Js.Get(s, "label")) : "";

        /// <summary>The stored value element of a field (null when nothing was ever written).</summary>
        public static JsObject? ValueElement(JsValue? doc, string cmpId, string fieldId) => MapOf(doc, cmpId, "fields").Get(fieldId) as JsObject;

        /// <summary>valueOf: the stored value data of a field ({} when nothing was written).</summary>
        public static JsObject ValueOf(JsValue? doc, string cmpId, string fieldId) => ValueElement(doc, cmpId, fieldId)?.Get("data") as JsObject ?? new JsObject();

        /// <summary>fieldItem: the field as a field item over its stored value (componentBlocks.fieldItem).</summary>
        public static JsObject FieldItem(JsValue? doc, string cmpId, JsValue field) => ComponentBlocks.FieldItem(field, ValueOf(doc, cmpId, Js.AsString(Js.Get(field, "id")) ?? ""));
    }
}
