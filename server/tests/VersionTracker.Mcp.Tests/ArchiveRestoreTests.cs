// restore_archived_version against the real API over a temp folder (docs/MCP_STAGE8_PLAN.md): the status the restore needs when the version would be archived again at once, dry_run that writes nothing and asks the authorizer, the restored file (snapshot gone, status history and note), a version that stays released, a taken live name, an identical live copy (the retry of a half-done restore), bad paths, damaged files, and the authorizer with enforcement on (version.archive, and version.status.set for a status change).
using System.IO;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class ArchiveRestoreTests
    {
        private const string Dana = Stage3World.Dana;
        private const string Eli = Stage3World.Eli;
        private const string Old = "2026-01-05T08:00:00.000Z"; // the fixed clock is 2026-11-30: eligible at 30 days
        private const string Recent = "2026-11-25T08:00:00.000Z";

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        /// <summary>A version moved to archive/2026/ in the given status (the live file is removed; the copy carries a component snapshot).</summary>
        private static async Task<(Stage3World W, string Archive)> ArchivedAsync(string status, string at)
        {
            Stage3World w = await Stage3World.CreateAsync(Dana);
            JsObject doc = w.Doc();
            ((JsObject)doc.Get("meta")!).Set("status", ElementModel.NewElement(Js.Obj(("value", status)), McpHost.Dana, at));
            doc.Set("componentSnapshot", Js.Obj(("at", at), ("environments", new JsArray()), ("components", new JsObject())));
            string archive = "archive/2026/" + w.File;
            w.H.WriteFile(archive, doc);
            File.Delete(Path.Combine(w.H.Data, "versions", w.File));
            return (w, archive);
        }

        private static JsObject Args(string archive, params (string, JsValue?)[] more)
        {
            JsObject a = Js.Obj(("path", archive));
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        [Fact]
        public async Task AnOldVersionNeedsAStatusAndNothingChangesUntilItIsGiven()
        {
            var (w, archive) = await ArchivedAsync("cancelled", Old);
            await using McpHost h = w.H;
            string before = h.FileText(archive);
            JsObject r = await h.FailAsync("restore_archived_version", Args(archive), "invalid");
            Assert.True(Js.Truthy(r.Get("requiresStatus")));
            Assert.Equal("cancelled", Js.AsString(r.Get("storedStatus")));
            Assert.Equal(new[] { "active", "on_hold" }, new[] { Js.AsString(((JsArray)r.Get("options")!)[0])!, Js.AsString(((JsArray)r.Get("options")!)[1])! });
            Assert.False(h.Exists("versions/" + w.File));
            Assert.Equal(before, h.FileText(archive));
            await h.FailAsync("restore_archived_version", Args(archive, ("status", "released")), "invalid");
            await h.FailAsync("restore_archived_version", Args(archive, ("dry_run", true)), "invalid");
        }

        [Fact]
        public async Task DryRunChecksEverythingAndWritesNothing()
        {
            var (w, archive) = await ArchivedAsync("released", Old);
            await using McpHost h = w.H;
            string before = h.FileText(archive);
            JsObject r = await h.OkAsync("restore_archived_version", Args(archive, ("status", "on_hold"), ("dry_run", true)), "dry-run");
            Assert.True(Js.Truthy(r.Get("writesLiveCopy")));
            Assert.Equal("on_hold", Js.AsString(r.Get("storedStatus")));
            Assert.Equal("on_hold", Js.AsString(r.Get("lifecycle")));
            Assert.Equal(w.File, Js.AsString(r.Get("file")));
            Assert.False(h.Exists("versions/" + w.File));
            Assert.Equal(before, h.FileText(archive));
        }

        [Fact]
        public async Task RestoreWithAStatusWritesTheLiveCopyWithoutTheSnapshotAndRemovesTheArchiveCopy()
        {
            var (w, archive) = await ArchivedAsync("cancelled", Old);
            await using McpHost h = w.H;
            JsObject r = await h.OkAsync("restore_archived_version", Args(archive, ("status", "active")), "saved");
            Assert.Equal("versions/" + w.File, Js.AsString(r.Get("path")));
            Assert.Equal("planning", Js.AsString(r.Get("storedStatus")));
            Assert.Equal("active", Js.AsString(r.Get("lifecycle")));
            Assert.True(Js.Truthy(r.Get("statusChanged")));
            Assert.False(h.Exists(archive));
            JsObject live = w.Doc();
            Assert.False(live.Has("componentSnapshot"));
            Assert.Equal("planning", Js.AsString(At(live, "meta", "status", "value")));
            Assert.Equal(2, Js.ToNumber(At(live, "meta", "status", "rev")));
            Assert.Equal("שוחזר מהארכיון", Js.AsString(At(live, "meta", "status", "note")));
            Assert.Equal(Dana, Js.AsString(At(live, "meta", "status", "by", "id")));
            Assert.Equal(McpHost.T0, Js.AsString(At(live, "meta", "status", "at")));
            Assert.Equal("cancelled", Js.AsString(At(live, "meta", "status", "history", "0", "value", "value")));
            Assert.Equal("active", Js.AsString(At((await h.OkAsync("get_version", Js.Obj(("file", w.File)))).Get("version"), "computed", "lifecycle")));
            Assert.Equal(0, Js.ToNumber((await h.OkAsync("list_archive")).Get("count")));
            await h.FailAsync("restore_archived_version", Args(archive), "not-found");
        }

        [Fact]
        public async Task ARecentVersionStaysReleasedAndSaysSo()
        {
            var (w, archive) = await ArchivedAsync("released", Recent);
            await using McpHost h = w.H;
            JsObject r = await h.OkAsync("restore_archived_version", Args(archive), "saved");
            Assert.Equal("released", Js.AsString(r.Get("storedStatus")));
            Assert.False(Js.Truthy(r.Get("statusChanged")));
            Assert.Contains(((JsArray)r.Get("warnings")!).Items, x => Js.AsString(x)!.Contains("goes back to the archive"));
            JsObject live = w.Doc();
            Assert.Equal("released", Js.AsString(At(live, "meta", "status", "value")));
            Assert.Equal(1, Js.ToNumber(At(live, "meta", "status", "rev")));
            Assert.False(live.Has("componentSnapshot"));
            Assert.False(h.Exists(archive));
        }

        [Fact]
        public async Task ATakenLiveNameIsADuplicateAndAnIdenticalCopyOnlyRemovesTheArchiveCopy()
        {
            var (w, archive) = await ArchivedAsync("released", Recent);
            await using McpHost h = w.H;
            JsObject other = h.ReadFile(archive);
            other.Remove("componentSnapshot");
            ((JsObject)other.Get("meta")!).Set("name", ElementModel.NewElement(Js.Obj(("value", "אחרת")), McpHost.Dana, McpHost.T0));
            h.WriteFile("versions/" + w.File, other);
            string liveBefore = h.FileText("versions/" + w.File);
            JsObject dup = await h.FailAsync("restore_archived_version", Args(archive), "duplicate");
            Assert.Equal(w.File, Js.AsString(dup.Get("file")));
            Assert.True(h.Exists(archive));
            Assert.Equal(liveBefore, h.FileText("versions/" + w.File));
            JsObject same = h.ReadFile(archive);
            same.Remove("componentSnapshot");
            h.WriteFile("versions/" + w.File, same);
            string identical = h.FileText("versions/" + w.File);
            JsObject dry = await h.OkAsync("restore_archived_version", Args(archive, ("dry_run", true)), "dry-run");
            Assert.False(Js.Truthy(dry.Get("writesLiveCopy")));
            await h.OkAsync("restore_archived_version", Args(archive), "saved");
            Assert.False(h.Exists(archive));
            Assert.Equal(identical, h.FileText("versions/" + w.File));
        }

        [Fact]
        public async Task BadPathsAndDamagedFilesAreRefusedAndNothingIsChanged()
        {
            var (w, archive) = await ArchivedAsync("released", Recent);
            await using McpHost h = w.H;
            await h.FailAsync("restore_archived_version", Args("versions/" + w.File), "invalid");
            await h.FailAsync("restore_archived_version", Args("archive/../" + w.File), "invalid");
            await h.FailAsync("restore_archived_version", Args("archive/26/" + w.File), "invalid");
            await h.FailAsync("restore_archived_version", Args("archive/2026/missing.json"), "not-found");
            h.WriteFile("archive/2026/notaversion.json", Js.Obj(("schemaVersion", 3), ("hello", "x")));
            await h.FailAsync("restore_archived_version", Args("archive/2026/notaversion.json"), "failed");
            Directory.CreateDirectory(Path.Combine(h.Data, "archive", "2026"));
            File.WriteAllText(Path.Combine(h.Data, "archive", "2026", "broken.json"), "{ not json");
            JsObject broken = await h.FailAsync("restore_archived_version", Args("archive/2026/broken.json"), "failed");
            Assert.Equal("corrupt", Js.AsString(broken.Get("fileState")));
            Assert.True(h.Exists("archive/2026/broken.json"));
            Assert.True(h.Exists(archive));
            Assert.False(h.Exists("versions/" + w.File));
        }

        private static void Grant(McpHost h, params string[] objects)
        {
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"),
                ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "role_arch"), ("name", "ארכיון"), ("objects", Js.StringArray(objects)), ("hidden", false)) }))), McpHost.Dana, McpHost.T0)),
                ("positionRoles", new JsObject()), ("memberships", new JsObject())));
            JsObject users = h.ReadFile("config/users.json");
            ((JsObject)((JsObject)users.Get("users")!).Get(Dana)!).Set("directRoles", Js.StringArray(new[] { "role_arch" }));
            h.WriteFile("config/users.json", users);
        }

        [Fact]
        public async Task TheAuthorizerDecidesWhoMayRestoreAndWhoMayChangeTheStatus()
        {
            var (w, archive) = await ArchivedAsync("cancelled", Old);
            await using McpHost h = w.H;
            Grant(h, "version.view");
            JsObject noRight = await h.FailAsync("restore_archived_version", Args(archive, ("status", "active")), "forbidden");
            Assert.NotNull(noRight.Get("verdict"));
            await h.FailAsync("restore_archived_version", Args(archive, ("status", "active"), ("dry_run", true)), "forbidden");
            Assert.False(h.Exists("versions/" + w.File));
            Grant(h, "version.view", "version.archive");
            JsObject needsStatusRight = await h.FailAsync("restore_archived_version", Args(archive, ("status", "active")), "forbidden"); // a status change is a status change
            Assert.NotNull(needsStatusRight.Get("verdict"));
            h.ActAs(Eli);
            await h.FailAsync("restore_archived_version", Args(archive, ("status", "active"), ("dry_run", true)), "forbidden");
            h.ActAs(Dana);
            Grant(h, "version.view", "version.archive", "version.status.set");
            await h.OkAsync("restore_archived_version", Args(archive, ("status", "active"), ("dry_run", true)), "dry-run");
            Assert.False(h.Exists("versions/" + w.File));
            await h.OkAsync("restore_archived_version", Args(archive, ("status", "active")), "saved");
            Assert.True(h.Exists("versions/" + w.File));
            Assert.False(h.Exists(archive));
        }

        [Fact]
        public async Task AVersionKeepingItsStatusNeedsOnlyTheArchivePermission()
        {
            var (w, archive) = await ArchivedAsync("released", Recent);
            await using McpHost h = w.H;
            Grant(h, "version.view", "version.archive");
            await h.OkAsync("restore_archived_version", Args(archive), "saved");
            Assert.True(h.Exists("versions/" + w.File));
            Assert.False(h.Exists(archive));
        }
    }
}
