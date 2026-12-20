// create_template (a whole template in one call: stages and fields named by request-local keys, real ids assigned and returned as a key -> id map; every validation problem blocks) and clone_template (the builder's duplicate, problems of the source come back as warnings); both through createDocument, or checkCreate with dry_run.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Presentation;

namespace VersionTracker.Mcp.Tools.Templates
{
    /// <summary>The template creation tools.</summary>
    public static class TemplateCreateTools
    {
        /// <summary>The input schema of create_template.</summary>
        public static JsObject CreateSchema()
        {
            JsObject field = Schema.Object(new[]
            {
                ("key", Schema.Str("A name for this field, unique in the request (used by dependsOn)")),
                ("type", Schema.Str("Field type id (get_field_types)")),
                ("label", Schema.Str("Field label (required except heading/info)")),
                ("help", Schema.Str("Help text")),
                ("requirement", Schema.Enum("block, warn or optional", "block", "warn", "optional")),
                ("allowNA", Schema.Bool("Allow marking the field not relevant")),
                ("config", Schema.AnyObject("Type config keys (see get_field_types)")),
                ("performers", Schema.Performers()),
                ("approvalMode", Schema.Enum("approval fields: any or all", "any", "all")),
                ("dependsOn", Schema.Array("[{field: key of an earlier or later field, mode: block|warn}]", Schema.Object(new[] { ("field", Schema.Str("Field key")), ("mode", Schema.Enum("block or warn", "block", "warn")) }, "field", "mode")))
            }, "key", "type");
            JsObject stage = Schema.Object(new[]
            {
                ("key", Schema.Str("A name for this stage, unique in the request (used by dependsOn and soon rules)")),
                ("title", Schema.Str("Stage title")),
                ("description", Schema.Str("Stage description")),
                ("dependsOn", Schema.Array("[{stage: key, mode: block|warn}]", Schema.Object(new[] { ("stage", Schema.Str("Stage key")), ("mode", Schema.Enum("block or warn", "block", "warn")) }, "stage", "mode"))),
                ("fields", Schema.Array("The stage's fields in order", field))
            }, "key", "title", "fields");
            return Schema.Object(Schema.Props(new[]
            {
                ("name", Schema.Str("Template name")),
                ("description", Schema.Str("Template description")),
                ("rules", Schema.Object(new[] { ("releaseGate", Schema.Enum("enforce, warn or off", "enforce", "warn", "off")), ("requireNoteOnOverride", Schema.Bool("Require a note when overriding")) })),
                ("riskRule", Schema.Object(new[] { ("blocked", Schema.Bool("A blocked field puts a version at risk")), ("soonRules", Schema.Array("[{stage: 'last' | stage key, days 0-60}]", Schema.Object(new[] { ("stage", Schema.Str("'last' or a stage key")), ("days", Schema.Int("0-60", 0)) }, "stage", "days"))) }, "blocked", "soonRules")),
                ("components", Schema.Array("Component ids in order (list_components; at most one form)", Schema.Str("cmp_xxxxxxxx"))),
                ("stages", Schema.Array("Stages in order", stage))
            }, new[] { ("dry_run", Schema.Bool("true = validate and ask the server's authorizer without creating; returns the template that would be created")) }), "name", "stages");
        }

        /// <summary>Both tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("create_template", "Create template", "Create a whole template in one call: details, rules, risk rule, components, stages and fields with performers and dependencies (by request-local keys). Every field except heading/info needs performers. Returns templateId and a key -> id map. Run with dry_run first for a large template.", CreateSchema(), false, false, CreateAsync),
            new ToolSpec("clone_template", "Clone template", "Duplicate a template (all new ids, name + \" (עותק)\" unless name is given). Returns templateId.", Schema.Object(new[] { ("templateId", Schema.Str("Template id to copy")), ("name", Schema.Str("Name of the copy")), ("dry_run", Schema.Bool("true = check without creating")) }, "templateId"), false, false, CloneAsync)
        };

        private static string Key(JsValue? v, string what)
        {
            if (v is JsString s && s.Value.Trim().Length > 0) return s.Value;
            throw ToolFailure.Invalid(what + " needs a non-empty 'key'");
        }

        private static async Task<JsObject> CreateAsync(ToolContext c)
        {
            string name = c.Args.String("name").Trim();
            JsArray stagesIn = c.Args.Array("stages");
            string now = c.Now();
            string templateId = IdFactory.NewId("tpl", c.Rng);
            JsObject doc = TemplateFactory.NewTemplate(Js.Obj(("name", name), ("description", c.Args.OptionalString("description") ?? "")), c.Actor, now, c.Rng, templateId);

            var stageIds = new Dictionary<string, string>(System.StringComparer.Ordinal);
            var fieldIds = new Dictionary<string, string>(System.StringComparer.Ordinal);
            foreach (JsValue st in stagesIn.Items)
            {
                if (st is not JsObject so) throw ToolFailure.Invalid("each stage must be an object");
                string key = Key(so.Get("key"), "a stage");
                if (stageIds.ContainsKey(key)) throw ToolFailure.Invalid("stage key used twice: " + key);
                stageIds[key] = IdFactory.NewId("stg", c.Rng);
                foreach (JsValue f in (so.Get("fields") as JsArray ?? throw ToolFailure.Invalid("stage '" + key + "' needs 'fields' (an array, may be empty)")).Items)
                {
                    string fkey = Key(Js.Get(f, "key"), "a field of stage '" + key + "'");
                    if (fieldIds.ContainsKey(fkey)) throw ToolFailure.Invalid("field key used twice: " + fkey);
                    fieldIds[fkey] = IdFactory.NewId("itm", c.Rng);
                }
            }
            string StageId(string k) => stageIds.TryGetValue(k, out string? id) ? id : throw ToolFailure.Invalid("unknown stage key: " + k);
            string FieldId(string k) => fieldIds.TryGetValue(k, out string? id) ? id : throw ToolFailure.Invalid("unknown field key: " + k);

            if (c.Args.OptionalObject("rules") is JsObject rules) doc.Set("rules", ElementModel.NewElement(FieldInput.Rules(FieldConfigRules.DefaultRules(), rules.Get("releaseGate"), rules.Get("requireNoteOnOverride")), c.Actor, now));
            if (c.Args.OptionalObject("riskRule") is JsObject risk)
            {
                if (risk.Get("blocked") is not JsBoolean blocked || risk.Get("soonRules") is not JsArray soon) throw ToolFailure.Invalid("riskRule needs blocked (boolean) and soonRules (array)");
                doc.Set("riskRule", ElementModel.NewElement(FieldInput.RiskRule(blocked.Value, soon, StageId), c.Actor, now));
            }
            if (c.Args.OptionalArray("components") is JsArray comps)
            {
                var map = new JsObject();
                int k = 0;
                foreach (JsValue v in comps.Items)
                {
                    if (!(v is JsString s && IdFactory.IsId(s.Value, "cmp")) || map.Has(s.Value)) throw ToolFailure.Invalid("components must be distinct component ids (cmp_xxxxxxxx)");
                    map.Set(s.Value, ElementModel.NewElement(Js.Obj(("order", ++k * 10), ("hidden", false)), c.Actor, now));
                }
                if (map.Count > 0) doc.Set("components", map);
            }

            var stages = new JsArray();
            int stageOrder = 0;
            foreach (JsValue st in stagesIn.Items)
            {
                var so = (JsObject)st;
                string key = Js.AsString(so.Get("key"))!;
                var props = Js.Obj(("title", Js.Trim(Js.ToJsString(so.Get("title") ?? new JsString("")))), ("order", ++stageOrder * 10), ("description", Js.AsString(so.Get("description")) ?? ""));
                if (so.Get("dependsOn") is JsArray deps) props.Set("dependsOn", FieldInput.Dependencies(deps, "stage", "stageId", StageId));
                JsObject stage = TemplateFactory.NewStage(props, c.Actor, now, null, stageIds[key]);
                var items = (JsArray)stage.Get("items")!;
                int order = 0;
                foreach (JsValue f in ((JsArray)so.Get("fields")!).Items)
                {
                    if (f is not JsObject fo) throw ToolFailure.Invalid("each field must be an object");
                    string fkey = Js.AsString(fo.Get("key"))!;
                    string type = Js.AsString(fo.Get("type")) ?? throw ToolFailure.Invalid("field '" + fkey + "' needs 'type'");
                    JsObject fprops;
                    try
                    {
                        fprops = FieldInput.NewFieldProps(new ToolArgs(fo), type, c.Rng, "field", FieldId);
                    }
                    catch (ToolFailure e) when (e.Status == "invalid")
                    {
                        throw ToolFailure.Invalid("field '" + fkey + "': " + e.Message);
                    }
                    fprops.Set("order", ++order * 10);
                    items.Add(TemplateFactory.NewItem(type, fprops, c.Actor, now, null, fieldIds[fkey]));
                }
                stages.Add(stage);
            }
            doc.Set("stages", stages);

            JsObject? settings = await DataReader.SettingsAsync(c.Api).ConfigureAwait(false);
            var library = await DataReader.LibraryAsync(c.Api).ConfigureAwait(false);
            List<TemplateProblem> problems = TemplateValidator.Validate(doc, TemplateValidator.PositionsOf(settings), library);
            JsObject keys = Js.Obj(("stages", Map(stageIds)), ("fields", Map(fieldIds)));
            if (problems.Count > 0)
                return Js.Obj(("status", "invalid"), ("message", "The template is not valid; nothing was created."), ("problems", new JsArray(problems.Select(p => (JsValue)p.ToJs()))), ("keys", keys));
            JsObject result = await CreateDocAsync(c, doc, new JsArray());
            result.Set("keys", keys);
            return result;
        }

        private static JsObject Map(Dictionary<string, string> d)
        {
            var o = new JsObject();
            foreach (KeyValuePair<string, string> kv in d) o.Set(kv.Key, kv.Value);
            return o;
        }

        private static async Task<JsObject> CreateDocAsync(ToolContext c, JsObject doc, JsArray warnings)
        {
            string templateId = Js.AsString(doc.Get("id"))!;
            JsValue r = await c.Api.CallAsync(c.Args.DryRun ? "checkCreate" : "createDocument", Js.Obj(("path", DataReader.TemplatePath(templateId)), ("doc", doc))).ConfigureAwait(false);
            string status = Js.AsString(Js.Get(r, "status")) ?? "failed";
            switch (status)
            {
                case "created": return Js.Obj(("status", "created"), ("templateId", templateId), ("templateRev", doc.Get("rev")), ("warnings", warnings));
                case "ok": return Js.Obj(("status", "dry-run"), ("message", "Nothing was created. The server would accept this template (the real call assigns new ids)."), ("templateId", templateId), ("template", Present.Template(doc)), ("warnings", warnings));
                case "forbidden": return Js.Obj(("status", "forbidden"), ("message", Js.Get(r, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(r, "reason")), ("denied", Js.Get(r, "denied")))));
                case "exists": return Js.Obj(("status", "failed"), ("message", "A file with the new id already exists; call again."));
                default: return Js.Obj(("status", "failed"), ("message", Js.Get(r, "error") ?? new JsString("Create failed (" + status + ")")));
            }
        }

        private static async Task<JsObject> CloneAsync(ToolContext c)
        {
            string sourceId = c.Args.Id("templateId", "tpl");
            string? name = c.Args.OptionalString("name");
            if (name is not null && Js.Trim(name) == "") throw ToolFailure.Invalid("'name' must not be empty");
            JsObject src = await DataReader.ReadRequiredAsync(c.Api, DataReader.TemplatePath(sourceId), "Template " + sourceId).ConfigureAwait(false);
            JsObject copy = TemplateFactory.CloneTemplate(src, c.Actor, c.Now(), c.Rng);
            if (name is not null) ((JsObject)copy.Get("def")!).Set("name", name.Trim());
            JsObject? settings = await DataReader.SettingsAsync(c.Api).ConfigureAwait(false);
            var library = await DataReader.LibraryAsync(c.Api).ConfigureAwait(false);
            List<TemplateProblem> problems = TemplateValidator.Validate(copy, TemplateValidator.PositionsOf(settings), library);
            return await CreateDocAsync(c, copy, new JsArray(problems.Select(p => (JsValue)p.ToJs())));
        }
    }
}
