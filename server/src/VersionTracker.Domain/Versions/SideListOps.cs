// Writing a side list of a version (port of nextOrder, configFor, newList, contentOf and validate in js/model/sideLists.js; reading the lists is Dashboard/SideLists.cs): a new list (shared, or personal with its owner fixed at creation), the stored config of a table list, a list's own content, and the Hebrew problems of a name, type and columns as the notebook shows them.
using System;
using System.Linq;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>A new side list that is not stored yet: its id and the content to write at sidelist:&lt;Id&gt;.</summary>
    public sealed record NewSideList(string Id, JsObject Content);

    /// <summary>Side list writing.</summary>
    public static class SideListOps
    {
        /// <summary>nextOrder: the highest order over all lists (hidden ones too, personal lists of everybody) plus 10.</summary>
        public static double NextOrder(JsValue? doc) => SideLists.List(doc, includeHidden: true).Aggregate(0.0, (max, s) => Math.Max(max, s.Order)) + 10;

        /// <summary>configFor: the stored config: only the cleaned columns of a list_table, an empty object for every other type.</summary>
        public static JsObject ConfigFor(string? type, JsValue? config)
        {
            if (type != "list_table") return new JsObject();
            return Js.Obj(("columns", FieldConfigRules.CleanListConfig("list_table", Js.Obj(("columns", ColumnsOf(config)))).Get("columns")));
        }

        private static JsValue ColumnsOf(JsValue? config) => Js.Or(Js.Truthy(config) ? Js.Get(config, "columns") : null, new JsArray())!;

        /// <summary>newList: a new list with the next order; owner (a non-empty string) makes it personal, blank or absent = shared.</summary>
        public static NewSideList NewList(JsValue? doc, string? name, string? type, JsValue? config, string? owner, Func<double>? rng = null)
        {
            var content = Js.Obj(("name", Js.Trim(name ?? "")), ("type", type is null ? null : new JsString(type)), ("config", ConfigFor(type, config)), ("hidden", false), ("order", NextOrder(doc)));
            if (!string.IsNullOrEmpty(owner)) content.Set("owner", owner);
            return new NewSideList(IdFactory.NewId("lst", rng), content);
        }

        /// <summary>contentOf: a list element's own content (no rows, no metadata); a personal list keeps its owner so a rename or hide writes it back unchanged.</summary>
        public static JsObject ContentOf(JsValue el)
        {
            JsObject c = ElementModel.ContentOf(el);
            var content = Js.Obj(("name", c.Get("name")), ("type", c.Get("type")), ("config", c.Get("config") is JsObject cfg ? cfg : new JsObject()),
                ("hidden", Js.StrictEquals(c.Get("hidden"), JsBoolean.True)), ("order", c.Get("order")));
            if (c.Get("owner") is JsString owner && owner.Value.Length > 0) content.Set("owner", owner);
            return content;
        }

        /// <summary>validate: Hebrew problems of a name, a type and (for a table) its columns; empty = valid.</summary>
        public static System.Collections.Generic.List<string> Validate(string? name, JsValue? type, JsValue? config)
        {
            var errors = new System.Collections.Generic.List<string>();
            if (Js.Trim(name ?? "").Length == 0) errors.Add("יש להזין שם לרשימה");
            if (!ListRows.IsList(type)) errors.Add("יש לבחור סוג רשימה");
            else if (Js.IsString(type, "list_table"))
            {
                errors.AddRange(FieldConfigRules.ValidateListConfig("list_table", Js.Obj(("minRows", 1), ("columns", ColumnsOf(config)))));
            }
            return errors;
        }
    }
}
