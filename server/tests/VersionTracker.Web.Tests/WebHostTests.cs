// Web host behaviour over HTTP: serves the app's files with UTF-8 types, "/" -> tracker.html, /vt-server.json; refuses data folders, server/, docs, other types, traversal and encodings; never lists a folder; refuses to start with bad settings.
using System;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Web.Hosting;
using Xunit;

namespace VersionTracker.Web.Tests
{
    /// <summary>End-to-end tests of the web host.</summary>
    public sealed class WebHostTests
    {
        [Fact]
        public async Task RootRedirectsToTheStartPage()
        {
            await using WebFixture f = await WebFixture.StartAsync();
            using HttpResponseMessage res = await f.Http.GetAsync("/");
            Assert.Equal(302, (int)res.StatusCode);
            Assert.Equal("/tracker.html", res.Headers.Location!.OriginalString);
        }

        [Theory]
        [InlineData("/tracker.html", "text/html; charset=utf-8")]
        [InlineData("/js/ui/app.js", "text/javascript; charset=utf-8")]
        [InlineData("/js/core/storage.js", "text/javascript; charset=utf-8")]
        [InlineData("/css/app.css", "text/css; charset=utf-8")]
        [InlineData("/assets/favicon.png", "image/png")]
        [InlineData("/assets/favicon.ico", "image/x-icon")]
        public async Task ServesTheAppFiles(string path, string type)
        {
            await using WebFixture f = await WebFixture.StartAsync();
            using HttpResponseMessage res = await f.Http.GetAsync(path);
            Assert.Equal(200, (int)res.StatusCode);
            Assert.Equal(type, res.Content.Headers.ContentType!.ToString());
            Assert.Equal("nosniff", res.Headers.GetValues("X-Content-Type-Options").Single());
            Assert.Equal("no-cache", res.Headers.CacheControl!.ToString());
        }

        [Fact]
        public async Task ServesTheFileBytesUnchanged()
        {
            await using WebFixture f = await WebFixture.StartAsync();
            byte[] body = await f.Http.GetByteArrayAsync("/js/ui/app.js");
            Assert.Equal("// app ש", new UTF8Encoding(false).GetString(body));
        }

        [Fact]
        public async Task ServerConfigGivesTheApiAddress()
        {
            await using WebFixture f = await WebFixture.StartAsync();
            using HttpResponseMessage res = await f.Http.GetAsync("/vt-server.json");
            Assert.Equal(200, (int)res.StatusCode);
            Assert.Equal("application/json; charset=utf-8", res.Content.Headers.ContentType!.ToString());
            Assert.Equal("no-store", res.Headers.CacheControl!.ToString());
            Assert.Equal("{\"api\":\"http://127.0.0.1:5080\"}", await res.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task ServerConfigFollowsTheApiUrlSetting()
        {
            await using WebFixture f = await WebFixture.StartAsync("--ApiUrl=http://localhost:6123/");
            Assert.Equal("{\"api\":\"http://localhost:6123\"}", await f.Http.GetStringAsync("/vt-server.json"));
        }

        [Theory]
        [InlineData("/config/users.json")]
        [InlineData("/config/permissions.json")]
        [InlineData("/versions/a.json")]
        [InlineData("/templates/t.json")]
        [InlineData("/archive/2026/a.json")]
        [InlineData("/components/cmp_abcdefgh.json")]
        [InlineData("/server/VersionTracker.sln")]
        [InlineData("/server/src/VersionTracker.Api/appsettings.json")]
        [InlineData("/docs/SERVER_PLAN.md")]
        [InlineData("/SPEC.md")]
        [InlineData("/.git/config")]
        [InlineData("/tests/run.js")]
        [InlineData("/js/data.json")]
        [InlineData("/assets/sub/x.png")]
        [InlineData("/Tracker.html")]
        [InlineData("/JS/ui/app.js")]
        [InlineData("/js/ui/APP.JS")]
        [InlineData("/nothing-here.js")]
        public async Task RefusesEverythingElse(string path)
        {
            await using WebFixture f = await WebFixture.StartAsync();
            using HttpResponseMessage res = await f.Http.GetAsync(path);
            Assert.Equal(404, (int)res.StatusCode);
            Assert.Empty(await res.Content.ReadAsByteArrayAsync());
        }

        [Theory]
        [InlineData("/js/")]
        [InlineData("/js")]
        [InlineData("/css/")]
        [InlineData("/assets/")]
        [InlineData("/config/")]
        [InlineData("/server/")]
        public async Task NeverListsAFolder(string path)
        {
            await using WebFixture f = await WebFixture.StartAsync();
            using HttpResponseMessage res = await f.Http.GetAsync(path);
            Assert.Equal(404, (int)res.StatusCode);
        }

        [Theory]
        [InlineData("/js/../config/users.json")]
        [InlineData("/js/%2e%2e/config/users.json")]
        [InlineData("/js/%2E%2E/%2E%2E/server/VersionTracker.sln")]
        [InlineData("/js%2f..%2fconfig%2fusers.json")]
        [InlineData("/js/ui/..%5c..%5cconfig%5cusers.json")]
        [InlineData("/js%5cui%5capp.js")]
        [InlineData("/js/ui/app.js.")]
        [InlineData("/js/ui/app.js%20")]
        [InlineData("/js/ui/app.js::$DATA")]
        [InlineData("/tracker.html::$DATA")]
        [InlineData("/./config/users.json")]
        [InlineData("/%2e/config/users.json")]
        [InlineData("/config%2fusers.json")]
        public async Task RefusesTraversalAndOddEncodings(string rawPath)
        {
            await using WebFixture f = await WebFixture.StartAsync();
            int status = await f.RawGetStatusAsync(rawPath);
            Assert.NotEqual(200, status);
            Assert.True(status == 400 || status == 404, rawPath + " -> " + status);
        }

        [Fact]
        public async Task RefusesWritesToAppFiles()
        {
            await using WebFixture f = await WebFixture.StartAsync();
            int status = await f.RawGetStatusAsync("/tracker.html", "POST");
            Assert.NotEqual(200, status);
        }

        [Fact]
        public async Task HasNoApi()
        {
            await using WebFixture f = await WebFixture.StartAsync();
            using HttpResponseMessage health = await f.Http.GetAsync("/api/health");
            Assert.Equal(404, (int)health.StatusCode);
            Assert.Equal(404, await f.RawGetStatusAsync("/api/readJson", "POST"));
        }

        [Fact]
        public void RefusesToStartWithoutAnAppFolder()
        {
            WebStartupException e = Assert.Throws<WebStartupException>(() => PageHost.Create(new[] { "--Port=0" }));
            Assert.Contains("No app folder", e.Message);
        }

        [Fact]
        public void RefusesAFolderWithoutTheStartPage()
        {
            string empty = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "vt-web-empty-" + Guid.NewGuid().ToString("N"));
            System.IO.Directory.CreateDirectory(empty);
            try
            {
                WebStartupException e = Assert.Throws<WebStartupException>(() => PageHost.Create(new[] { "--AppFolder=" + empty, "--Port=0" }));
                Assert.Contains("tracker.html", e.Message);
            }
            finally { System.IO.Directory.Delete(empty, true); }
        }

        [Theory]
        [InlineData("--ApiUrl=ftp://127.0.0.1:5080")]
        [InlineData("--ApiUrl=http://127.0.0.1:5080/api")]
        [InlineData("--ApiUrl=127.0.0.1:5080")]
        [InlineData("--Port=70000")]
        [InlineData("--BindAddress=localhost")]
        public void RefusesBadSettings(string arg)
        {
            string folder = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "vt-web-bad-" + Guid.NewGuid().ToString("N"));
            System.IO.Directory.CreateDirectory(folder);
            try
            {
                WebFixture.WriteAppFolder(folder);
                Assert.Throws<WebStartupException>(() => PageHost.Create(new[] { "--AppFolder=" + folder, "--Port=0", arg }));
            }
            finally { System.IO.Directory.Delete(folder, true); }
        }
    }
}
