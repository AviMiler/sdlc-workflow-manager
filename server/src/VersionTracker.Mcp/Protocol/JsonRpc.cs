// JSON-RPC 2.0 message helpers for the MCP protocol: error codes, result and error responses (ids echoed as received).
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Protocol
{
    /// <summary>JSON-RPC 2.0 building blocks.</summary>
    public static class JsonRpc
    {
        /// <summary>Invalid JSON.</summary>
        public const int ParseError = -32700;

        /// <summary>Not a valid request object.</summary>
        public const int InvalidRequest = -32600;

        /// <summary>Unknown method.</summary>
        public const int MethodNotFound = -32601;

        /// <summary>Bad parameters (including an unknown tool name).</summary>
        public const int InvalidParams = -32602;

        /// <summary>Unexpected server failure.</summary>
        public const int InternalError = -32603;

        /// <summary>{jsonrpc, id, result}.</summary>
        public static JsObject Result(JsValue? id, JsValue result) => Js.Obj(("jsonrpc", "2.0"), ("id", id ?? JsNull.Instance), ("result", result));

        /// <summary>{jsonrpc, id, error:{code, message}}.</summary>
        public static JsObject Error(JsValue? id, int code, string message) => Js.Obj(("jsonrpc", "2.0"), ("id", id ?? JsNull.Instance), ("error", Js.Obj(("code", code), ("message", message))));
    }
}
