// Test host: starts the real server in-process on 127.0.0.1 with a free port over a fresh temp data folder, and posts JSON with an optional X-VT-User header.
using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using VersionTracker.Api.Hosting;
using VersionTracker.Domain.Json;

namespace VersionTracker.Api.Tests
{
    /// <summary>A running server over a temp folder.</summary>
    public sealed class ServerFixture : IAsyncDisposable
    {
        private WebApplication? app;

        /// <summary>The data folder.</summary>
        public string Data { get; } = Path.Combine(Path.GetTempPath(), "vt-api-" + Guid.NewGuid().ToString("N"));

        /// <summary>HTTP client bound to the server.</summary>
        public HttpClient Http { get; private set; } = new HttpClient();

        /// <summary>Starts the server with extra command-line arguments.</summary>
        public static async Task<ServerFixture> StartAsync(params string[] extraArgs)
        {
            var f = new ServerFixture();
            Directory.CreateDirectory(f.Data);
            f.app = await ServerHost.CreateAsync(new[] { "--DataFolder=" + f.Data, "--Port=0" }.Concat(extraArgs).ToArray());
            await f.app.StartAsync();
            f.Http = new HttpClient { BaseAddress = new Uri(f.app.Urls.First()) };
            return f;
        }

        /// <summary>POST /api/&lt;method&gt; with a JSON body; returns status and parsed body.</summary>
        public async Task<(int Status, JsValue Body)> PostAsync(string method, JsValue body, string? user = null, string? rawBody = null)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/" + method)
            {
                Content = new StringContent(rawBody ?? JsonWriter.Stringify(body)!, Encoding.UTF8, "application/json")
            };
            if (user is not null) req.Headers.Add("X-VT-User", user);
            using HttpResponseMessage res = await Http.SendAsync(req);
            string text = await res.Content.ReadAsStringAsync();
            return ((int)res.StatusCode, JsonReader.Parse(text));
        }

        /// <summary>A data file's text as UTF-8.</summary>
        public string FileText(string relative) => Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(Data, relative)));

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            Http.Dispose();
            if (app is not null)
            {
                await app.StopAsync();
                await app.DisposeAsync();
            }
            if (Directory.Exists(Data)) Directory.Delete(Data, true);
        }
    }
}
