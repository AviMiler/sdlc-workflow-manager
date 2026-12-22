// Creating a version from a template (port of createVersionFromTemplate, itemFromTemplate, stageFromTemplate, versionFileName, findDuplicate in js/model/versions.js and validateNewVersion in js/model/versionEdit.js).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Domain.Versions
{
    /// <summary>A loaded version file as findDuplicate reads it: State 'ok' with Doc, or another state.</summary>
    public sealed record VersionFileEntry(string File, string State, JsObject? Doc);

    /// <summary>Same behaviour as the JS functions named above.</summary>
    public static class VersionFactory
    {
        private static readonly string[] MetaFields = { "name", "versionNumber", "productId", "tags", "plannedRelease", "jiraLink", "notes", "status" };

        // /[\\/:*?"<>|\s\x00-\x1f]/ with JS's own \s (not .NET's, which differs at U+0085 and U+FEFF)
        private static readonly Regex IllegalInFileName = new Regex("[\\\\/:*?\"<>|\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff\\x00-\\x1f]", RegexOptions.CultureInvariant);

        private static readonly Regex DateForm = new Regex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})\z", RegexOptions.CultureInvariant);

        /// <summary>itemFromTemplate: a template field copied into version form (fresh def element, origin link, the access element when access is given and the field carries a value, an empty value element).</summary>
        public static JsObject ItemFromTemplate(JsObject tplItem, Actor actor, string now, JsValue? access)
        {
            JsValue? def = tplItem.Get("def");
            var item = Js.Obj(("id", tplItem.Get("id")), ("origin", Js.Obj(("templateItemId", tplItem.Get("id")))), ("def", ElementModel.NewElement(ElementModel.ContentOf(def), actor, now)));
            bool display = FieldTypeCatalog.IsDisplayOnly(Js.Get(def, "type"));
            if (Js.Truthy(access) && !display) item.Set("access", ElementModel.NewElement(access, actor, now));
            if (!display) item.Set("value", ElementModel.NewElement(Js.Obj(("data", new JsObject()), ("na", JsNull.Instance)), actor, now));
            return item;
        }

        /// <summary>stageFromTemplate: a template stage's def copied into version form, no items.</summary>
        public static JsObject StageFromTemplate(JsObject tplStage, Actor actor, string now) =>
            Js.Obj(("id", tplStage.Get("id")), ("origin", Js.Obj(("templateStageId", tplStage.Get("id")))), ("def", ElementModel.NewElement(ElementModel.ContentOf(tplStage.Get("def")), actor, now)), ("items", new JsArray()));

        /// <summary>performersOf: the content of the template field's performers element (copied as is, even if damaged), or null when it has none.</summary>
        public static JsValue? PerformersOf(JsObject tplItem) => tplItem.Get("access") is JsObject access ? ElementModel.ContentOf(access) : null;

        /// <summary>
        /// createVersionFromTemplate: a new version document (not yet written): full copy of structure, rules and performers, every element at rev 1 by the creator, the creator the only manager,
        /// the team = exactly the picks (position id -> user ids; only positions the template's fields use, malformed ids and repeats ignored), the template's visible components copied.
        /// meta holds the stored values (name, versionNumber, productId, tags, plannedRelease, jiraLink, notes, status); a missing one is '' (tags [], status 'planning', for the optional ones).
        /// </summary>
        public static JsObject CreateFromTemplate(JsObject tpl, JsObject meta, Actor actor, string now, JsObject? picks, Func<double>? rng = null)
        {
            Actor by = new Actor(actor.Id, actor.Name);
            var values = Js.Obj(("tags", new JsArray()), ("plannedRelease", ""), ("jiraLink", ""), ("notes", ""), ("status", "planning"));
            Js.AssignInto(values, meta);
            var metaEls = new JsObject();
            foreach (string k in MetaFields) metaEls.Set(k, ElementModel.NewElement(Js.Obj(("value", values.Get(k) ?? new JsString(""))), by, now));
            var doc = Js.Obj(
                ("schemaVersion", 3),
                ("id", IdFactory.NewId("ver", rng)),
                ("origin", Js.Obj(("templateId", tpl.Get("id")), ("templateRev", tpl.Get("rev")), ("createdAt", now), ("createdBy", by.ToBy()))),
                ("meta", metaEls),
                ("rules", ElementModel.NewElement(ElementModel.ContentOf(tpl.Get("rules")), by, now)));
            var stages = new JsArray();
            foreach (JsValue s in Js.ArrayOrEmpty(tpl.Get("stages"), "tpl.stages").Items)
            {
                JsObject stage = StageFromTemplate((JsObject)s, by, now);
                var items = (JsArray)stage.Get("items")!;
                foreach (JsValue i in Js.ArrayOrEmpty(Js.Get(s, "items"), "stage.items").Items) items.Add(ItemFromTemplate((JsObject)i, by, now, PerformersOf((JsObject)i)));
                stages.Add(stage);
            }
            doc.Set("stages", stages);
            doc.Set("linkedScreens", new JsObject());
            var team = new JsObject();
            doc.Set("team", team);
            doc.Set("managers", Js.Obj((by.Id, ElementModel.NewElement(Js.Obj(("hidden", false)), by, now))));
            List<string> used = TeamRules.PositionsOfDoc(doc);
            if (picks is not null)
            {
                foreach (string position in picks.Keys.Where(p => used.Contains(p) && picks.Get(p) is JsArray))
                {
                    foreach (JsValue uid in ((JsArray)picks.Get(position)!).Items)
                    {
                        string key = uid is JsString ? TeamRules.TeamKey(new JsString(position), uid) : "";
                        if (TeamRules.ParseTeamKey(new JsString(key)) is not null && !team.Has(key)) team.Set(key, ElementModel.NewElement(Js.Obj(("hidden", false)), by, now));
                    }
                }
            }
            JsObject components = TemplateFactory.CopyComponentList(tpl, by, now);
            if (components.Count > 0) doc.Set("components", components);
            return doc;
        }

        /// <summary>versionFileName: "&lt;productId&gt;__&lt;versionNumber&gt;__&lt;rand4&gt;.json" with illegal characters as "_".</summary>
        public static string FileName(string productId, string versionNumber, Func<double>? rng = null) =>
            IllegalInFileName.Replace(productId, "_") + "__" + IllegalInFileName.Replace(versionNumber, "_") + "__" + IdFactory.Rand4(rng) + ".json";

        /// <summary>findDuplicate: the file of an existing readable version with that system and number, or null.</summary>
        public static string? FindDuplicate(IEnumerable<VersionFileEntry> entries, string productId, string versionNumber)
        {
            foreach (VersionFileEntry e in entries)
            {
                if (e.State != "ok" || e.Doc is null || e.Doc.Get("meta") is not JsObject meta) continue;
                if (Trimmed(Js.Get(meta.Get("productId"), "value")) == Js.Trim(productId) && Trimmed(Js.Get(meta.Get("versionNumber"), "value")) == Js.Trim(versionNumber)) return e.File;
            }
            return null;
        }

        private static string? Trimmed(JsValue? value) => value is JsString s ? Js.Trim(s.Value) : null;

        /// <summary>True for a real calendar day written YYYY-MM-DD (a plannedRelease or a stage target date).</summary>
        public static bool IsCalendarDay(string text)
        {
            Match m = DateForm.Match(text);
            if (!m.Success) return false;
            int year = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), month = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture), day = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
            if (month < 1 || month > 12 || day < 1) return false;
            bool leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
            int[] days = { 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
            return day <= days[month - 1];
        }

        /// <summary>validateNewVersion: the invalid fields in form order (name, versionNumber, productId, templateId, plannedRelease); empty when acceptable. input = {name, versionNumber, productId, templateId, plannedRelease}.</summary>
        public static List<string> ValidateNewVersion(JsObject input)
        {
            var errors = new List<string>();
            if (Js.Trim(Js.ToJsString(Js.Or(input.Get("name"), new JsString("")))).Length == 0) errors.Add("name");
            if (Js.Trim(Js.ToJsString(Js.Or(input.Get("versionNumber"), new JsString("")))).Length == 0) errors.Add("versionNumber");
            if (!Js.Truthy(input.Get("productId"))) errors.Add("productId");
            if (!Js.Truthy(input.Get("templateId"))) errors.Add("templateId");
            JsValue? planned = input.Get("plannedRelease");
            if (Js.Truthy(planned) && !IsCalendarDay(Js.ToJsString(planned))) errors.Add("plannedRelease");
            return errors;
        }
    }
}
