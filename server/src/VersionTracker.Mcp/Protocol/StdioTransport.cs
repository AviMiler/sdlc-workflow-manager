// stdio transport: one JSON-RPC message per line on stdin, one response per line on stdout (UTF-8 without BOM, flushed per message). Messages are handled in order; stdout carries protocol only.
using System;
using System.IO;
using System.Threading.Tasks;

namespace VersionTracker.Mcp.Protocol
{
    /// <summary>Reads lines until end of input.</summary>
    public static class StdioTransport
    {
        /// <summary>Runs the loop over the given streams until input ends.</summary>
        public static async Task RunAsync(McpDispatcher dispatcher, TextReader input, TextWriter output, Action<string> log)
        {
            while (true)
            {
                string? line = await input.ReadLineAsync().ConfigureAwait(false);
                if (line is null) return;
                string? response;
                try
                {
                    response = await dispatcher.HandleLineAsync(line).ConfigureAwait(false);
                }
                catch (Exception e)
                {
                    log("mcp: message failed: " + e);
                    response = Domain.Json.JsonWriter.Stringify(JsonRpc.Error(null, JsonRpc.InternalError, "Internal error: " + e.Message));
                }
                if (response is null) continue;
                await output.WriteAsync(response + "\n").ConfigureAwait(false);
                await output.FlushAsync().ConfigureAwait(false);
            }
        }
    }
}
