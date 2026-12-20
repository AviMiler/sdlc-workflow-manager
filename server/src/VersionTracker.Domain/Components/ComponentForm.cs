// The general-info ("form") component's library rules (port of fieldProblems, defaultConfig, typeLabel and isBaseId of js/model/componentForm.js, plus the fixed base's groups and ids as data): the checks of an extra field definition and what each extra field type starts with.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Components
{
    /// <summary>Same behaviour as the library half of js/model/componentForm.js.</summary>
    public static class ComponentForm
    {
        /// <summary>The ids of the three editable base fields, the same in every general-info component (componentForm.BASE).</summary>
        public static readonly (string Name, string Id)[] BaseIds = { ("purpose", "fld_basepurp"), ("links", "fld_baselnks"), ("risks", "fld_baserisk") };

        /// <summary>The four base groups in display order (componentForm.GROUPS): id and Hebrew label.</summary>
        public static readonly (string Id, string Label)[] Groups = { ("purpose", "מטרה ותיאור"), ("dates", "תאריכים ואחראים"), ("links", "קישורים"), ("risks", "הערות וסיכונים") };

        private static bool NonBlank(JsValue? v) => v is JsString s && Js.Trim(s.Value).Length > 0;

        /// <summary>fieldProblems: Hebrew problems of an extra field {label, type, config} that block saving; empty = valid.</summary>
        public static List<string> FieldProblems(JsValue content)
        {
            var output = new List<string>();
            if (!NonBlank(Js.Get(content, "label"))) output.Add("לשדה חייב להיות שם");
            JsValue? type = Js.Get(content, "type");
            if (!JsProps.Includes(ComponentCatalog.ExtraTypes, type)) output.Add("סוג שדה לא נתמך");
            if (Js.IsString(type, "select") && !JsProps.Items(Js.Get(content, "config") is JsObject cfg ? cfg.Get("options") : null).Any(o => !Js.Truthy(Js.Get(o, "hidden")) && NonBlank(Js.Get(o, "label"))))
                output.Add("בשדה בחירה יש להגדיר לפחות אפשרות אחת");
            return output;
        }

        /// <summary>defaultConfig: the config a new extra field of that type starts with ({options: []} for a select, {} otherwise).</summary>
        public static JsObject DefaultConfig(string type) => type == "select" ? Js.Obj(("options", new JsArray())) : new JsObject();

        /// <summary>typeLabel: the Hebrew label of an extra field type (the raw string when unknown).</summary>
        public static string TypeLabel(string type) => FieldTypeCatalog.Get(type)?.Label ?? type;

        /// <summary>isBaseId: one of the three editable base fields' ids.</summary>
        public static bool IsBaseId(string id) => BaseIds.Any(b => b.Id == id);
    }
}
