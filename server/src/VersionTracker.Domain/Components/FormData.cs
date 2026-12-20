// The values of a general-info ("form") component in a version (port of PATH, ENTRY_PATH, holderOf, itemOf, visibleExtras and BASE_FIELDS of js/model/componentForm.js): the three editable base fields with their fixed ids, a stored field value read as a field item (so the field-type engine and the list-row rules apply unchanged), and the visible extra fields of a definition.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;

namespace VersionTracker.Domain.Components
{
    /// <summary>A field of a general-info component: a base field or an extra field of the definition.</summary>
    public sealed record FormField(string Id, string Group, string Label, string Type, JsObject Config, bool IsBase);

    /// <summary>Same behaviour as the version half of js/model/componentForm.js.</summary>
    public static class FormData
    {
        /// <summary>The base fields a version edits (BASE_FIELDS): purpose text, links and risks, with their group.</summary>
        public static readonly IReadOnlyList<FormField> BaseFields = new[]
        {
            new FormField("fld_basepurp", "purpose", "מטרה ותיאור הגירסה", "textarea", Js.Obj(("rows", 3)), true),
            new FormField("fld_baselnks", "links", "קישורים", "list_links", new JsObject(), true),
            new FormField("fld_baserisk", "risks", "סיכונים ובעיות", "list_risks", new JsObject(), true)
        };

        /// <summary>PATH: the dirty path of a field's value (not for a list field).</summary>
        public static string Path(string cmpId, string fieldId) => "cmp:" + cmpId + ".field:" + fieldId;

        /// <summary>ENTRY_PATH: the dirty path of one row of a list field.</summary>
        public static string EntryPath(string cmpId, string fieldId, string rowId) => Path(cmpId, fieldId) + ".entries." + rowId;

        /// <summary>holderOf: the stored holder of a field (value element, or {entries} of a list field); null when nothing was ever written.</summary>
        public static JsObject? HolderOf(JsValue? doc, string cmpId, string fieldId)
        {
            JsValue? d = Js.Truthy(doc) && Js.Get(doc, "componentData") is JsObject all ? all.Get(cmpId) : null;
            return d is JsObject o && o.Get("fields") is JsObject fields && fields.Get(fieldId) is JsObject h ? h : null;
        }

        /// <summary>itemOf: the field as a field item {id, def:{type,label,config}, value:{data, entries}}.</summary>
        public static JsObject ItemOf(JsValue? doc, string cmpId, FormField field)
        {
            JsObject? h = HolderOf(doc, cmpId, field.Id);
            bool isList = ListRows.IsList(new JsString(field.Type));
            return Js.Obj(("id", field.Id), ("def", Js.Obj(("type", field.Type), ("label", field.Label), ("config", Js.DeepClone(field.Config)))),
                ("value", Js.Obj(("data", !isList && h is not null && h.Get("data") is JsObject data ? data : new JsObject()), ("entries", isList && h is not null && h.Get("entries") is JsObject entries ? entries : new JsObject()))));
        }

        /// <summary>visibleExtras: a definition's visible extra fields in order.</summary>
        public static List<FormField> VisibleExtras(JsObject def) =>
            ((JsArray)def.Get("fields")!).Items.OfType<JsObject>().Where(f => !Js.Truthy(f.Get("hidden")))
                .Select(f => new FormField(Js.AsString(f.Get("id"))!, "extra", Js.ToJsString(f.Get("label")), Js.ToJsString(f.Get("type")), f.Get("config") as JsObject ?? new JsObject(), false)).ToList();

        /// <summary>The fields a version edits in a general-info component: the three base fields, then the visible extra fields.</summary>
        public static List<FormField> EditableFields(JsObject def) => BaseFields.Concat(VisibleExtras(def)).ToList();
    }
}
