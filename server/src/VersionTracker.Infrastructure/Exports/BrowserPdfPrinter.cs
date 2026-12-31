// Prints HTML to PDF with the Chrome (or Edge) installed on this computer, running hidden with its own temporary profile; the page and the profile are deleted afterwards.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using VersionTracker.Application.Exports;

namespace VersionTracker.Infrastructure.Exports
{
    /// <summary>The installed browser as a PDF printer.</summary>
    public sealed class BrowserPdfPrinter : IPdfPrinter
    {
        private static readonly string[] Browsers = { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" };
        private static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(60);
        private readonly IReadOnlyList<string> candidates;
        private readonly TimeSpan timeout;

        /// <summary>Uses Chrome, else Edge, from their usual folders.</summary>
        public BrowserPdfPrinter() : this(Installed(), DefaultTimeout) { }

        /// <summary>Uses the first existing program of the list (tests).</summary>
        public BrowserPdfPrinter(IReadOnlyList<string> candidates, TimeSpan timeout)
        {
            this.candidates = candidates;
            this.timeout = timeout;
        }

        private static IReadOnlyList<string> Installed()
        {
            string[] roots = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData }
                .Select(f => Environment.GetFolderPath(f)).Where(r => r.Length > 0).ToArray();
            return Browsers.SelectMany(b => roots.Select(r => Path.Combine(r, b))).ToList();
        }

        /// <inheritdoc />
        public async Task<byte[]> PrintAsync(string html)
        {
            string browser = candidates.FirstOrDefault(File.Exists) ?? throw new PdfException("no-browser", "Neither Chrome nor Edge was found on this computer");
            string work = Path.Combine(Path.GetTempPath(), "vt-pdf-" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(work);
                string page = Path.Combine(work, "page.html"), pdf = Path.Combine(work, "page.pdf");
                await File.WriteAllTextAsync(page, html, new UTF8Encoding(false)).ConfigureAwait(false);
                await RunAsync(browser, new[]
                {
                    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-sync",
                    "--user-data-dir=" + Path.Combine(work, "profile"), "--no-pdf-header-footer", "--print-to-pdf=" + pdf, new Uri(page).AbsoluteUri
                }).ConfigureAwait(false);
                byte[] bytes = File.Exists(pdf) ? await File.ReadAllBytesAsync(pdf).ConfigureAwait(false) : Array.Empty<byte>();
                if (bytes.Length < 5 || Encoding.ASCII.GetString(bytes, 0, 5) != "%PDF-") throw new PdfException("failed", "The browser did not produce a PDF");
                return bytes;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is System.ComponentModel.Win32Exception)
            {
                throw new PdfException("failed", e.Message);
            }
            finally
            {
                await RemoveAsync(work).ConfigureAwait(false);
            }
        }

        private async Task RunAsync(string browser, IEnumerable<string> args)
        {
            var info = new ProcessStartInfo(browser) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true };
            foreach (string a in args) info.ArgumentList.Add(a);
            using Process process = Process.Start(info) ?? throw new PdfException("failed", "The browser did not start");
            process.OutputDataReceived += (_, _) => { };
            process.ErrorDataReceived += (_, _) => { };
            process.BeginOutputReadLine(); // drained, so a full pipe never blocks the browser
            process.BeginErrorReadLine();
            using var limit = new CancellationTokenSource(timeout);
            try
            {
                await process.WaitForExitAsync(limit.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch (Exception e) when (e is InvalidOperationException || e is System.ComponentModel.Win32Exception) { /* it ended just now */ }
                throw new PdfException("timeout", "The browser did not finish printing in time");
            }
        }

        /// <summary>The browser's helper processes may hold the profile for a moment after it exits.</summary>
        private static async Task RemoveAsync(string folder)
        {
            for (int attempt = 0; attempt < 10 && Directory.Exists(folder); attempt++)
            {
                try { Directory.Delete(folder, true); return; }
                catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { await Task.Delay(200).ConfigureAwait(false); }
            }
        }
    }
}
