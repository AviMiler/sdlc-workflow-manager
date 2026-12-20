// Reads through the API for the tools: one document (classified: ok / missing / corrupt / newer / unreadable), a folder (loadDir entries, list of sub-folders), and the shared lookups the template tools need (settings positions, the component library).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Api;

namespace VersionTracker.Mcp.Tools
{
    /// <summary>A read document: State ('ok', 'missing', 'corrupt', 'newer', 'unreadable') and Doc when ok.</summary>
    public sealed record ReadDoc(string State, JsObject? Doc, string? Error);

    /// <summary>One file of a folder listing (Error: the reason a file could not be read, when given).</summary>
    public sealed record DirEntry(string File, string State, JsObject? Doc, string? Error = null);

    /// <summary>API reads.</summary>
    public static class DataReader
    {
        /// <summary>The components folder's environments file.</summary>
        public const string EnvironmentsPath = "components/environments.json";

        /// <summary>The permissions file.</summary>
        public const string PermissionsPath = "config/permissions.json";

        /// <summary>readJson.</summary>
        public static async Task<ReadDoc> ReadAsync(IApi api, string path)
        {
            JsValue r = await api.CallAsync("readJson", Js.Obj(("path", path))).ConfigureAwait(false);
            return new ReadDoc(Js.AsString(Js.Get(r, "state")) ?? "unreadable", Js.Get(r, "doc") as JsObject, Js.AsString(Js.Get(r, "error")));
        }

        /// <summary>readJson that must succeed: missing = not-found, anything else not ok = failed.</summary>
        public static async Task<JsObject> ReadRequiredAsync(IApi api, string path, string what)
        {
            ReadDoc d = await ReadAsync(api, path).ConfigureAwait(false);
            if (d.State == "ok") return d.Doc!;
            if (d.State == "missing") throw ToolFailure.NotFound(what + " not found (" + path + ")");
            throw new ToolFailure("failed", what + " cannot be used: the file is " + d.State + (d.Error is null ? "" : " (" + d.Error + ")") + "; it is not changed.", Js.Obj(("path", path), ("fileState", d.State)));
        }

        /// <summary>loadDir (a missing folder is empty).</summary>
        public static async Task<List<DirEntry>> LoadDirAsync(IApi api, string dir)
        {
            JsValue r = await api.CallAsync("loadDir", Js.Obj(("dir", dir))).ConfigureAwait(false);
            return (Js.Get(r, "entries") as JsArray ?? new JsArray()).Items
                .Select(e => new DirEntry(Js.AsString(Js.Get(e, "file")) ?? "", Js.AsString(Js.Get(e, "state")) ?? "unreadable", Js.Get(e, "doc") as JsObject, Js.AsString(Js.Get(e, "error"))))
                .ToList();
        }

        /// <summary>list: the entries of a folder ({name, kind}); a missing folder is empty.</summary>
        public static async Task<List<(string Name, string Kind)>> ListAsync(IApi api, string dir)
        {
            JsValue r;
            try
            {
                r = await api.CallAsync("list", Js.Obj(("dir", dir))).ConfigureAwait(false);
            }
            catch (ApiCallException e) when (e.Status == 404)
            {
                return new List<(string, string)>();
            }
            return (r as JsArray ?? new JsArray()).Items.Select(e => (Js.AsString(Js.Get(e, "name")) ?? "", Js.AsString(Js.Get(e, "kind")) ?? "")).ToList();
        }

        /// <summary>The template file of an id.</summary>
        public static string TemplatePath(string templateId) => "templates/" + templateId + ".json";

        /// <summary>The settings document (C# null when it cannot be read).</summary>
        public static async Task<JsObject?> SettingsAsync(IApi api) => (await ReadAsync(api, ConfigDefaults.SettingsPath).ConfigureAwait(false)).Doc;

        /// <summary>The component library for validation: id -> kind, hidden, readable (a file counts only when read ok and named after its id).</summary>
        public static async Task<Dictionary<string, ComponentInfo>> LibraryAsync(IApi api)
        {
            var output = new Dictionary<string, ComponentInfo>(System.StringComparer.Ordinal);
            foreach (DirEntry e in await LoadDirAsync(api, "components").ConfigureAwait(false))
            {
                if (!e.File.StartsWith("cmp_", System.StringComparison.Ordinal)) continue;
                string id = e.File.EndsWith(".json", System.StringComparison.Ordinal) ? e.File.Substring(0, e.File.Length - 5) : e.File;
                if (!IdFactory.IsId(id, "cmp")) continue;
                bool readable = e.State == "ok" && e.Doc is not null && Js.IsString(e.Doc.Get("id"), id);
                JsValue? def = e.Doc?.Get("def");
                output[id] = new ComponentInfo(Js.AsString(Js.Get(def, "kind")), readable && Js.Truthy(Js.Get(def, "hidden")), readable);
            }
            return output;
        }

        /// <summary>An element's content (meta keys removed), or null.</summary>
        public static JsObject? Content(JsValue? el) => el is JsObject ? ElementModel.ContentOf(el) : null;
    }
}
