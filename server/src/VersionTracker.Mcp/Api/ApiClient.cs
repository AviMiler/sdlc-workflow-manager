// The MCP server's only way to the data: POST <ApiUrl>/api/<method> with X-VT-User and X-VT-Client: mcp. A connection failure becomes ApiUnavailableException; an error envelope ({error:{name, message, verdict?}}) becomes ApiCallException.
using System;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Api
{
    /// <summary>The API cannot be reached (not running, wrong address, timeout).</summary>
    public sealed class ApiUnavailableException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public ApiUnavailableException(string message, Exception? inner = null) : base(message, inner) { }
    }

    /// <summary>The API answered with an error envelope.</summary>
    public sealed class ApiCallException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public ApiCallException(int status, string name, string message, JsValue? verdict) : base(message)
        {
            Status = status;
            Name = name;
            Verdict = verdict;
        }

        /// <summary>HTTP status.</summary>
        public int Status { get; }

        /// <summary>Error name (BadRequestError, UnauthenticatedError, ForbiddenError, NotFoundError, Error).</summary>
        public string Name { get; }

        /// <summary>The authorizer's verdict for ForbiddenError.</summary>
        public JsValue? Verdict { get; }
    }

    /// <summary>One API call (an interface so tests can count or fake calls).</summary>
    public interface IApi
    {
        /// <summary>The address shown to the agent.</summary>
        string BaseUrl { get; }

        /// <summary>Calls a method and returns its JSON result.</summary>
        Task<JsValue> CallAsync(string method, JsObject body);
    }

    /// <summary>HTTP implementation.</summary>
    public sealed class ApiClient : IApi, IDisposable
    {
        /// <summary>The identity header.</summary>
        public const string UserHeader = "X-VT-User";

        /// <summary>The client header (the API logs MCP writes).</summary>
        public const string ClientHeader = "X-VT-Client";

        private readonly HttpClient http;
        private readonly string user;

        /// <summary>Creates a client for the API at baseUrl acting for user.</summary>
        public ApiClient(string baseUrl, string user, HttpMessageHandler? handler = null)
        {
            BaseUrl = baseUrl.TrimEnd('/');
            this.user = user;
            http = handler is null ? new HttpClient() : new HttpClient(handler);
            http.Timeout = TimeSpan.FromSeconds(30);
        }

        /// <inheritdoc />
        public string BaseUrl { get; }

        /// <inheritdoc />
        public async Task<JsValue> CallAsync(string method, JsObject body)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, BaseUrl + "/api/" + method)
            {
                Content = new StringContent(JsonWriter.Stringify(body)!, new UTF8Encoding(false), "application/json")
            };
            req.Headers.Add(UserHeader, user);
            req.Headers.Add(ClientHeader, "mcp");
            HttpResponseMessage res;
            string text;
            try
            {
                res = await http.SendAsync(req).ConfigureAwait(false);
                text = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
            }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException)
            {
                throw new ApiUnavailableException("The server is not available at " + BaseUrl + " (" + e.Message + ")", e);
            }
            using (res)
            {
                JsValue parsed;
                try
                {
                    parsed = JsonReader.Parse(text);
                }
                catch (JsonParseException)
                {
                    throw new ApiUnavailableException("The server at " + BaseUrl + " did not answer with JSON (HTTP " + (int)res.StatusCode + ")");
                }
                if (res.IsSuccessStatusCode) return parsed;
                JsValue? err = Js.Get(parsed, "error");
                throw new ApiCallException((int)res.StatusCode, Js.AsString(Js.Get(err, "name")) ?? "Error", Js.AsString(Js.Get(err, "message")) ?? ("HTTP " + (int)res.StatusCode), Js.Get(err, "verdict"));
            }
        }

        /// <inheritdoc />
        public void Dispose() => http.Dispose();
    }
}
