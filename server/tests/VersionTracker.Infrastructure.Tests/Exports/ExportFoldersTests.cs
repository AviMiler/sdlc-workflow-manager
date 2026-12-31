// Export folders on disk (check, write, replace, a file open elsewhere) and the browser printer: a real PDF when Chrome or Edge is installed, a clear reason when none is, and no temp leftovers.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Application.Exports;
using VersionTracker.Infrastructure.Exports;
using Xunit;

namespace VersionTracker.Infrastructure.Tests.Exports
{
    public sealed class ExportFoldersTests : IDisposable
    {
        private static readonly string[] Sub = { "2026", "12", "גבייה - 1.0" };
        private readonly string dir = Path.Combine(Path.GetTempPath(), "vt-exp-" + Guid.NewGuid().ToString("N"));
        private readonly ExportFolders folders;

        public ExportFoldersTests()
        {
            Directory.CreateDirectory(Path.Combine(dir, "data", "versions"));
            Directory.CreateDirectory(Path.Combine(dir, "out"));
            folders = new ExportFolders(Path.Combine(dir, "data"));
        }

        public void Dispose() => Directory.Delete(dir, true);

        private string Out => Path.Combine(dir, "out");

        private static ExportFile Text(string name, string text) => new ExportFile(name, Encoding.UTF8.GetBytes(text));

        [Fact]
        public void CheckTellsWhatIsWrong()
        {
            Assert.Equal("ok", folders.Check(Out));
            Assert.Empty(Directory.EnumerateFileSystemEntries(Out)); // the probe is gone
            Assert.Equal("missing", folders.Check(Path.Combine(dir, "nope")));
            Assert.Equal("invalid", folders.Check("exports"));
            Assert.Equal("data-folder", folders.Check(Path.Combine(dir, "DATA", "versions")));
            Assert.Equal("data-folder", folders.Check(Path.Combine(dir, "data", "versions", "x")));
        }

        [Fact]
        public void TheDataFolderItselfIsRefused()
        {
            string data = Path.Combine(dir, "data");
            Assert.Equal("data-folder", folders.Check(data));
            Assert.Equal("data-folder", folders.Check(data.ToUpperInvariant() + Path.DirectorySeparatorChar));
            Assert.Equal("invalid", folders.Check(Path.Combine(data, "versions", ".."))); // no way around it with ".."
            Assert.Equal("data-folder", new ExportFolders(data + Path.DirectorySeparatorChar).Check(data));
            Directory.CreateDirectory(data + "-exports");
            Assert.Equal("ok", folders.Check(data + "-exports")); // a similar name beside it is fine
        }

        [Fact]
        public void WriteCreatesTheTreeAndReplaces()
        {
            Assert.All(folders.Write(Out, Sub, new[] { Text("a.csv", "one"), Text("a.pdf", "p") }), r => Assert.True(r.Ok));
            string target = Path.Combine(Out, Path.Combine(Sub));
            File.WriteAllText(Path.Combine(target, "mine.txt"), "keep");
            Assert.True(folders.Write(Out, Sub, new[] { Text("a.csv", "two") }).Single().Ok);
            Assert.Equal("two", File.ReadAllText(Path.Combine(target, "a.csv")));
            Assert.Equal(new[] { "a.csv", "a.pdf", "mine.txt" }, Directory.GetFiles(target).Select(Path.GetFileName).OrderBy(n => n, StringComparer.Ordinal));
        }

        [Fact]
        public void AnOpenFileIsReportedAndTheOtherIsWritten()
        {
            folders.Write(Out, Sub, new[] { Text("a.pdf", "old") });
            string target = Path.Combine(Out, Path.Combine(Sub));
            using (new FileStream(Path.Combine(target, "a.pdf"), FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                var r = folders.Write(Out, Sub, new[] { Text("a.csv", "x"), Text("a.pdf", "new") });
                Assert.Equal(new[] { new ExportFileResult("a.csv", true), new ExportFileResult("a.pdf", false, "locked") }, r);
            }
            Assert.Equal("old", File.ReadAllText(Path.Combine(target, "a.pdf")));
            Assert.Equal(2, Directory.GetFiles(target).Length); // no temp file left
        }

        [Fact]
        public async Task WithoutABrowserTheReasonIsClear()
        {
            var printer = new BrowserPdfPrinter(new[] { Path.Combine(dir, "none.exe") }, TimeSpan.FromSeconds(5));
            Assert.Equal("no-browser", (await Assert.ThrowsAsync<PdfException>(() => printer.PrintAsync("<p>x</p>"))).Reason);
        }

        [Fact]
        public async Task TheInstalledBrowserPrintsAPdf()
        {
            byte[] pdf;
            try { pdf = await new BrowserPdfPrinter().PrintAsync("<!doctype html><html dir=\"rtl\"><meta charset=\"utf-8\"><p>שלום</p></html>"); }
            catch (PdfException e) when (e.Reason == "no-browser") { return; } // nothing to test on a computer without one
            Assert.Equal("%PDF-", Encoding.ASCII.GetString(pdf, 0, 5));
        }
    }
}
