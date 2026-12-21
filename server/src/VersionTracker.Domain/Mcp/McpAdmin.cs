// The MCP admin file config/mcp-admin.json (SPEC §5.16): {schemaVersion:1, tools:{<tool>: element {enabled, approval, explanation}}}. What it says about one tool (missing file or entry = on, no approval), the exact content an entry may hold, and the rules that apply to every write of the file whatever the enforcement mode (never from the MCP client, entries only, known tools, sound content).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Mcp
{
    /// <summary>What the admin file says about one tool.</summary>
    public sealed record ToolPolicy(bool Enabled, bool NeedsApproval, string Explanation)
    {
        /// <summary>The policy of a tool with no entry: on, no approval.</summary>
        public static readonly ToolPolicy Default = new ToolPolicy(true, false, "");
    }

    /// <summary>One refused path of a write: {path, reason}.</summary>
    public sealed record McpDenial(string Path, string Reason);

    /// <summary>The admin file.</summary>
    public static class McpAdmin
    {
        /// <summary>Its data path.</summary>
        public const string Path = "config/mcp-admin.json";

        /// <summary>Longest explanation.</summary>
        public const int MaxExplanation = 2000;

        private static readonly string[] ContentKeys = { "approval", "enabled", "explanation" };

        /// <summary>The empty file a first save creates: {schemaVersion:1, tools:{}}.</summary>
        public static JsObject EmptyDoc() => Js.Obj(("schemaVersion", 1), ("tools", new JsObject()));

        /// <summary>The policy of a tool in a readable admin document (null doc = no file). Off only for enabled === false; approval only for approval === true.</summary>
        public static ToolPolicy PolicyOf(JsObject? doc, string tool)
        {
            JsValue? tools = doc?.Get("tools");
            JsValue? entry = Js.IsPlain(tools) && Js.HasOwn(tools, tool) ? Js.Get(tools, tool) : null;
            if (!Js.IsPlain(entry)) return ToolPolicy.Default;
            return new ToolPolicy(
                !Js.StrictEquals(Js.Get(entry, "enabled"), JsBoolean.False),
                Js.StrictEquals(Js.Get(entry, "approval"), JsBoolean.True),
                Js.AsString(Js.Get(entry, "explanation")) ?? "");
        }

        /// <summary>Null when content is exactly {enabled: bool, approval: bool, explanation: string up to 2000}, with a non-blank explanation when approval is on; else what is wrong.</summary>
        public static string? ContentProblem(JsValue? content)
        {
            if (content is not JsObject o) return "content must be an object";
            if (!o.Keys.OrderBy(k => k, System.StringComparer.Ordinal).SequenceEqual(ContentKeys)) return "content must have exactly enabled, approval and explanation";
            if (o.Get("enabled") is not JsBoolean || o.Get("approval") is not JsBoolean) return "enabled and approval must be true or false";
            if (o.Get("explanation") is not JsString ex) return "explanation must be text";
            if (ex.Value.Length > MaxExplanation) return "explanation is longer than " + MaxExplanation;
            if (Js.StrictEquals(o.Get("approval"), JsBoolean.True) && Js.Trim(ex.Value).Length == 0) return "a tool that needs approval needs an explanation";
            return null;
        }

        /// <summary>
        /// The rules every write of the admin file must pass whatever the enforcement mode (the catalog object mcp.manage is judged after, by the enforcement mode):
        /// never from the MCP client; no whole-file write or removal; a create only of the empty file; a save only of `mcpTool:&lt;known tool&gt;` entries with sound content.
        /// </summary>
        public static List<McpDenial> Judge(string op, JsObject? dirty, JsValue? doc, bool viaMcp)
        {
            var denied = new List<McpDenial>();
            if (viaMcp) { denied.Add(new McpDenial(Path, "mcp-channel")); return denied; }
            if (op == "create")
            {
                if (!ElementModel.ContentEquals(doc, EmptyDoc())) denied.Add(new McpDenial(Path, "forbidden-content"));
                return denied;
            }
            if (op != "save") { denied.Add(new McpDenial(Path, "forbidden-document")); return denied; }
            foreach (string path in (dirty ?? new JsObject()).Keys)
            {
                ParsedPath? p = TryParse(path);
                JsValue? entry = dirty!.Get(path);
                if (p is null || p.Kind != "mcpTool" || McpToolCatalog.ByName(p.Key!) is null) denied.Add(new McpDenial(path, "unknown-path"));
                else if (JsProps.Has(entry, "deleted") || ContentProblem(Js.Get(entry, "newContent")) is not null) denied.Add(new McpDenial(path, "forbidden-content"));
            }
            return denied;
        }

        /// <summary>The parsed path, or null when it does not parse.</summary>
        public static ParsedPath? TryParse(string path)
        {
            try
            {
                return PathGrammar.Parse(path);
            }
            catch (PathException)
            {
                return null;
            }
        }
    }
}
