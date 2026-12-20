// Typed access to a tool's arguments (a bad or missing value is a ToolFailure 'invalid' naming the argument) and a small builder for the JSON Schemas the tools list.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Tools
{
    /// <summary>The arguments object of one call.</summary>
    public sealed class ToolArgs
    {
        private readonly JsObject args;

        /// <summary>Wraps the arguments.</summary>
        public ToolArgs(JsObject args) { this.args = args; }

        /// <summary>The raw object.</summary>
        public JsObject Raw => args;

        /// <summary>True when the key is present and not null.</summary>
        public bool Has(string key) => args.Get(key) is JsValue v && v is not JsNull;

        /// <summary>A raw value (C# null when absent or null).</summary>
        public JsValue? Get(string key) => Has(key) ? args.Get(key) : null;

        /// <summary>A required non-empty string.</summary>
        public string String(string key) => OptionalString(key) is string s && s.Trim().Length > 0 ? s : throw ToolFailure.Invalid("'" + key + "' is required (a non-empty string)");

        /// <summary>An optional string.</summary>
        public string? OptionalString(string key)
        {
            JsValue? v = Get(key);
            if (v is null) return null;
            return v is JsString s ? s.Value : throw ToolFailure.Invalid("'" + key + "' must be a string");
        }

        /// <summary>A required id with the given prefix (tpl, stg, itm, cmp).</summary>
        public string Id(string key, string prefix)
        {
            string s = String(key);
            return IdFactory.IsId(s, prefix) ? s : throw ToolFailure.Invalid("'" + key + "' must be an id like " + prefix + "_xxxxxxxx, got '" + s + "'");
        }

        /// <summary>An optional boolean.</summary>
        public bool? OptionalBool(string key)
        {
            JsValue? v = Get(key);
            if (v is null) return null;
            return v is JsBoolean b ? b.Value : throw ToolFailure.Invalid("'" + key + "' must be true or false");
        }

        /// <summary>A required boolean.</summary>
        public bool Bool(string key) => OptionalBool(key) ?? throw ToolFailure.Invalid("'" + key + "' is required (true or false)");

        /// <summary>An optional whole number.</summary>
        public int? OptionalInt(string key, int min = int.MinValue)
        {
            JsValue? v = Get(key);
            if (v is null) return null;
            if (v is not JsNumber n || n.Value != System.Math.Floor(n.Value) || n.Value < min || n.Value > int.MaxValue) throw ToolFailure.Invalid("'" + key + "' must be a whole number" + (min > int.MinValue ? " >= " + min : ""));
            return (int)n.Value;
        }

        /// <summary>A required whole number.</summary>
        public int Int(string key, int min = int.MinValue) => OptionalInt(key, min) ?? throw ToolFailure.Invalid("'" + key + "' is required (a whole number)");

        /// <summary>An optional object.</summary>
        public JsObject? OptionalObject(string key)
        {
            JsValue? v = Get(key);
            if (v is null) return null;
            return v is JsObject o ? o : throw ToolFailure.Invalid("'" + key + "' must be an object");
        }

        /// <summary>An optional array.</summary>
        public JsArray? OptionalArray(string key)
        {
            JsValue? v = Get(key);
            if (v is null) return null;
            return v is JsArray a ? a : throw ToolFailure.Invalid("'" + key + "' must be an array");
        }

        /// <summary>A required array.</summary>
        public JsArray Array(string key) => OptionalArray(key) ?? throw ToolFailure.Invalid("'" + key + "' is required (an array)");

        /// <summary>
        /// The rev of the element being written: a whole number >= 1, or null for an element that was never written. The key must be present (null is a value; absent is an error), so an agent cannot overwrite what it has not read.
        /// </summary>
        public int? Rev(string key = "rev")
        {
            if (!args.Has(key))
                throw ToolFailure.Invalid("'" + key + "' is required: the rev of the element as get_field / get_version returned it, or null for an element that was never written");
            JsValue v = args.Get(key)!;
            if (v is JsNull) return null;
            if (v is JsNumber n && n.Value == System.Math.Floor(n.Value) && n.Value >= 1 && n.Value <= int.MaxValue) return (int)n.Value;
            throw ToolFailure.Invalid("'" + key + "' must be a whole number >= 1 (the rev you read) or null (never written)");
        }

        /// <summary>dry_run (default false).</summary>
        public bool DryRun => OptionalBool("dry_run") ?? false;

        /// <summary>note (default none).</summary>
        public string? Note => OptionalString("note");
    }

    /// <summary>JSON Schema fragments.</summary>
    public static class Schema
    {
        /// <summary>An object schema with properties and required keys (additional properties refused).</summary>
        public static JsObject Object(IEnumerable<(string Name, JsObject Schema)> props, params string[] required)
        {
            var p = new JsObject();
            foreach ((string name, JsObject schema) in props) p.Set(name, schema);
            JsObject o = Js.Obj(("type", "object"), ("properties", p), ("additionalProperties", false));
            if (required.Length > 0) o.Set("required", Js.StringArray(required));
            return o;
        }

        /// <summary>A string.</summary>
        public static JsObject Str(string description) => Js.Obj(("type", "string"), ("description", description));

        /// <summary>One of fixed strings.</summary>
        public static JsObject Enum(string description, params string[] values) => Js.Obj(("type", "string"), ("enum", Js.StringArray(values)), ("description", description));

        /// <summary>A boolean.</summary>
        public static JsObject Bool(string description) => Js.Obj(("type", "boolean"), ("description", description));

        /// <summary>A whole number.</summary>
        public static JsObject Int(string description, int? min = null)
        {
            JsObject o = Js.Obj(("type", "integer"), ("description", description));
            if (min is not null) o.Set("minimum", min.Value);
            return o;
        }

        /// <summary>The rev of the element being written: an integer, or null when it was never written.</summary>
        public static JsObject Rev(string description) => Js.Obj(("type", new JsArray(new JsValue[] { "integer", "null" })), ("minimum", 1), ("description", description));

        /// <summary>An array of items.</summary>
        public static JsObject Array(string description, JsObject items) => Js.Obj(("type", "array"), ("items", items), ("description", description));

        /// <summary>Any object.</summary>
        public static JsObject AnyObject(string description) => Js.Obj(("type", "object"), ("description", description));

        /// <summary>"all" or a list of position ids.</summary>
        public static JsObject Performers() => Js.Obj(("description", "Who performs the field: \"all\" (every team member) or a list of position ids from get_settings. Required for every field except heading/info."),
            ("oneOf", new JsArray(new JsValue[] { Js.Obj(("type", "string"), ("enum", Js.StringArray(new[] { "all" }))), Js.Obj(("type", "array"), ("items", Js.Obj(("type", "string"))), ("minItems", 1), ("maxItems", 50)) })));

        /// <summary>The common write arguments.</summary>
        public static IEnumerable<(string, JsObject)> WriteCommon() => new[]
        {
            ("dry_run", Bool("true = validate and ask the server's authorizer without writing; returns what would be saved")),
            ("note", Str("Optional history note saved with the change"))
        };

        /// <summary>Concatenates property lists.</summary>
        public static IEnumerable<(string, JsObject)> Props(params IEnumerable<(string, JsObject)>[] parts) => parts.SelectMany(p => p);
    }
}
