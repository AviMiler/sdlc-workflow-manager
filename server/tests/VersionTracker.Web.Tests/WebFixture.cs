// Test host: a temp app folder (tracker.html, js/, css/, assets/ plus data folders and server/ files that must never be served) and the real web host on 127.0.0.1 with a free port; raw HTTP helper for paths HttpClient would normalize.
using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using VersionTracker.Web.Hosting;

namespace VersionTracker.Web.Tests
{
    /// <summary>A running web host over a temp app folder.</summary>
    public sealed class WebFixture : IAsyncDisposable
    {
        private WebApplication? app;

        /// <summary>The app folder.</summary>
        public string Folder { get; } = Path.Combine(Path.GetTempPath(), "vt-web-" + Guid.NewGuid().ToString("N"));

        /// <summary>HTTP client bound to the host (redirects are not followed).</summary>
        public HttpClient Http { get; private set; } = new HttpClient();

        /// <summary>The host's base address.</summary>
        public Uri Base { get; private set; } = new Uri("http://127.0.0.1/");

        /// <summary>Writes the temp app folder: app files, and files that must stay private.</summary>
        public static void WriteAppFolder(string folder)
        {
            void Put(string rel, string text)
            {
                string full = Path.Combine(folder, rel.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(full)!);
                File.WriteAllText(full, text, new UTF8Encoding(false));
            }
            Put("tracker.html", "<!doctype html><title>מעקב</title>");
            Put("js/ui/app.js", "// app ש");
            Put("js/core/storage.js", "// storage");
            Put("js/data.json", "{\"secret\":1}");
            Put("css/app.css", "body{}");
            Directory.CreateDirectory(Path.Combine(folder, "assets"));
            File.WriteAllBytes(Path.Combine(folder, "assets", "favicon.png"), new byte[] { 137, 80, 78, 71 });
            File.WriteAllBytes(Path.Combine(folder, "assets", "favicon.ico"), new byte[] { 0, 0, 1, 0 });
            Put("assets/sub/x.png", "x");
            Put("config/users.json", "{\"users\":{}}");
            Put("config/permissions.json", "{}");
            Put("versions/a.json", "{}");
            Put("templates/t.json", "{}");
            Put("archive/2026/a.json", "{}");
            Put("components/cmp_abcdefgh.json", "{}");
            Put("server/VersionTracker.sln", "sln");
            Put("server/src/VersionTracker.Api/appsettings.json", "{}");
            Put("docs/SERVER_PLAN.md", "# plan");
            Put("SPEC.md", "# spec");
            Put(".git/config", "[core]");
            Put("tests/run.js", "// tests");
        }

        /// <summary>Starts the host over a fresh temp app folder with extra command-line arguments.</summary>
        public static async Task<WebFixture> StartAsync(params string[] extraArgs)
        {
            var f = new WebFixture();
            Directory.CreateDirectory(f.Folder);
            WriteAppFolder(f.Folder);
            f.app = PageHost.Create(new[] { "--AppFolder=" + f.Folder, "--Port=0" }.Concat(extraArgs).ToArray());
            await f.app.StartAsync();
            f.Base = new Uri(f.app.Urls.First());
            f.Http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = f.Base };
            return f;
        }

        /// <summary>Sends "GET &lt;rawPath&gt;" exactly as written (no client-side normalization) and returns the status code.</summary>
        public async Task<int> RawGetStatusAsync(string rawPath, string method = "GET")
        {
            using var tcp = new TcpClient();
            await tcp.ConnectAsync(Base.Host, Base.Port);
            using NetworkStream s = tcp.GetStream();
            byte[] req = Encoding.ASCII.GetBytes(method + " " + rawPath + " HTTP/1.1\r\nHost: " + Base.Authority + "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
            await s.WriteAsync(req, 0, req.Length);
            using var reader = new StreamReader(s, Encoding.ASCII);
            string? status = await reader.ReadLineAsync();
            string[] parts = (status ?? string.Empty).Split(' ');
            return parts.Length > 1 && int.TryParse(parts[1], out int code) ? code : -1;
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            Http.Dispose();
            if (app is not null)
            {
                await app.StopAsync();
                await app.DisposeAsync();
            }
            if (Directory.Exists(Folder)) Directory.Delete(Folder, true);
        }
    }
}
