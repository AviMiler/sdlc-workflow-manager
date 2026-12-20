// What the component library tools do before a change (docs/MCP_STAGE6A_PLAN.md, free-form builder round 2): read one component file through the API and refuse one that cannot be used (damaged, newer, id not matching its name), find a block as the builder shows it and refuse one of the wrong type, read the agent's field / status lists, and report the builder's problems as 'invalid'.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>A component file as read: its id, path, raw document and normalized definition.</summary>
    public sealed record ComponentFile(string Id, string Path, JsObject Doc, JsObject Def);

    /// <summary>Shared steps of the library tools.</summary>
    public static class LibraryAccess
    {
        /// <summary>The component's file; failed (not changed) for a file the library screen would show as a notice, not-found for a missing one.</summary>
        public static async Task<ComponentFile> ReadAsync(ToolContext ctx, string id)
        {
            string path = ComponentLibrary.PathOf(id);
            JsObject doc = await DataReader.ReadRequiredAsync(ctx.Api, path, "Component " + id).ConfigureAwait(false);
            return Check(id, path, doc);
        }

        /// <summary>The same checks on a document already read.</summary>
        public static ComponentFile Check(string id, string path, JsObject doc)
        {
            if (!Js.IsString(doc.Get("id"), id)) throw new ToolFailure("failed", "The component file " + path + " has a different id inside; it is not changed.");
            JsObject def = ComponentLibrary.Normalize(doc) ?? throw new ToolFailure("failed", "The component file " + path + " is not a usable component (no definition); it is not changed.");
            return new ComponentFile(id, path, doc, def);
        }

        /// <summary>The block as the builder shows it (hidden ones included); not-found otherwise; invalid when type is given and the block is of another type.</summary>
        public static JsObject Block(ComponentFile f, string blockId, string? type = null)
        {
            JsObject block = ((JsArray)f.Def.Get("blocks")!).Items.OfType<JsObject>().FirstOrDefault(b => Js.IsString(b.Get("id"), blockId))
                ?? throw ToolFailure.NotFound("No block " + blockId + " in component " + f.Id + " (get_component_definition lists them)");
            if (type is not null && !Js.IsString(block.Get("type"), type))
                throw ToolFailure.Invalid("The block " + blockId + " is a " + Js.AsString(block.Get("type")) + " block; this tool is for " + (type == "fields" ? "a field group (type fields)" : "a table (type table)") + ".");
            return block;
        }

        /// <summary>The own content (no metadata) of the element at a dirty path in the file as read (an empty object when there is none).</summary>
        public static JsObject StoredContent(VersionTracker.Domain.Templates.EditSession session, string path) =>
            VersionTracker.Domain.Elements.ElementModel.ContentOf(VersionTracker.Domain.Paths.DocumentPaths.GetAt(session.Base, path));

        /// <summary>The editor's problems as an 'invalid' failure (nothing is written).</summary>
        public static void RequireValid(IReadOnlyList<string> problems, string what)
        {
            if (problems.Count == 0) return;
            throw ToolFailure.Invalid("The " + what + " is not valid; nothing was written: " + string.Join(" · ", problems),
                Js.Obj(("problems", new JsArray(problems.Select(p => (JsValue)Js.Obj(("code", "component"), ("message", p)))))));
        }

        /// <summary>The environments file's document, or null when it does not exist yet; a damaged or newer file is a failure (never overwritten).</summary>
        public static async Task<JsObject?> ReadEnvironmentsAsync(ToolContext ctx)
        {
            ReadDoc d = await DataReader.ReadAsync(ctx.Api, DataReader.EnvironmentsPath).ConfigureAwait(false);
            if (d.State == "missing") return null;
            if (d.State != "ok") throw new ToolFailure("failed", "The environments file is " + d.State + "; it is not changed.", Js.Obj(("file", DataReader.EnvironmentsPath), ("fileState", d.State)));
            return d.Doc;
        }

        /// <summary>The visible templates (id, name) that list the component and have not hidden it.</summary>
        public static async Task<JsArray> UsedByAsync(ToolContext ctx, string componentId)
        {
            var used = new JsArray();
            foreach (DirEntry e in await DataReader.LoadDirAsync(ctx.Api, "templates").ConfigureAwait(false))
                if (ComponentLibrary.UsesComponent(e.State, e.Doc, componentId))
                    used.Add(Js.Obj(("id", e.Doc!.Get("id")), ("name", Js.Get(e.Doc.Get("def"), "name"))));
            return used;
        }

        /// <summary>Trimmed text of at most max characters, or an 'invalid' failure naming the argument.</summary>
        public static string Text(string value, string name, int max)
        {
            if (value.Length > max) throw ToolFailure.Invalid("'" + name + "' is longer than " + max + " characters");
            return value;
        }

        private static void OnlyKeys(JsObject o, string what, params string[] allowed)
        {
            foreach (string k in o.Keys) if (!allowed.Contains(k)) throw ToolFailure.Invalid(what + " has an unknown key '" + k + "' (allowed: " + string.Join(", ", allowed) + ")");
        }

        private static void OptionalBool(JsObject o, string key, string what)
        {
            if (o.Has(key) && o.Get(key) is not JsBoolean) throw ToolFailure.Invalid(what + " '" + key + "' must be true or false");
        }

        private static void OptionalId(JsObject o, string prefix, string what)
        {
            if (o.Has("id") && !(o.Get("id") is JsString id && VersionTracker.Domain.Ids.IdFactory.IsId(id.Value, prefix))) throw ToolFailure.Invalid(what + " 'id' must look like " + prefix + "_xxxxxxxx (leave it out for a new one)");
        }

        private static void OptionalLabel(JsObject o, string what)
        {
            if (o.Has("label") && o.Get("label") is not JsString) throw ToolFailure.Invalid(what + " 'label' must be a string");
        }

        /// <summary>The 'statuses' argument as a list of objects {label, id?, hidden?}.</summary>
        public static List<JsObject> StatusInput(JsArray input)
        {
            var list = new List<JsObject>();
            foreach (JsValue x in input.Items)
            {
                if (x is not JsObject s) throw ToolFailure.Invalid("each status must be an object {label, id?, hidden?}");
                OnlyKeys(s, "a status", "id", "label", "hidden");
                OptionalId(s, "sts", "a status");
                OptionalBool(s, "hidden", "a status");
                OptionalLabel(s, "a status");
                list.Add(s);
            }
            return list;
        }

        /// <summary>The 'fields' argument as a list of objects {label, type?, id?, wide?, hidden?, options?}; options get their new ids here (the result is cloned).</summary>
        public static List<JsObject> FieldInput(JsArray input, System.Func<double> rng)
        {
            var list = new List<JsObject>();
            foreach (JsValue x in input.Items)
            {
                if (x is not JsObject f) throw ToolFailure.Invalid("each field must be an object {label, type, id?, wide?, hidden?, options?}");
                OnlyKeys(f, "a field", "id", "label", "type", "wide", "hidden", "options");
                OptionalId(f, "fld", "a field");
                OptionalBool(f, "wide", "a field");
                OptionalBool(f, "hidden", "a field");
                OptionalLabel(f, "a field");
                if (f.Has("type") && f.Get("type") is not JsString) throw ToolFailure.Invalid("a field 'type' must be a string");
                var copy = (JsObject)Js.DeepClone(f)!;
                if (f.Get("options") is JsValue options && options is not JsNull)
                {
                    JsArray opts = VersionTracker.Mcp.Tools.Versions.NotebookAccess.Options(options, rng);
                    foreach (JsValue o in opts.Items) ((JsObject)o).Set("label", Js.Trim(Js.AsString(Js.Get(o, "label")) ?? ""));
                    copy.Set("options", opts);
                }
                list.Add(copy);
            }
            return list;
        }

        /// <summary>Visible parts (id, order) of a normalized list, in order.</summary>
        public static List<(string Id, double Order)> Visible(JsArray parts) =>
            parts.Items.Where(p => !Js.Truthy(Js.Get(p, "hidden"))).Select(p => (Js.AsString(Js.Get(p, "id"))!, ((JsNumber)Js.Get(p, "order")!).Value)).ToList();
    }
}
