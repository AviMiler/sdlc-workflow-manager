// The static tool list and the call pipeline: identity gate first (every call, reads too), then the handler; every failure (bad input, refused, conflict, API down) comes back as a structured result with isError so the agent can correct itself. One stderr log line per call.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Identity;

namespace VersionTracker.Mcp.Tools
{
    /// <summary>Tools by name and the call pipeline.</summary>
    public sealed class ToolRegistry
    {
        private static readonly HashSet<string> ErrorStatuses = new HashSet<string>(StringComparer.Ordinal)
        {
            "invalid", "duplicate", "conflict", "stale", "needs-note", "locked", "gate-blocked", "forbidden", "not-active", "unavailable", "failed", "not-found"
        };

        private readonly Dictionary<string, ToolSpec> byName;
        private readonly List<ToolSpec> ordered;
        private readonly UserGate gate;
        private readonly IApi api;
        private readonly Func<string> now;
        private readonly Func<double> rng;
        private readonly Action<string> log;

        /// <summary>Creates the registry.</summary>
        public ToolRegistry(IEnumerable<ToolSpec> tools, UserGate gate, IApi api, Func<string> now, Func<double> rng, Action<string> log)
        {
            ordered = tools.ToList();
            byName = ordered.ToDictionary(t => t.Name, StringComparer.Ordinal);
            this.gate = gate;
            this.api = api;
            this.now = now;
            this.rng = rng;
            this.log = log;
        }

        /// <summary>The tools in listing order.</summary>
        public IReadOnlyList<ToolSpec> Tools => ordered;

        /// <summary>True for a known tool.</summary>
        public bool Has(string name) => byName.ContainsKey(name);

        /// <summary>Runs a tool: (structured result, isError).</summary>
        public async Task<(JsObject Result, bool IsError)> CallAsync(string name, JsObject arguments)
        {
            ToolSpec tool = byName[name];
            JsObject result;
            try
            {
                GateResult g = await gate.CheckAsync().ConfigureAwait(false);
                if (!g.Ok) result = Js.Obj(("status", "not-active"), ("userStatus", g.Status), ("message", g.Reason ?? "not active"));
                else result = await tool.Run(new ToolContext(arguments, g, api, now, rng)).ConfigureAwait(false);
            }
            catch (ToolFailure f)
            {
                result = f.ToJs();
            }
            catch (ApiUnavailableException e)
            {
                result = Js.Obj(("status", "unavailable"), ("message", e.Message));
            }
            catch (ApiCallException e)
            {
                string status = e.Status switch { 401 => "not-active", 403 => "forbidden", 400 => "invalid", 404 => "not-found", _ => "failed" };
                result = Js.Obj(("status", status), ("message", e.Message), ("verdict", e.Verdict));
            }
            catch (Exception e)
            {
                log("mcp: tool " + name + " failed: " + e);
                result = Js.Obj(("status", "failed"), ("message", e.Message));
            }
            string outcome = Js.AsString(result.Get("status")) ?? "ok";
            log("mcp: user=" + gate.UserId + " tool=" + name + " status=" + outcome);
            return (result, ErrorStatuses.Contains(outcome));
        }
    }
}
