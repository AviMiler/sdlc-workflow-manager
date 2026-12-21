// Reads config/mcp-admin.json for the MCP server (SPEC §5.16) on every tools/list and tools/call: missing = every tool on and none needs approval; a file that exists but cannot be used (corrupt, newer, unreadable) fails closed: every tool is off.
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Mcp;
using VersionTracker.Mcp.Api;

namespace VersionTracker.Mcp.Approvals
{
    /// <summary>What the admin file said. Broken: it exists but cannot be used (State tells why); Doc is null for a missing or broken file.</summary>
    public sealed record AdminRead(bool Broken, string State, JsObject? Doc)
    {
        /// <summary>The policy of one tool (a broken file turns every tool off).</summary>
        public ToolPolicy PolicyOf(string tool) => Broken ? new ToolPolicy(false, false, "") : McpAdmin.PolicyOf(Doc, tool);
    }

    /// <summary>The admin file reader.</summary>
    public static class ToolAdmin
    {
        /// <summary>Reads the file through the API (throws ApiUnavailableException when the API is down).</summary>
        public static async Task<AdminRead> ReadAsync(IApi api)
        {
            JsValue read = await api.CallAsync("readJson", Js.Obj(("path", McpAdmin.Path))).ConfigureAwait(false);
            string state = Js.AsString(Js.Get(read, "state")) ?? "unreadable";
            if (state == "missing") return new AdminRead(false, state, null);
            if (state == "ok" && Js.Get(read, "doc") is JsObject doc) return new AdminRead(false, state, doc);
            return new AdminRead(true, state, null);
        }

        /// <summary>The 'disabled' result of a tool that is off (or of every tool while the admin file is broken).</summary>
        public static JsObject Disabled(string tool, AdminRead admin) => admin.Broken
            ? Js.Obj(("status", "disabled"), ("message", "Every tool is turned off: " + McpAdmin.Path + " could not be used (" + admin.State + "). Nothing was done. Ask the user to tell the Version Tracker administrator."))
            : Js.Obj(("status", "disabled"), ("message", "The tool " + tool + " is turned off by the Version Tracker administrator. Nothing was done; do not try to reach the same result another way without asking the user."));
    }
}
