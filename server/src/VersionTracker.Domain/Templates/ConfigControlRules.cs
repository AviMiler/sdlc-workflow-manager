// Server-side enforcement of the config controls the field-type catalog advertises (integer / minimum of a number, membership in a select's options, multiselect minimum within the visible options, person role as a known position): stricter than the page's fieldConfig.validate, used by the template validator only.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Templates
{
    /// <summary>Extra problems for a cleaned field config, from the ConfigControl definitions of <see cref="FieldTypeCatalog"/>. List types are skipped (fieldConfig/listTypes already validate minRows).</summary>
    public static class ConfigControlRules
    {
        /// <summary>Hebrew problems of a cleaned config for the type; positions = PositionsOf(settings) (id -> hidden).</summary>
        public static List<string> Validate(string? type, JsValue? config, IReadOnlyDictionary<string, bool> positions)
        {
            var errors = new List<string>();
            FieldType? def = FieldTypeCatalog.Get(type);
            if (def is null || FieldTypeCatalog.ListTypes.Contains(def.Id)) return errors;
            foreach (ConfigControl control in def.Controls)
            {
                JsValue? value = Js.Get(config, control.Key);
                if (value is null || value is JsNull) continue;
                switch (control.Kind)
                {
                    case "number":
                        if (value is not JsNumber n || double.IsNaN(n.Value) || double.IsInfinity(n.Value)) errors.Add(control.Label + ": חייב להיות מספר");
                        else if (control.Int && System.Math.Floor(n.Value) != n.Value) errors.Add(control.Label + ": חייב להיות מספר שלם");
                        else if (control.Min is double min && n.Value < min) errors.Add(control.Label + ": חייב להיות " + min.ToString(System.Globalization.CultureInfo.InvariantCulture) + " לפחות");
                        break;
                    case "select":
                        if (control.Options is not null && !(value is JsString s && control.Options.Any(o => o.Id == s.Value)))
                            errors.Add(control.Label + ": הערך חייב להיות אחד מ " + string.Join(", ", control.Options.Select(o => o.Id)));
                        break;
                    case "role":
                        if (!(value is JsString r && positions.TryGetValue(r.Value, out bool hidden) && !hidden)) errors.Add(control.Label + ": התפקיד אינו קיים בהגדרות או מוסתר");
                        break;
                }
            }
            if (def.Id == "multiselect" && Js.Get(config, "min") is JsNumber m && m.Value >= 1)
            {
                int visible = Js.ArrayOrEmpty(Js.Get(config, "options"), "options").Items.Count(o => !Js.Truthy(Js.Get(o, "hidden")));
                if (m.Value > visible) errors.Add("מינימום הבחירות גדול ממספר האפשרויות");
            }
            return errors;
        }
    }
}
