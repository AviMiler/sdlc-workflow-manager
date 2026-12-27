// File schema handling (port of js/core/schema.js): schemaVersion ceiling per path, classification of raw text (ok / newer / corrupt), the settings/users v1->v2 upgrade, minimal shape validation per file kind.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Schema
{
    /// <summary>{ok, errors} of a shape validation.</summary>
    public sealed record ShapeResult(bool Ok, IReadOnlyList<string> Errors)
    {
        /// <summary>{ok, errors}.</summary>
        public JsObject ToJs() => Js.Obj(("ok", Ok), ("errors", Js.StringArray(Errors)));
    }

    /// <summary>Schema rules, same behaviour as js/core/schema.js.</summary>
    public static class SchemaRules
    {
        /// <summary>Default schemaVersion ceiling.</summary>
        public const int CurrentSchemaVersion = 1;

        /// <summary>Version and template files are at this schemaVersion.</summary>
        public const int StructureVersion = 3;

        /// <summary>The settings and users files may be at schemaVersion 2.</summary>
        public static readonly string[] ConfigV2Paths = { "config/settings.json", "config/users.json" };

        private static readonly Regex StructurePath = new Regex(@"^(versions/[^/]+|archive/[0-9]{4}/[^/]+|templates/[^/]+)\.json\z", RegexOptions.CultureInvariant);

        /// <summary>Highest schemaVersion this code may edit at a path.</summary>
        public static int MaxVersionFor(string path)
        {
            if (StructurePath.IsMatch(path)) return StructureVersion;
            return ConfigV2Paths.Contains(path) ? 2 : CurrentSchemaVersion;
        }

        /// <summary>Parses raw file text and decides whether the app may edit it: ok (schemaVersion up to maxVersion), newer (above it), corrupt (unparsable or not a document).</summary>
        public static ReadOutcome Classify(string text, int? maxVersion = null)
        {
            JsValue doc;
            try
            {
                doc = JsonReader.Parse(text);
            }
            catch (JsonParseException e)
            {
                return new ReadOutcome("corrupt", null, "JSON parse failed: " + e.Message);
            }
            if (doc is not JsObject obj) return new ReadOutcome("corrupt", null, "File is not a JSON object");
            if (obj.Get("schemaVersion") is not JsNumber sv) return new ReadOutcome("corrupt", null, "Missing numeric schemaVersion");
            if (sv.Value > (maxVersion ?? CurrentSchemaVersion)) return new ReadOutcome("newer", obj);
            return new ReadOutcome("ok", obj);
        }

        /// <summary>Minimal shape validation for 'version' | 'template' | 'settings' | 'users' | 'permissions'. Throws on an unknown kind.</summary>
        public static ShapeResult ValidateShape(string kind, JsValue? doc)
        {
            if (!Shapes.TryGetValue(kind, out Action<JsValue, List<string>>? check)) throw new ArgumentException("Unknown document kind: " + kind);
            var errors = new List<string>();
            if (!Js.IsPlain(doc)) return new ShapeResult(false, new[] { "document must be an object" });
            check(doc!, errors);
            return new ShapeResult(errors.Count == 0, errors);
        }

        private static bool IsObject(JsValue? v) => Js.IsPlain(v);

        private static readonly Dictionary<string, Action<JsValue, List<string>>> Shapes = new Dictionary<string, Action<JsValue, List<string>>>
        {
            ["version"] = (d, err) =>
            {
                if (!IsObject(Js.Get(d, "meta"))) err.Add("meta must be an object");
                if (!IsObject(Js.Get(d, "rules"))) err.Add("rules must be an object");
                if (!Js.IsArray(Js.Get(d, "stages"))) err.Add("stages must be an array");
                if (Js.Get(d, "id") is not JsString) err.Add("id must be a string");
                if (Js.Get(d, "linkedScreens") is not null && !IsObject(Js.Get(d, "linkedScreens"))) err.Add("linkedScreens must be an object");
                if (Js.Get(d, "sideLists") is not null && !IsObject(Js.Get(d, "sideLists"))) err.Add("sideLists must be an object");
                if (Js.Get(d, "team") is not null && !IsObject(Js.Get(d, "team"))) err.Add("team must be an object");
                if (Js.Get(d, "managers") is not null && !IsObject(Js.Get(d, "managers"))) err.Add("managers must be an object");
            },
            ["template"] = (d, err) =>
            {
                if (Js.Get(d, "id") is not JsString) err.Add("id must be a string");
                if (Js.Get(d, "rev") is not JsNumber) err.Add("rev must be a number");
                if (!IsObject(Js.Get(d, "def"))) err.Add("def must be an object");
                if (!IsObject(Js.Get(d, "rules"))) err.Add("rules must be an object");
                if (!Js.IsArray(Js.Get(d, "stages"))) err.Add("stages must be an array");
            },
            ["settings"] = (d, err) =>
            {
                if (!IsObject(Js.Get(d, "products"))) err.Add("products must be an object");
                if (Js.Get(d, "positions") is not null ? !IsObject(Js.Get(d, "positions")) : !IsObject(Js.Get(d, "roles"))) err.Add("positions (or the legacy roles) must be an object");
                if (Js.Get(d, "owners") is not null && !IsObject(Js.Get(d, "owners"))) err.Add("owners must be an object");
                if (Js.Get(d, "leads") is not null && !IsObject(Js.Get(d, "leads"))) err.Add("leads must be an object");
            },
            ["users"] = (d, err) =>
            {
                if (!IsObject(Js.Get(d, "users"))) err.Add("users must be an object");
            },
            ["permissions"] = (d, err) =>
            {
                JsValue? enforcement = Js.Get(d, "enforcement");
                if (!Js.IsString(enforcement, "on") && !Js.IsString(enforcement, "off")) err.Add("enforcement must be \"on\" or \"off\"");
                JsValue? roles = Js.Get(d, "roles");
                if (!IsObject(roles) || !Js.IsArray(Js.Get(roles, "list"))) err.Add("roles must be an element with a list");
                foreach (string k in new[] { "positionRoles", "memberships" })
                {
                    if (Js.Get(d, k) is not null && !IsObject(Js.Get(d, k))) err.Add(k + " must be an object");
                }
            }
        };

        /// <summary>The fixed upgrade of a settings/users file to schemaVersion 2. Pure. Null when nothing to do.</summary>
        public static JsObject? Upgrade(string path, JsValue? doc)
        {
            if (!ConfigV2Paths.Contains(path) || !IsObject(doc) || Js.ToNumber(Js.Get(doc, "schemaVersion")) >= 2) return null;
            var output = (JsObject)Js.DeepClone(doc)!;
            output.Set("schemaVersion", 2);
            if (path == "config/settings.json")
            {
                if (output.Get("positions") is null && IsObject(output.Get("roles"))) output.Set("positions", Js.DeepClone(output.Get("roles")));
                return output;
            }
            JsValue? users = output.Get("users");
            foreach (string id in IsObject(users) ? ((JsObject)users!).Keys.ToList() : new List<string>())
            {
                JsValue? u = Js.Get(users, id);
                if (u is not JsObject user) continue;
                JsValue? roles = user.Get("roles");
                user.Set("positions", roles is JsArray ? roles : new JsArray());
                user.Remove("roles");
            }
            return output;
        }
    }
}
