// The allow-list itself, and a check that every file the real tracker.html loads is allowed and exists (a new asset folder must be added to AppFileRules on purpose).
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Web.AppFiles;
using Xunit;

namespace VersionTracker.Web.Tests
{
    /// <summary>Unit tests of AppFileRules.</summary>
    public sealed class AppFileRulesTests
    {
        [Theory]
        [InlineData("/tracker.html")]
        [InlineData("tracker.html")]
        [InlineData("/js/ui/app.js")]
        [InlineData("/js/a.js")]
        [InlineData("/css/print.css")]
        [InlineData("/css/x/y.css")]
        [InlineData("/assets/favicon.ico")]
        [InlineData("/assets/icon-192.png")]
        public void Allows(string path) => Assert.True(AppFileRules.IsAllowed(path));

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("/")]
        [InlineData("/js")]
        [InlineData("/js/")]
        [InlineData("/js//app.js")]
        [InlineData("/js/../config/users.json")]
        [InlineData("/js/./app.js")]
        [InlineData("/js/.hidden.js")]
        [InlineData("/js/ui\\app.js")]
        [InlineData("/js/app.js::$DATA")]
        [InlineData("/js/app.js ")]
        [InlineData("/js/ app.js")]
        [InlineData("/js/.js")]
        [InlineData("/js/app.JS")]
        [InlineData("/js/app.json")]
        [InlineData("/js/app.js.map")]
        [InlineData("/css/app.js")]
        [InlineData("/assets/a.svg")]
        [InlineData("/assets/sub/a.png")]
        [InlineData("/index.html")]
        [InlineData("/TRACKER.HTML")]
        [InlineData("/config/users.json")]
        [InlineData("/versions/a.json")]
        [InlineData("/templates/t.json")]
        [InlineData("/archive/2026/a.json")]
        [InlineData("/components/cmp_abcdefgh.json")]
        [InlineData("/server/VersionTracker.sln")]
        [InlineData("/docs/SERVER_PLAN.md")]
        [InlineData("/tests/run.js")]
        [InlineData("/tools/parity/generate.js")]
        public void Refuses(string? path) => Assert.False(AppFileRules.IsAllowed(path));

        [Fact]
        public void EveryFileTheRealPageLoadsIsAllowedAndExists()
        {
            string? dir = System.AppContext.BaseDirectory;
            while (dir is not null && !File.Exists(Path.Combine(dir, "tracker.html"))) dir = Path.GetDirectoryName(dir);
            Assert.NotNull(dir);
            string html = File.ReadAllText(Path.Combine(dir!, "tracker.html"));
            string[] refs = Regex.Matches(html, "(?:src|href)=\"([^\"#:]+)\"").Select(m => m.Groups[1].Value).Distinct().ToArray();
            Assert.True(refs.Length > 50, "found only " + refs.Length + " references in tracker.html");
            foreach (string r in refs)
            {
                Assert.True(AppFileRules.IsAllowed(r), r + " is loaded by tracker.html but not served by the web host");
                Assert.True(File.Exists(Path.Combine(dir!, r.Replace('/', Path.DirectorySeparatorChar))), r + " does not exist");
            }
        }
    }
}
