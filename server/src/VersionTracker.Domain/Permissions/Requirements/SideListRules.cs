// Side-list requirement rules (port of the former js/model/permissionsRequiredSideLists.js): the content checks (incl. the set-once `owner` of a personal list, UI-level privacy only) and the member-or-manager tier of `sidelist:<lst_id>` and `sidelist:<lst_id>.entries.<row_id>` writes, the list_table column/option checks the component rules reuse, and the "new version starts without side lists" rule.
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using static VersionTracker.Domain.Permissions.Requirements.ShapeChecks;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>Same behaviour as the functions of the former js/model/permissionsRequiredSideLists.js.</summary>
    public static class SideListRules
    {
        private static readonly string[] ListKeys = { "name", "type", "config", "hidden", "order", "owner" };
        private static readonly string[] RowKeys = { "hidden", "order", "data" };
        private static readonly string[] ColumnKeys = { "id", "label", "kind", "hidden", "options" };
        private static readonly string[] OptionKeys = { "id", "label", "hidden" };
        private static readonly string[] Reserved = { "__proto__", "constructor", "prototype" };
        private const int MaxColumns = 100;
        private const int MaxOptions = 200;
        private static readonly Regex ColumnId = new Regex(@"^col_[a-z0-9]{8}\z", RegexOptions.CultureInvariant);
        private static readonly Regex OptionId = new Regex(@"^opt_[a-z0-9]{8}\z", RegexOptions.CultureInvariant);

        private static bool NoReserved(JsObject o) => o.Keys.All(k => !Reserved.Contains(k));

        /// <summary>optionsOk: an array (max 200) of plain {id, label, hidden?} with opt_ ids (the JS RegExp test coerces the id to a string) and string labels.</summary>
        public static bool OptionsOk(JsValue? options) =>
            options is JsArray a && a.Count <= MaxOptions
            && a.Items.All(o => OnlyKeys(o, OptionKeys) && OptionId.IsMatch(Js.ToJsString(Js.Get(o, "id"))) && Js.Get(o, "label") is JsString && IsOptionalBool(o, "hidden"));

        /// <summary>columnOk: one list_table column: only id (col_ + 8 base36), label, kind (a table kind), hidden, and options for a select column.</summary>
        public static bool ColumnOk(JsValue? c)
        {
            if (!OnlyKeys(c, ColumnKeys) || !NoReserved((JsObject)c!)) return false;
            if (Js.Get(c, "id") is not JsString id || !ColumnId.IsMatch(id.Value) || Js.Get(c, "label") is not JsString || !JsProps.Includes(ListRows.TableKinds, Js.Get(c, "kind")) || !IsOptionalBool(c, "hidden")) return false;
            return Js.IsString(Js.Get(c, "kind"), "select") ? OptionsOk(Js.Get(c, "options")) : !Has(c, "options");
        }

        /// <summary>
        /// configOk: no config at all for a type but list_table; for a table exactly {columns}: valid, distinct ids, a saved column (of `stored`, the stored config) keeps its kind unless it is dropped (permanent deletion).
        /// </summary>
        public static bool ConfigOk(JsValue? type, JsValue? config, JsValue? stored)
        {
            if (config is not JsObject cfg) return false;
            if (!Js.IsString(type, "list_table")) return cfg.Count == 0;
            if (!OnlyKeys(cfg, "columns") || cfg.Get("columns") is not JsArray columns || columns.Count > MaxColumns || !columns.Items.All(ColumnOk)) return false;
            List<JsValue?> ids = columns.Items.Select(c => Js.Get(c, "id")).ToList();
            for (int i = 0; i < ids.Count; i++) if (ids.FindIndex(x => Js.StrictEquals(x, ids[i])) != i) return false;
            JsValue? storedColumns = Js.Truthy(stored) ? Js.Get(stored, "columns") : null;
            IEnumerable<JsValue> was = storedColumns is JsArray sc ? sc.Items.Where(x => x is JsObject) : Enumerable.Empty<JsValue>();
            return was.All(s => columns.Items.All(c => !Js.StrictEquals(Js.Get(c, "id"), Js.Get(s, "id")) || Js.StrictEquals(Js.Get(c, "kind"), Js.Get(s, "kind"))));
        }

        /// <summary>ownerOk: `owner` is set once, honestly, at creation (equal to the saving user when known); on a stored list it can be neither added, changed nor removed.</summary>
        private static bool OwnerOk(JsObject c, JsValue? stored, Actor? actor)
        {
            if (stored is JsObject s) return c.Has("owner") == s.Has("owner") && (!c.Has("owner") || Js.StrictEquals(c.Get("owner"), s.Get("owner")));
            if (!c.Has("owner")) return true;
            if (c.Get("owner") is not JsString owner || Js.Trim(owner.Value).Length == 0) return false;
            return actor is null || string.IsNullOrEmpty(actor.Id) || owner.Value == actor.Id;
        }

        /// <summary>listContentOk: exactly the allowed keys, a non-blank name, one of the eight types (never changed from the stored one), valid config, typed hidden/order, an honest immutable owner.</summary>
        private static bool ListContentOk(JsValue? content, JsValue? stored, Actor? actor)
        {
            if (content is not JsObject c || !OnlyKeys(c, ListKeys) || !NoReserved(c)) return false;
            if (c.Get("name") is not JsString name || Js.Trim(name.Value).Length == 0 || c.Get("type") is not JsString type || !ListRows.IsList(type)) return false;
            if (!IsOptionalBool(c, "hidden") || (c.Has("order") && !IsFiniteNumber(c.Get("order")))) return false;
            if (stored is JsObject && !Js.StrictEquals(Js.Get(stored, "type"), type)) return false;
            if (!OwnerOk(c, stored, actor)) return false;
            return ConfigOk(type, c.Has("config") ? c.Get("config") : new JsObject(), stored is JsObject ? Js.Get(stored, "config") : JsNull.Instance);
        }

        /// <summary>rowContentOk: hidden, order and a plain data object, nothing else.</summary>
        private static bool RowContentOk(JsValue? c) =>
            OnlyKeys(c, RowKeys) && Has(c, "data") && Js.Get(c, "data") is JsObject && IsOptionalBool(c, "hidden") && (!Has(c, "order") || IsFiniteNumber(Js.Get(c, "order")));

        /// <summary>
        /// sideListRequirement: a write to a side list or one of its rows (a version file only) needs the member-or-manager tier on the STORED team; the content is checked first;
        /// a row needs its list (stored, or added in this very save).
        /// </summary>
        public static void SideListRequirement(RequiredResult res, string path, ParsedPath p, JsValue? entry, JsObject fresh, JsObject dirty, PermissionScope? scope, TeamIndex? team, Actor? actor)
        {
            JsValue? c = Js.Get(entry, "newContent");
            if (p.Kind == "sideList")
            {
                if (!ListContentOk(c, DocumentPaths.GetAt(fresh, path), actor)) { res.Refuse(path, "forbidden-content"); return; }
            }
            else
            {
                string listPath = "sidelist:" + p.ListId;
                JsValue? pending = dirty.Get(listPath);
                if (DocumentPaths.GetAt(fresh, listPath) is not JsObject && !(Js.Truthy(pending) && Js.Get(pending, "baseRev") is JsNull)) { res.Refuse(path, "unknown-path"); return; }
                if (!RowContentOk(c)) { res.Refuse(path, "forbidden-content"); return; }
            }
            res.Need(path, MemberOrManager(scope, team));
        }

        /// <summary>{tier:'member-or-manager', scope, team}.</summary>
        public static TierAlternative MemberOrManager(PermissionScope? scope, TeamIndex? team) => new TierAlternative("member-or-manager") { Scope = scope, Team = team };

        /// <summary>startsEmpty: sideLists is absent or an empty object (a new version starts without side lists).</summary>
        public static bool StartsEmpty(JsValue? doc) => !Has(doc, "sideLists") || (Js.Get(doc, "sideLists") is JsObject m && m.Count == 0);
    }
}
