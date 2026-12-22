// End-to-end API tests: health, startup bootstrap and refusals, a version created and saved against a temp folder (phase A done criterion), identity from X-VT-User, error mapping (400/401/403-shape/404), loadDir/list/exists/migrate, CORS allow-list, the permission authorizer installed and initializePermissions (phase B).
using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using VersionTracker.Api.Hosting;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Api.Tests
{
    public sealed class ApiTests
    {
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה כהן");
        private const string T0 = "2026-11-30T09:00:00.000Z";

        private static JsObject Body(params (string, JsValue?)[] props) => Js.Obj(props);

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        private static JsObject VersionDoc() => Js.Obj(
            ("schemaVersion", 3), ("id", "ver_test0001"),
            ("meta", Js.Obj(("name", ElementModel.NewElement(Js.Obj(("value", "גבייה 4.2")), Dana, T0)), ("status", ElementModel.NewElement(Js.Obj(("value", "development")), Dana, T0)))),
            ("rules", ElementModel.NewElement(Js.Obj(("releaseGate", "warn"), ("requireNoteOnOverride", true)), Dana, T0)),
            ("stages", new JsArray()), ("unknownField", Js.Obj(("z", 1), ("a", "ב"))));

        private static async Task<ServerFixture> WithDanaAsync(params string[] args)
        {
            ServerFixture s = await ServerFixture.StartAsync(args);
            File.WriteAllText(Path.Combine(s.Data, "config", "users.json"), JsonWriter.ToFileText(Js.Obj(("schemaVersion", 1),
                ("users", Js.Obj((Dana.Id, ElementModel.NewElement(Js.Obj(("name", Dana.Name!), ("nationalId", "000000018"), ("roles", new JsArray()), ("hidden", false)), Dana, T0)))))));
            return s;
        }

        [Fact]
        public async Task HealthSaysServerMode()
        {
            await using ServerFixture s = await ServerFixture.StartAsync();
            string text = await s.Http.GetStringAsync("/api/health");
            Assert.Equal("{\"ok\":true,\"mode\":\"server\",\"version\":\"0.1.0\"}", text);
        }

        [Fact]
        public async Task StartupCreatesFoldersAndDefaultConfigInTheBrowserFormat()
        {
            await using ServerFixture s = await ServerFixture.StartAsync();
            foreach (string f in new[] { "config", "templates", "versions", "archive", "components" }) Assert.True(Directory.Exists(Path.Combine(s.Data, f)));
            string settings = s.FileText("config/settings.json");
            Assert.StartsWith("{\n  \"schemaVersion\": 1,\n  \"products\": {\n    \"rev\": 1,\n    \"by\": {\n      \"id\": \"system\",\n      \"name\": \"מערכת\"\n    },", settings);
            Assert.Equal("{\n  \"schemaVersion\": 1,\n  \"users\": {}\n}", s.FileText("config/users.json"));
        }

        [Fact]
        public async Task StartupNeverTouchesExistingConfig()
        {
            string data = Path.Combine(Path.GetTempPath(), "vt-api-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(Path.Combine(data, "config"));
            File.WriteAllText(Path.Combine(data, "config", "settings.json"), "{broken");
            try
            {
                var app = await ServerHost.CreateAsync(new[] { "--DataFolder=" + data, "--Port=0" });
                await app.DisposeAsync();
                Assert.Equal("{broken", File.ReadAllText(Path.Combine(data, "config", "settings.json")));
            }
            finally
            {
                Directory.Delete(data, true);
            }
        }

        [Fact]
        public async Task StartupRefusesWithoutAnExistingDataFolder()
        {
            await Assert.ThrowsAsync<ServerStartupException>(() => ServerHost.CreateAsync(new[] { "--Port=0" }));
            await Assert.ThrowsAsync<ServerStartupException>(() => ServerHost.CreateAsync(new[] { "--DataFolder=" + Path.Combine(Path.GetTempPath(), "vt-none-" + Guid.NewGuid().ToString("N")) }));
            await Assert.ThrowsAsync<ServerStartupException>(() => ServerHost.CreateAsync(new[] { "--DataFolder=" + Path.GetTempPath(), "--Port=99999" }));
            await Assert.ThrowsAsync<ServerStartupException>(() => ServerHost.CreateAsync(new[] { "--DataFolder=" + Path.GetTempPath(), "--BindAddress=localhost" }));
        }

        [Fact]
        public async Task CreatesAndSavesAVersionAsTheHeaderUser()
        {
            await using ServerFixture s = await WithDanaAsync();
            var (st1, created) = await s.PostAsync("createDocument", Body(("path", "versions/p__4.2__abcd.json"), ("doc", VersionDoc())), Dana.Id);
            Assert.Equal(200, st1);
            Assert.Equal("{\"status\":\"created\"}", JsonWriter.Stringify(created));

            JsObject dirty = Js.Obj(("meta.status", Js.Obj(("baseRev", 1), ("newContent", Js.Obj(("value", "testing"))), ("note", "מוכן"))));
            var (st2, saved) = await s.PostAsync("save", Body(("path", "versions/p__4.2__abcd.json"), ("dirty", dirty), ("actor", Js.Obj(("id", "usr_evil0001"), ("name", "evil")))), Dana.Id);
            Assert.Equal(200, st2);
            Assert.Equal("saved", Js.AsString(At(saved, "status")));
            Assert.Equal(1, ((JsNumber)At(saved, "attempts")!).Value);
            Assert.Equal("דנה כהן", Js.AsString(At(saved, "doc", "meta", "status", "by", "name")));

            string onDisk = s.FileText("versions/p__4.2__abcd.json");
            Assert.Equal(JsonWriter.ToFileText((JsObject)At(saved, "doc")!), onDisk);
            Assert.Contains("\"value\": \"גבייה 4.2\"", onDisk);
            Assert.Contains("\"unknownField\": {\n    \"z\": 1,\n    \"a\": \"ב\"\n  }", onDisk);
            Assert.DoesNotContain("usr_evil0001", onDisk);

            var (_, conflict) = await s.PostAsync("save", Body(("path", "versions/p__4.2__abcd.json"), ("dirty", dirty)), Dana.Id);
            Assert.Equal("saved", Js.AsString(At(conflict, "status"))); // the same edit again is already applied
        }

        [Fact]
        public async Task WritesNeedAKnownUserReadsDoNot()
        {
            await using ServerFixture s = await WithDanaAsync();
            var (st, err) = await s.PostAsync("createDocument", Body(("path", "versions/a.json"), ("doc", VersionDoc())));
            Assert.Equal(401, st);
            Assert.Equal("UnauthenticatedError", Js.AsString(At(err, "error", "name")));
            Assert.Equal("לא נבחר משתמש: הבקשה נשלחה בלי מזהה משתמש", Js.AsString(At(err, "error", "message"))); // shown on screen, so Hebrew
            (st, err) = await s.PostAsync("createDocument", Body(("path", "versions/a.json"), ("doc", VersionDoc())), "usr_none0001");
            Assert.Equal(401, st);
            var (rst, read) = await s.PostAsync("readJson", Body(("path", "config/users.json")));
            Assert.Equal(200, rst);
            Assert.Equal("ok", Js.AsString(At(read, "state")));
        }

        [Fact]
        public async Task SelfRegistrationSavesUnderTheGivenName()
        {
            await using ServerFixture s = await WithDanaAsync();
            var user = ElementModel.NewElement(Js.Obj(("name", "חדש"), ("nationalId", "000000026"), ("roles", new JsArray()), ("hidden", false)), new Actor("usr_new00001", "חדש"), T0);
            var dirty = Js.Obj(("user:usr_new00001", Js.Obj(("baseRev", JsNull.Instance), ("newContent", user), ("note", ""))));
            var (st, res) = await s.PostAsync("save", Body(("path", "config/users.json"), ("dirty", dirty), ("actorName", "חדש")), "usr_new00001");
            Assert.Equal(200, st);
            Assert.Equal("saved", Js.AsString(At(res, "status")));
            Assert.Contains("\"usr_new00001\"", s.FileText("config/users.json"));
            var (st2, _) = await s.PostAsync("save", Body(("path", "config/users.json"), ("dirty", dirty)), "usr_new00002");
            Assert.Equal(401, st2);
        }

        [Fact]
        public async Task ErrorsMapToStatusAndEnvelope()
        {
            await using ServerFixture s = await WithDanaAsync();
            foreach (string bad in new[] { "../x.json", "secret/x.json", "versions/a.txt", "versions\\a.json" })
            {
                var (st, err) = await s.PostAsync("readJson", Body(("path", bad)));
                Assert.Equal(400, st);
                Assert.Equal("BadRequestError", Js.AsString(At(err, "error", "name")));
            }
            var (s1, e1) = await s.PostAsync("remove", Body(("path", "versions/none.json")), Dana.Id);
            Assert.Equal(404, s1);
            Assert.Equal("{\"error\":{\"name\":\"NotFoundError\",\"message\":\"Not found: versions/none.json\"}}", JsonWriter.Stringify(e1));
            var (s3, e3) = await s.PostAsync("nope", new JsObject());
            Assert.Equal(404, s3);
            Assert.Equal("UnknownMethodError", Js.AsString(At(e3, "error", "name")));
            var (s4, e4) = await s.PostAsync("readJson", new JsObject(), rawBody: "{not json");
            Assert.Equal(400, s4);
            Assert.Equal("BadRequestError", Js.AsString(At(e4, "error", "name")));
            var (s5, _) = await s.PostAsync("save", Body(("path", "versions/a.json"), ("dirty", "x")), Dana.Id);
            Assert.Equal(400, s5);
            var (s6, e6) = await s.PostAsync("save", Body(("path", "versions/p.json"), ("dirty", Js.Obj(("bogus.path", new JsObject())))), Dana.Id);
            Assert.Equal(200, s6); // the file is missing: storage answers before the merge ever parses a path
            Assert.Equal("missing", Js.AsString(At(e6, "status")));
        }

        [Fact]
        public async Task RemoveLoadDirListExistsMigrate()
        {
            await using ServerFixture s = await WithDanaAsync();
            foreach (string n in new[] { "a", "b" }) await s.PostAsync("createDocument", Body(("path", "versions/" + n + ".json"), ("doc", VersionDoc())), Dana.Id);
            var (_, first) = await s.PostAsync("loadDir", Body(("dir", "versions")));
            Assert.Equal(new[] { "a.json", "b.json" }, ((JsArray)At(first, "entries")!).Items.Select(e => Js.AsString(Js.Get(e, "file"))));
            var known = new JsObject();
            foreach (JsValue e in ((JsArray)At(first, "entries")!).Items) known.Set(Js.AsString(Js.Get(e, "file"))!, new JsArray(new[] { Js.Get(e, "lastModified")!, Js.Get(e, "size")! }));
            var (_, again) = await s.PostAsync("loadDir", Body(("dir", "versions"), ("known", known)));
            Assert.Equal("{\"entries\":[],\"unchanged\":[\"a.json\",\"b.json\"]}", JsonWriter.Stringify(again));

            var (rs, removed) = await s.PostAsync("remove", Body(("path", "versions/a.json")), Dana.Id);
            Assert.Equal(200, rs);
            Assert.Equal("{}", JsonWriter.Stringify(removed));
            var (_, list) = await s.PostAsync("list", Body(("dir", "versions")));
            Assert.Equal(new[] { "b.json" }, ((JsArray)list).Items.Select(e => Js.AsString(Js.Get(e, "name"))));
            var (_, exists) = await s.PostAsync("exists", Body(("path", "versions/a.json")));
            Assert.Equal("false", JsonWriter.Stringify(exists));
            var (ls, missingDir) = await s.PostAsync("list", Body(("dir", "archive/2020")));
            Assert.Equal(404, ls);
            Assert.Equal("NotFoundError", Js.AsString(At(missingDir, "error", "name")));
            var (_, migrated) = await s.PostAsync("migrate", Body(("path", "config/users.json")), Dana.Id);
            Assert.Equal("{\"status\":\"migrated\"}", JsonWriter.Stringify(migrated));
            Assert.Contains("\"positions\": []", s.FileText("config/users.json"));
        }

        [Fact]
        public async Task NoCorsHeadersByDefault()
        {
            await using ServerFixture s = await ServerFixture.StartAsync();
            using var req = new HttpRequestMessage(HttpMethod.Get, "/api/health");
            req.Headers.Add("Origin", "http://intranet.example");
            using HttpResponseMessage res = await s.Http.SendAsync(req);
            Assert.False(res.Headers.Contains("Access-Control-Allow-Origin"));
        }

        [Fact]
        public async Task CorsOnlyForListedOrigins()
        {
            await using ServerFixture s = await ServerFixture.StartAsync("--AllowedOrigins=http://intranet.example;http://other.example");
            async Task<HttpResponseMessage> Preflight(string origin)
            {
                var req = new HttpRequestMessage(HttpMethod.Options, "/api/readJson");
                req.Headers.Add("Origin", origin);
                req.Headers.Add("Access-Control-Request-Method", "POST");
                req.Headers.Add("Access-Control-Request-Headers", "content-type,x-vt-user");
                return await s.Http.SendAsync(req);
            }
            using HttpResponseMessage ok = await Preflight("http://intranet.example");
            Assert.Equal("http://intranet.example", ok.Headers.GetValues("Access-Control-Allow-Origin").Single());
            using HttpResponseMessage no = await Preflight("http://evil.example");
            Assert.False(no.Headers.Contains("Access-Control-Allow-Origin"));
        }

        [Fact]
        public async Task ThePermissionAuthorizerIsInstalled()
        {
            await using ServerFixture s = await WithDanaAsync();
            var perms = Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray())), Dana, T0)), ("positionRoles", new JsObject()), ("memberships", new JsObject()));
            File.WriteAllText(Path.Combine(s.Data, "config", "permissions.json"), JsonWriter.ToFileText(perms));
            File.WriteAllText(Path.Combine(s.Data, "versions", "a.json"), JsonWriter.ToFileText(VersionDoc()));
            var tpl = Js.Obj(("schemaVersion", 3), ("id", "tpl_x0000001"), ("def", ElementModel.NewElement(Js.Obj(("name", "t")), Dana, T0)), ("stages", new JsArray()));
            var (st, created) = await s.PostAsync("createDocument", Body(("path", "templates/tpl_x0000001.json"), ("doc", tpl)), Dana.Id);
            Assert.Equal(200, st);
            Assert.Equal("forbidden", Js.AsString(At(created, "status")));
            Assert.Equal("Permission denied: templates/tpl_x0000001.json (needs template.create)", Js.AsString(At(created, "error")));
            var (rs, removed) = await s.PostAsync("remove", Body(("path", "versions/a.json")), Dana.Id);
            Assert.Equal(403, rs);
            Assert.Equal("forbidden", Js.AsString(At(removed, "error", "verdict", "reason")));
            Assert.Equal("forbidden-document", Js.AsString(At(removed, "error", "verdict", "denied", "0", "reason")));
            Assert.True(File.Exists(Path.Combine(s.Data, "versions", "a.json")));
        }

        [Fact]
        public async Task InitializePermissionsCreatesTheSeededFileOnce()
        {
            await using ServerFixture s = await WithDanaAsync();
            var (st, first) = await s.PostAsync("initializePermissions", new JsObject(), Dana.Id);
            Assert.Equal(200, st);
            Assert.Equal("created", Js.AsString(At(first, "permissions")));
            var perms = (JsObject)JsonReader.Parse(File.ReadAllText(Path.Combine(s.Data, "config", "permissions.json")));
            Assert.Equal("off", Js.AsString(perms.Get("enforcement")));
            var (st2, again) = await s.PostAsync("initializePermissions", new JsObject(), Dana.Id);
            Assert.Equal(200, st2);
            Assert.Equal("{\"permissions\":\"exists\",\"settings\":\"current\",\"users\":\"current\"}", JsonWriter.Stringify(again));
            var (st3, _) = await s.PostAsync("initializePermissions", new JsObject());
            Assert.Equal(401, st3);
        }
    }
}
