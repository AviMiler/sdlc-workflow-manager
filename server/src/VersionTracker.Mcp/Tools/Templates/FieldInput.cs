// Turns agent input into template content: a field's config (defaults or the current config, the given keys over it, missing opt_/ent_/col_ ids assigned, doneOptions by label resolved, an optional prepare step such as the version ConfigKeep, then fieldConfig.clean), performers, approval mode, dependencies, rules and risk rules.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Mcp.Tools.Templates
{
    /// <summary>Input conversion for the template tools.</summary>
    public static class FieldInput
    {
        private static void EnsureIds(JsValue? list, string prefix, Func<double> rng)
        {
            if (list is not JsArray a) return;
            foreach (JsValue x in a.Items)
            {
                if (x is JsObject o && !IdFactory.IsId(Js.AsString(o.Get("id")), prefix)) o.Set("id", IdFactory.NewId(prefix, rng));
            }
        }

        /// <summary>The config to store: base (current config, or the type's defaults) with the given keys over it, ids completed, prepare (when given) applied to the merged config, then cleaned.</summary>
        public static JsObject Config(string type, JsObject? given, JsValue? current, Func<double> rng, Func<JsObject, JsObject>? prepare = null)
        {
            JsObject cfg = Js.DeepClone(current) as JsObject ?? FieldTypeCatalog.DefaultConfig(type);
            if (given is not null) Js.AssignInto(cfg, Js.DeepClone(given));
            if (type == "checklist") EnsureIds(cfg.Get("entries"), "ent", rng);
            if (type == "select" || type == "multiselect")
            {
                EnsureIds(cfg.Get("options"), "opt", rng);
                if (cfg.Get("doneOptions") is JsArray done && cfg.Get("options") is JsArray options)
                {
                    cfg.Set("doneOptions", new JsArray(done.Items.Select(d =>
                    {
                        if (options.Items.Any(o => Js.StrictEquals(Js.Get(o, "id"), d))) return d;
                        JsValue? byLabel = options.Items.FirstOrDefault(o => d is JsString s && Js.IsString(Js.Get(o, "label"), s.Value));
                        return byLabel is null ? d : Js.Get(byLabel, "id")!;
                    })));
                }
            }
            if ((type == "select" || type == "multiselect") && given?.Get("doneOptions") is not null && cfg.Get("doneOptions") is JsArray givenDone)
            {
                JsArray known = cfg.Get("options") as JsArray ?? new JsArray();
                foreach (JsValue d in givenDone.Items)
                {
                    if (!known.Items.Any(o => Js.StrictEquals(Js.Get(o, "id"), d))) throw ToolFailure.Invalid("doneOptions names an option that does not exist: " + Js.ToJsString(d));
                }
            }
            if (type == "list_table" && cfg.Get("columns") is JsArray columns)
            {
                EnsureIds(columns, "col", rng);
                foreach (JsValue c in columns.Items) if (Js.IsString(Js.Get(c, "kind"), "select")) EnsureIds(Js.Get(c, "options"), "opt", rng);
            }
            return FieldConfigRules.Clean(type, prepare is null ? cfg : prepare(cfg));
        }

        /// <summary>The performers argument as access content {performers}: "all" or a list of strings.</summary>
        public static JsObject Performers(JsValue value)
        {
            if (Js.IsString(value, "all")) return Js.Obj(("performers", "all"));
            if (value is JsArray a && a.Items.All(x => x is JsString)) return Js.Obj(("performers", Js.DeepClone(a)));
            throw ToolFailure.Invalid("'performers' must be \"all\" or a list of position ids");
        }

        /// <summary>A dependsOn list from [{key: id, mode}] input (mode block | warn).</summary>
        public static JsArray Dependencies(JsArray input, string inKey, string outKey, Func<string, string> resolve)
        {
            var output = new JsArray();
            foreach (JsValue d in input.Items)
            {
                if (d is not JsObject o || o.Get(inKey) is not JsString target) throw ToolFailure.Invalid("each dependency needs '" + inKey + "' and 'mode'");
                JsValue? mode = o.Get("mode");
                if (!(mode is JsString m && FieldConfigRules.DependencyModes.Contains(m.Value))) throw ToolFailure.Invalid("dependency mode must be 'block' or 'warn'");
                output.Add(Js.Obj((outKey, resolve(target.Value)), ("mode", mode)));
            }
            return output;
        }

        /// <summary>Rules content: the base with releaseGate / requireNoteOnOverride from the arguments.</summary>
        public static JsObject Rules(JsObject baseRules, JsValue? releaseGate, JsValue? requireNote)
        {
            var r = (JsObject)Js.DeepClone(baseRules)!;
            if (releaseGate is not null && releaseGate is not JsNull) r.Set("releaseGate", releaseGate);
            if (requireNote is not null && requireNote is not JsNull) r.Set("requireNoteOnOverride", requireNote);
            List<string> errors = FieldConfigRules.ValidateRules(r);
            if (errors.Count > 0) throw ToolFailure.Invalid(string.Join("; ", errors));
            return r;
        }

        /// <summary>Risk rule content {blocked, soonRules:[{stage, days}]} with stage names resolved ('last' kept).</summary>
        public static JsObject RiskRule(bool blocked, JsArray soonRules, Func<string, string> resolveStage)
        {
            var rules = new JsArray();
            foreach (JsValue r in soonRules.Items)
            {
                if (r is not JsObject o || o.Get("stage") is not JsString st || o.Get("days") is not JsNumber days) throw ToolFailure.Invalid("each soon rule needs 'stage' ('last' or a stage) and 'days' (0-60)");
                rules.Add(Js.Obj(("stage", st.Value == "last" ? "last" : resolveStage(st.Value)), ("days", days)));
            }
            JsObject rule = Js.Obj(("blocked", blocked), ("soonRules", rules));
            if (!Domain.Rules.RiskRules.IsRiskRule(rule)) throw ToolFailure.Invalid("riskRule must be {blocked, soonRules:[{stage, days 0-60 whole}]} with at most 10 rules and one rule per stage");
            return rule;
        }

        /// <summary>Field props for TemplateFactory.NewItem from add_field (dependencies by "itemId") / create_template (by "field" key) input.</summary>
        public static JsObject NewFieldProps(ToolArgs a, string type, Func<double> rng, string dependencyKey, Func<string, string> resolveField)
        {
            if (!FieldTypeCatalog.IsKnown(type)) throw ToolFailure.Invalid("Unknown field type: " + type + " (see get_field_types)");
            bool display = FieldTypeCatalog.IsDisplayOnly(new JsString(type));
            JsObject? cfgIn = a.OptionalObject("config");
            string? mode = a.OptionalString("approvalMode");
            if (mode is not null)
            {
                if (type != "approval") throw ToolFailure.Invalid("approvalMode applies to approval fields only");
                if (mode != "any" && mode != "all") throw ToolFailure.Invalid("approvalMode must be 'any' or 'all'");
                cfgIn = cfgIn is null ? new JsObject() : (JsObject)Js.DeepClone(cfgIn)!;
                cfgIn.Set("approvalMode", mode);
            }
            JsObject props = Js.Obj(("label", a.OptionalString("label") ?? ""), ("help", a.OptionalString("help") ?? ""), ("allowNA", a.OptionalBool("allowNA") ?? false),
                ("config", Config(type, cfgIn, null, rng)));
            string? requirement = a.OptionalString("requirement");
            if (requirement is not null)
            {
                if (!FieldTypeCatalog.Requirements.Contains(requirement)) throw ToolFailure.Invalid("requirement must be one of " + string.Join("/", FieldTypeCatalog.Requirements));
                props.Set("requirement", requirement);
            }
            if (a.OptionalArray("dependsOn") is JsArray deps) props.Set("dependsOn", Dependencies(deps, dependencyKey, "itemId", resolveField));
            JsValue? performers = a.Get("performers");
            if (display)
            {
                if (performers is not null) throw ToolFailure.Invalid("a " + type + " field is display only and has no performers");
            }
            else
            {
                if (performers is null) throw ToolFailure.Invalid("'performers' is required: \"all\" or a list of position ids (see get_settings)");
                props.Set("access", Performers(performers));
            }
            return props;
        }
    }
}
