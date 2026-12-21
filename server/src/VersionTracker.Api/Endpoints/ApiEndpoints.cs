// HTTP routes: GET /api/health -> {ok, mode:'server', version}; POST /api/<method> -> the method's JSON result, or an error envelope. Reads X-VT-User; a write sent with X-VT-Client: mcp gets an info log line (user, method, path, outcome) and is marked as from the MCP server for the authorizer; writes JSON with the JSON.stringify-equivalent writer.
using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using VersionTracker.Domain.Json;

namespace VersionTracker.Api.Endpoints
{
    /// <summary>Route registration.</summary>
    public static class ApiEndpoints
    {
        /// <summary>The identity header.</summary>
        public const string UserHeader = "X-VT-User";

        /// <summary>The client header: "mcp" from the MCP server (docs/MCP_PLAN.md §4.5): the log line, and the authorizer's MCP admin and request rules (SPEC §5.16).</summary>
        public const string ClientHeader = "X-VT-Client";

        /// <summary>The server version reported by /api/health.</summary>
        public static string Version
        {
            get
            {
                Version? v = typeof(ApiEndpoints).Assembly.GetName().Version;
                return v is null ? "0.0.0" : v.Major + "." + v.Minor + "." + v.Build;
            }
        }

        /// <summary>Maps /api/health and /api/{method}.</summary>
        public static void MapApi(this IEndpointRouteBuilder app)
        {
            app.MapGet("/api/health", (HttpContext ctx) => WriteJson(ctx, 200, Js.Obj(("ok", true), ("mode", "server"), ("version", Version))));
            app.MapPost("/api/{method}", HandleAsync);
        }

        private static async Task HandleAsync(HttpContext ctx, string method)
        {
            StoreMethods methods = ctx.RequestServices.GetRequiredService<StoreMethods>();
            if (!methods.Has(method))
            {
                await WriteJson(ctx, 404, ApiError.Envelope("UnknownMethodError", "Unknown method: " + method + ". Known: " + string.Join(", ", methods.Names)));
                return;
            }
            JsValue result;
            string? user = ctx.Request.Headers[UserHeader];
            bool viaMcp = string.Equals(ctx.Request.Headers[ClientHeader], "mcp", StringComparison.Ordinal);
            bool logMcp = StoreMethods.IsWrite(method) && viaMcp;
            RequestBody? body = null;
            try
            {
                string text;
                using (var reader = new StreamReader(ctx.Request.Body, new UTF8Encoding(false, false)))
                {
                    text = await reader.ReadToEndAsync();
                }
                body = RequestBody.Parse(text);
                result = await methods.InvokeAsync(method, body, string.IsNullOrEmpty(user) ? null : user, viaMcp);
            }
            catch (Exception e)
            {
                ApiError err = ApiError.From(e);
                if (err.Status >= 500)
                {
                    Logger(ctx).LogError(e, "POST /api/{Method} failed", method);
                }
                if (logMcp) LogMcp(ctx, user, method, body, "error " + err.Status);
                await WriteJson(ctx, err.Status, err.Body);
                return;
            }
            if (logMcp) LogMcp(ctx, user, method, body, Outcome(result));
            await WriteJson(ctx, 200, result);
        }

        private static ILogger Logger(HttpContext ctx) => ctx.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("VersionTracker.Api");

        private static void LogMcp(HttpContext ctx, string? user, string method, RequestBody? body, string outcome)
        {
            string? path = (body?.Optional("path") as JsString)?.Value;
            Logger(ctx).LogInformation("mcp write: user={User} method={Method} path={Path} outcome={Outcome}", user ?? "-", method, path ?? "-", outcome);
        }

        /// <summary>The result's status ('saved', 'forbidden', ...), or ok/not-ok for {ok} results.</summary>
        private static string Outcome(JsValue result)
        {
            if (Js.Get(result, "status") is JsString s) return s.Value;
            JsValue? ok = Js.Get(result, "ok");
            return ok is null ? "done" : Js.Truthy(ok) ? "ok" : "not-ok";
        }

        private static Task WriteJson(HttpContext ctx, int status, JsValue body)
        {
            ctx.Response.StatusCode = status;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            return ctx.Response.WriteAsync(JsonWriter.Stringify(body)!, Encoding.UTF8);
        }
    }
}
