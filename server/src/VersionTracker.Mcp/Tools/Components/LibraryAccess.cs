// What the component library tools do before a change (docs/MCP_STAGE6A_PLAN.md): read one component file through the API and refuse one that cannot be used (damaged, newer, id not matching its name, unknown kind), find a section, extra field or environment as the library screen shows it, refuse a part that does not belong to the component's kind, and report the editor's problems as 'invalid'.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>A component file as read: its id, path, raw document and normalized definition.</summary>
    public sealed record ComponentFile(string Id, string Path, JsObject Doc, JsObject Def)
    {
        /// <summary>The kind (plan / form).</summary>
        public string Kind => Js.AsString(Def.Get("kind"))!;
    }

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
            if (!ComponentCatalog.IsKnownKind(def.Get("kind"))) throw new ToolFailure("failed", "The component " + id + " has a kind this server does not know ('" + Js.AsString(def.Get("kind")) + "'); it is not changed.");
            return new ComponentFile(id, path, doc, def);
        }

        /// <summary>The kind must be the one the part belongs to (statuses and sections: plan; extra fields: form).</summary>
        public static void RequireKind(ComponentFile f, string kind, string what)
        {
            if (f.Kind != kind) throw ToolFailure.Invalid(what + " belong only to a '" + kind + "' component; " + f.Id + " is a '" + f.Kind + "' component.");
        }

        /// <summary>The section as the editor shows it (hidden ones included); not-found otherwise.</summary>
        public static JsObject Section(ComponentFile f, string sectionId) =>
            ((JsArray)f.Def.Get("sections")!).Items.OfType<JsObject>().FirstOrDefault(s => Js.IsString(s.Get("id"), sectionId)) ?? throw ToolFailure.NotFound("No section " + sectionId + " in component " + f.Id + " (get_component_definition lists them)");

        /// <summary>The extra field as the editor shows it (hidden ones included); not-found otherwise.</summary>
        public static JsObject Field(ComponentFile f, string fieldId) =>
            ((JsArray)f.Def.Get("fields")!).Items.OfType<JsObject>().FirstOrDefault(s => Js.IsString(s.Get("id"), fieldId)) ?? throw ToolFailure.NotFound("No extra field " + fieldId + " in component " + f.Id + " (get_component_definition lists them)");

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

        /// <summary>The 'statuses' argument as a list of objects with only the allowed keys.</summary>
        public static List<JsObject> StatusInput(JsArray input)
        {
            var list = new List<JsObject>();
            foreach (JsValue x in input.Items)
            {
                if (x is not JsObject s) throw ToolFailure.Invalid("each status must be an object {label, id?, done?, hidden?}");
                foreach (string k in s.Keys) if (k is not ("id" or "label" or "done" or "hidden")) throw ToolFailure.Invalid("a status has an unknown key '" + k + "' (allowed: id, label, done, hidden)");
                if (s.Has("id") && !(s.Get("id") is JsString id && VersionTracker.Domain.Ids.IdFactory.IsId(id.Value, "sts"))) throw ToolFailure.Invalid("a status 'id' must look like sts_xxxxxxxx (leave it out for a new status)");
                if (s.Has("done") && s.Get("done") is not JsBoolean) throw ToolFailure.Invalid("a status 'done' must be true or false");
                if (s.Has("hidden") && s.Get("hidden") is not JsBoolean) throw ToolFailure.Invalid("a status 'hidden' must be true or false");
                if (s.Has("label") && s.Get("label") is not JsString) throw ToolFailure.Invalid("a status 'label' must be a string");
                list.Add(s);
            }
            return list;
        }

        /// <summary>Visible parts (id, order) of a normalized list, in order.</summary>
        public static List<(string Id, double Order)> Visible(JsArray parts) =>
            parts.Items.Where(p => !Js.Truthy(Js.Get(p, "hidden"))).Select(p => (Js.AsString(Js.Get(p, "id"))!, ((JsNumber)Js.Get(p, "order")!).Value)).ToList();
    }
}
