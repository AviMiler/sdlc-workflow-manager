// PathGuard accepts only the data folders / .json documents and rejects Windows-unsafe names; FileDocumentStore reads, writes (no BOM, atomic replace), creates-if-absent, removes, lists and reports missing paths as DocumentNotFoundException.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Infrastructure.Files;
using Xunit;

namespace VersionTracker.Infrastructure.Tests.Files
{
    public sealed class PathGuardAndStoreTests : IDisposable
    {
        private readonly string dir = Path.Combine(Path.GetTempPath(), "vt-store-" + Guid.NewGuid().ToString("N"));

        public PathGuardAndStoreTests() { Directory.CreateDirectory(dir); }

        public void Dispose() { Directory.Delete(dir, true); }

        [Theory]
        [InlineData("config/settings.json")]
        [InlineData("versions/p__4.2__abcd.json")]
        [InlineData("archive/2026/x.json")]
        [InlineData("templates/tpl_a.JSON")]
        [InlineData("components/environments.json")]
        [InlineData("versions/גבייה.json")]
        public void GuardAcceptsDocuments(string path) => Assert.NotEmpty(PathGuard.CheckFile(path));

        [Theory]
        [InlineData("")]
        [InlineData("settings.json")]
        [InlineData("config")]
        [InlineData("other/x.json")]
        [InlineData("Config/settings.json")]
        [InlineData("versions/a.txt")]
        [InlineData("versions/../config/settings.json")]
        [InlineData("versions/./a.json")]
        [InlineData("/versions/a.json")]
        [InlineData("versions//a.json")]
        [InlineData("versions\\a.json")]
        [InlineData("versions/a.json:stream")]
        [InlineData("C:/versions/a.json")]
        [InlineData("versions/con.json")]
        [InlineData("versions/LPT1.json")]
        [InlineData("versions/a.json.")]
        [InlineData("versions/a.json ")]
        [InlineData("versions/ a.json")]
        [InlineData("versions/a\u0001.json")]
        [InlineData("versions/a?.json")]
        public void GuardRejectsEverythingElse(string path) => Assert.Throws<InvalidDocumentPathException>(() => PathGuard.CheckFile(path));

        [Theory]
        [InlineData("archive")]
        [InlineData("archive/2026")]
        [InlineData("components")]
        public void GuardAcceptsFolders(string path) => Assert.NotEmpty(PathGuard.CheckFolder(path));

        [Theory]
        [InlineData("")]
        [InlineData("..")]
        [InlineData("secret")]
        [InlineData("archive/..")]
        public void GuardRejectsOtherFolders(string path) => Assert.Throws<InvalidDocumentPathException>(() => PathGuard.CheckFolder(path));

        [Fact]
        public async Task WritesUtf8WithoutBomAndReadsBack()
        {
            var store = new FileDocumentStore(dir);
            const string text = "{\n  \"name\": \"גבייה 😀\"\n}";
            await store.WriteAsync("versions/a.json", text);
            byte[] bytes = File.ReadAllBytes(Path.Combine(dir, "versions", "a.json"));
            Assert.Equal(Encoding.UTF8.GetBytes(text), bytes);
            StoredText back = await store.ReadAsync("versions/a.json");
            Assert.Equal(text, back.Text);
            Assert.True(back.Token > 0);
            Assert.Empty(Directory.GetFiles(Path.Combine(dir, "versions"), "*" + FileDocumentStore.TempSuffix));
        }

        [Fact]
        public async Task ReadDropsABomLikeTheBrowser()
        {
            Directory.CreateDirectory(Path.Combine(dir, "config"));
            File.WriteAllBytes(Path.Combine(dir, "config", "x.json"), new byte[] { 0xEF, 0xBB, 0xBF, (byte)'{', (byte)'}' });
            Assert.Equal("{}", (await new FileDocumentStore(dir).ReadAsync("config/x.json")).Text);
        }

        [Fact]
        public async Task MissingThingsAreNotFound()
        {
            var store = new FileDocumentStore(dir);
            await Assert.ThrowsAsync<DocumentNotFoundException>(() => store.ReadAsync("versions/none.json"));
            await Assert.ThrowsAsync<DocumentNotFoundException>(() => store.RemoveAsync("versions/none.json"));
            await Assert.ThrowsAsync<DocumentNotFoundException>(() => store.ListAsync("archive/2020"));
            Assert.False(await store.ExistsAsync("versions/none.json"));
        }

        [Fact]
        public async Task CreateIfAbsentIsCreateOnly()
        {
            var store = new FileDocumentStore(dir);
            Assert.True(await store.CreateIfAbsentAsync("config/a.json", "1"));
            Assert.False(await store.CreateIfAbsentAsync("config/a.json", "2"));
            Assert.Equal("1", (await store.ReadAsync("config/a.json")).Text);
        }

        [Fact]
        public async Task ListsFilesAndFoldersSortedWithoutTempFiles()
        {
            var store = new FileDocumentStore(dir);
            await store.WriteAsync("archive/2026/b.json", "bb");
            await store.WriteAsync("archive/a.json", "a");
            File.WriteAllText(Path.Combine(dir, "archive", ".x.json.123" + FileDocumentStore.TempSuffix), "t");
            var list = await store.ListAsync("archive");
            Assert.Equal(new[] { "2026", "a.json" }, list.Select(e => e.Name));
            Assert.Equal("directory", list[0].Kind);
            Assert.Equal(1, list[1].Size);
            Assert.True(await store.ExistsAsync("archive/2026"));
            await store.RemoveAsync("archive/a.json");
            Assert.False(await store.ExistsAsync("archive/a.json"));
        }

        [Fact]
        public void RefusesAMissingDataFolder()
        {
            Assert.Throws<DirectoryNotFoundException>(() => new FileDocumentStore(Path.Combine(dir, "nope")));
        }

        [Fact]
        public async Task GuardRunsBeforeTheDisk()
        {
            var store = new FileDocumentStore(dir);
            await Assert.ThrowsAsync<InvalidDocumentPathException>(() => store.WriteAsync("../escape.json", "x"));
            await Assert.ThrowsAsync<InvalidDocumentPathException>(() => store.ReadAsync("versions/../../x.json"));
            Assert.False(File.Exists(Path.Combine(Path.GetDirectoryName(dir)!, "escape.json")));
        }
    }
}
