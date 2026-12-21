// The tool model: a tool's static description (name, description, input schema, hints) and its handler; the context a handler gets (arguments, the gated user, the API, clock and id source); the error a handler throws for bad input or a refused action.
using System;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Identity;

namespace VersionTracker.Mcp.Tools
{
    /// <summary>A tool result that is not a success: Status is one of the write statuses (invalid, duplicate, conflict, stale, needs-note, locked, gate-blocked, forbidden, not-active, unavailable, failed, not-found).</summary>
    public sealed class ToolFailure : Exception
    {
        /// <summary>Creates the failure; details are merged into the structured result.</summary>
        public ToolFailure(string status, string message, JsObject? details = null) : base(message)
        {
            Status = status;
            Details = details;
        }

        /// <summary>The status.</summary>
        public string Status { get; }

        /// <summary>Extra structured details.</summary>
        public JsObject? Details { get; }

        /// <summary>{status, message, ...details}.</summary>
        public JsObject ToJs()
        {
            JsObject o = Js.Obj(("status", Status), ("message", Message));
            if (Details is not null) foreach (string k in Details.Keys) o.Set(k, Details.Get(k));
            return o;
        }

        /// <summary>An 'invalid' failure (bad arguments).</summary>
        public static ToolFailure Invalid(string message, JsObject? details = null) => new ToolFailure("invalid", message, details);

        /// <summary>A 'not-found' failure.</summary>
        public static ToolFailure NotFound(string message) => new ToolFailure("not-found", message);
    }

    /// <summary>What a handler receives.</summary>
    public sealed class ToolContext
    {
        /// <summary>Creates the context.</summary>
        public ToolContext(JsObject arguments, GateResult gate, IApi api, Func<string> now, Func<double> rng)
        {
            Args = new ToolArgs(arguments);
            Gate = gate;
            Api = api;
            Now = now;
            Rng = rng;
        }

        /// <summary>The arguments.</summary>
        public ToolArgs Args { get; }

        /// <summary>The identity gate's answer (always Ok inside a handler).</summary>
        public GateResult Gate { get; }

        /// <summary>The API.</summary>
        public IApi Api { get; }

        /// <summary>ISO time source.</summary>
        public Func<string> Now { get; }

        /// <summary>Random source for new ids.</summary>
        public Func<double> Rng { get; }

        /// <summary>The acting user as an element author (the API sets the real author from X-VT-User).</summary>
        public Actor Actor => new Actor(Js.AsString(Gate.User!.Get("id"))!, Js.AsString(Gate.User.Get("name")) ?? "");
    }

    /// <summary>A tool: its listing entry and handler.</summary>
    public sealed record ToolSpec(string Name, string Title, string Description, JsObject InputSchema, bool ReadOnly, bool Destructive, Func<ToolContext, Task<JsObject>> Run)
    {
        /// <summary>The tools/list entry.</summary>
        public JsObject ToJs() => Js.Obj(
            ("name", Name), ("title", Title), ("description", Description), ("inputSchema", InputSchema),
            ("outputSchema", Js.Obj(("type", "object"), ("properties", Js.Obj(("status", Js.Obj(("type", "string"))))))),
            ("annotations", Js.Obj(("title", Title), ("readOnlyHint", ReadOnly), ("destructiveHint", Destructive), ("idempotentHint", ReadOnly), ("openWorldHint", false))));
    }
}
