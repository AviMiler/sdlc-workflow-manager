// The export methods over HTTP: both folders get the CSV and PDF, one failing folder or a failed PDF does not stop the rest, only released versions, only report markup, identity, and who may check / pick folders.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using VersionTracker.Application.Exports;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Api.Tests
{
    public sealed class ExportApiTests : IDisposable
    {
        private const string User = "usr_dana0001", File1 = "versions/a.json", Html = "<style>p{color:red}</style><h1>גבייה</h1>";
        private readonly string dir = Path.Combine(Path.GetTempPath(), "vt-expapi-" + Guid.NewGuid().ToString("N"));

        private sealed class FakePrinter : IPdfPrinter
        {
            public string? Fail;
            public string Html = "";
            public int Calls;

            public Task<byte[]> PrintAsync(string html)
            {
                Calls++;
                Html = html;
                return Fail is null ? Task.FromResult(Encoding.ASCII.GetBytes("%PDF-x")) : throw new PdfException(Fail, "no");
            }
        }

        private sealed class FakePicker : IFolderPicker
        {
            public string? Start;

            public Task<PickResult> PickAsync(string? start) { Start = start; return Task.FromResult(new PickResult("picked", "M:\\x")); }
        }

        private readonly FakePrinter printer = new FakePrinter();
        private readonly FakePicker picker = new FakePicker();

        private string Main => Path.Combine(dir, "main");

        private string Backup => Path.Combine(dir, "backup");

        public ExportApiTests() { Directory.CreateDirectory(Main); Directory.CreateDirectory(Backup); }

        public void Dispose() => Directory.Delete(dir, true);

        private async Task<ServerFixture> StartAsync(string? main, string? backup, string status = "released", string enforcement = "off", params string[] roles)
        {
            ServerFixture f = await ServerFixture.StartAsync(s => { s.AddSingleton<IPdfPrinter>(printer); s.AddSingleton<IFolderPicker>(picker); });
            Put(f, File1, Js.Obj(("schemaVersion", 3), ("id", "ver_a"), ("meta", Js.Obj(("productId", Js.Obj(("value", "prd_a"))), ("versionNumber", Js.Obj(("value", "4.0"))),
                ("status", Js.Obj(("value", status), ("rev", 2), ("at", "2026-12-15T10:00:00.000Z")))))));
            JsObject settings = (JsObject)JsonReader.Parse(f.FileText("config/settings.json"));
            settings.Set("products", Js.Obj(("rev", 1), ("list", new JsArray(new JsValue[] { Js.Obj(("id", "prd_a"), ("name", "גבייה")) }))));
            if (main is not null) settings.Set("exportFolder", main);
            if (backup is not null) settings.Set("backupFolder", backup);
            Put(f, "config/settings.json", settings);
            Put(f, "config/users.json", Js.Obj(("schemaVersion", 1), ("users", Js.Obj((User, Js.Obj(("name", "דנה"), ("status", "active"), ("positions", new JsArray()), ("directRoles", Js.StringArray(roles)), ("rev", 1)))))));
            JsObject role = Js.Obj(("id", "role_set"), ("name", "הגדרות"), ("objects", Js.StringArray(new[] { "settings.manage" })), ("hidden", false));
            if (enforcement == "on") Put(f, "config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", Js.Obj(("rev", 1), ("list", new JsArray(new JsValue[] { role })))), ("positionRoles", new JsObject()), ("memberships", new JsObject())));
            return f;
        }

        private static void Put(ServerFixture f, string path, JsObject doc) => File.WriteAllText(Path.Combine(f.Data, path), JsonWriter.Stringify(doc));

        private static JsObject Request(string path = File1, string html = Html) => Js.Obj(("path", path), ("csv", "\ufeffa,b"), ("html", html));

        private static string Statuses(JsValue body) => string.Join(",", ((JsArray)Js.Get(body, "targets")!).Items.Select(t => Js.AsString(Js.Get(t, "status"))));

        [Fact]
        public async Task BothFoldersGetTheSameFilesUnderTheReleaseMonth()
        {
            await using ServerFixture f = await StartAsync(Main, Backup);
            var (status, body) = await f.PostAsync("exportVersion", Request(), User);
            Assert.Equal((200, "done", "ok,ok"), (status, Js.AsString(Js.Get(body, "status")), Statuses(body)));
            Assert.Equal("2026/12/גבייה - 4.0", Js.AsString(Js.Get(body, "folder")));
            foreach (string root in new[] { Main, Backup })
            {
                string target = Path.Combine(root, "2026", "12", "גבייה - 4.0");
                Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF, (byte)'a' }, File.ReadAllBytes(Path.Combine(target, "גבייה_4.0.csv")).Take(4));
                Assert.Equal("%PDF-x", File.ReadAllText(Path.Combine(target, "גבייה_4.0.pdf")));
            }
            Assert.Equal(1, printer.Calls); // one print, two copies
            Assert.Contains("default-src 'none'", printer.Html);
            Assert.Equal("ok,ok", Statuses((await f.PostAsync("exportVersion", Request(), User)).Body)); // again: overwrites
        }

        [Fact]
        public async Task EachFolderStandsOnItsOwn()
        {
            await using ServerFixture f = await StartAsync(Path.Combine(dir, "gone"), Backup);
            Assert.Equal("missing,ok", Statuses((await f.PostAsync("exportVersion", Request(), User)).Body));
            Assert.True(File.Exists(Path.Combine(Backup, "2026", "12", "גבייה - 4.0", "גבייה_4.0.pdf")));
            Assert.False(Directory.Exists(Path.Combine(dir, "gone")));
        }

        [Fact]
        public async Task WithoutFoldersNothingIsPrinted()
        {
            await using ServerFixture f = await StartAsync(null, "");
            Assert.Equal("not-set,not-set", Statuses((await f.PostAsync("exportVersion", Request(), User)).Body));
            Assert.Equal(0, printer.Calls);
        }

        [Fact]
        public async Task AFailedPdfStillSavesTheCsv()
        {
            printer.Fail = "no-browser";
            await using ServerFixture f = await StartAsync(Main, null);
            JsValue body = (await f.PostAsync("exportVersion", Request(), User)).Body;
            Assert.Equal("ok,not-set", Statuses(body));
            Assert.Equal("no-browser", Js.AsString(Js.Get(Js.Get(body, "pdf"), "reason")));
            Assert.Equal("גבייה_4.0.csv", Path.GetFileName(Directory.GetFiles(Path.Combine(Main, "2026", "12", "גבייה - 4.0")).Single()));
        }

        [Theory]
        [InlineData("cancelled", File1, "not-released")]
        [InlineData("active", File1, "not-released")]
        [InlineData("released", "versions/none.json", "version-unreadable")]
        [InlineData("released", "config/users.json", "version-unreadable")]
        public async Task OnlyAReleasedVersionFileIsExported(string stored, string path, string expected)
        {
            await using ServerFixture f = await StartAsync(Main, Backup, stored);
            Assert.Equal(expected, Js.AsString(Js.Get((await f.PostAsync("exportVersion", Request(path), User)).Body, "status")));
            Assert.Empty(Directory.EnumerateFileSystemEntries(Main));
        }

        [Theory]
        [InlineData("<script>1</script>")]
        [InlineData("<iframe src=x>")]
        [InlineData("<meta http-equiv=refresh>")]
        [InlineData("<img src=x>")]
        [InlineData("<!-- x -->")]
        public async Task OtherMarkupIsRefused(string html)
        {
            await using ServerFixture f = await StartAsync(Main, Backup);
            Assert.Equal(400, (await f.PostAsync("exportVersion", Request(html: html), User)).Status);
            Assert.Equal(0, printer.Calls);
        }

        [Fact]
        public async Task EveryMethodNeedsAUser()
        {
            await using ServerFixture f = await StartAsync(Main, Backup);
            Assert.Equal(401, (await f.PostAsync("exportVersion", Request())).Status);
            Assert.Equal(401, (await f.PostAsync("checkFolder", Js.Obj(("folder", Main)))).Status);
            Assert.Equal(401, (await f.PostAsync("pickFolder", new JsObject())).Status);
        }

        [Fact]
        public async Task FoldersAreCheckedAndPicked()
        {
            await using ServerFixture f = await StartAsync(null, null);
            Assert.Equal("ok", Js.AsString(Js.Get((await f.PostAsync("checkFolder", Js.Obj(("folder", Main)), User)).Body, "status")));
            Assert.Equal("data-folder", Js.AsString(Js.Get((await f.PostAsync("checkFolder", Js.Obj(("folder", Path.Combine(f.Data, "versions"))), User)).Body, "status")));
            JsValue picked = (await f.PostAsync("pickFolder", Js.Obj(("start", Main)), User)).Body;
            Assert.Equal(("picked", "M:\\x", Main), (Js.AsString(Js.Get(picked, "status")), Js.AsString(Js.Get(picked, "folder")), picker.Start));
        }

        [Fact]
        public async Task WithEnforcementOnlySettingsManagersTouchTheFoldersButEveryoneExports()
        {
            await using ServerFixture f = await StartAsync(Main, Backup, enforcement: "on");
            Assert.Equal(403, (await f.PostAsync("checkFolder", Js.Obj(("folder", Main)), User)).Status);
            Assert.Equal(403, (await f.PostAsync("pickFolder", new JsObject(), User)).Status);
            Assert.Equal("ok,ok", Statuses((await f.PostAsync("exportVersion", Request(), User)).Body));
        }

        [Theory]
        [InlineData("M:\\exports", "saved")]
        [InlineData("", "saved")]
        [InlineData("exports", "forbidden")]
        public async Task TheSettingTakesAFullPathOrNothing(string folder, string expected)
        {
            await using ServerFixture f = await StartAsync(Main, null, "released", "on", "role_set");
            Assert.Equal(200, (await f.PostAsync("checkFolder", Js.Obj(("folder", Main)), User)).Status);
            JsObject dirty = Js.Obj(("exportFolder", Js.Obj(("baseRev", JsNull.Instance), ("newContent", folder), ("note", ""))));
            JsValue body = (await f.PostAsync("save", Js.Obj(("path", "config/settings.json"), ("dirty", dirty)), User)).Body;
            Assert.Equal(expected, Js.AsString(Js.Get(body, "status")));
        }
    }
}
