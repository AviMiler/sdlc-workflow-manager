// Folder implementation of IDocumentStore: UTF-8 files (no BOM written, a BOM read is dropped like the browser's File.text()), atomic replace through a temp file, atomic create-if-absent, mtime-based change tokens, every path checked by PathGuard.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;

namespace VersionTracker.Infrastructure.Files
{
    /// <summary>Documents as files under one data root.</summary>
    public sealed class FileDocumentStore : IDocumentStore
    {
        /// <summary>Suffix of in-flight temp files (never listed).</summary>
        public const string TempSuffix = ".vt-tmp";

        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: false);
        private readonly string root;

        /// <summary>Creates the store over an existing data folder.</summary>
        public FileDocumentStore(string dataFolder)
        {
            root = Path.GetFullPath(dataFolder);
            if (!Directory.Exists(root)) throw new DirectoryNotFoundException("Data folder does not exist: " + root);
        }

        /// <summary>The absolute data root.</summary>
        public string Root => root;

        private string Full(string[] segs)
        {
            string full = Path.GetFullPath(Path.Combine(new[] { root }.Concat(segs).ToArray()));
            string prefix = root.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal) ? root : root + Path.DirectorySeparatorChar;
            if (!full.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) throw new InvalidDocumentPathException("Invalid path: escapes the data folder");
            return full;
        }

        private static long Millis(DateTime utc) => new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc)).ToUnixTimeMilliseconds();

        /// <inheritdoc />
        public async Task<StoredText> ReadAsync(string path)
        {
            string full = Full(PathGuard.CheckFile(path));
            byte[] bytes;
            try
            {
                bytes = await File.ReadAllBytesAsync(full).ConfigureAwait(false);
            }
            catch (Exception e) when (e is FileNotFoundException || e is DirectoryNotFoundException)
            {
                throw new DocumentNotFoundException(path);
            }
            int skip = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF ? 3 : 0;
            return new StoredText(Utf8.GetString(bytes, skip, bytes.Length - skip), Millis(File.GetLastWriteTimeUtc(full)));
        }

        private static async Task<string> WriteTempAsync(string full, string text)
        {
            string dir = Path.GetDirectoryName(full)!;
            Directory.CreateDirectory(dir);
            string temp = Path.Combine(dir, "." + Path.GetFileName(full) + "." + Guid.NewGuid().ToString("N") + TempSuffix);
            await File.WriteAllBytesAsync(temp, Utf8.GetBytes(text)).ConfigureAwait(false);
            return temp;
        }

        private static void DeleteQuietly(string temp)
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch (IOException) { /* best effort; the original error is what matters */ }
        }

        /// <inheritdoc />
        public async Task WriteAsync(string path, string text)
        {
            string full = Full(PathGuard.CheckFile(path));
            string temp = await WriteTempAsync(full, text).ConfigureAwait(false);
            try
            {
                File.Move(temp, full, overwrite: true);
            }
            finally
            {
                DeleteQuietly(temp);
            }
        }

        /// <inheritdoc />
        public async Task<bool> CreateIfAbsentAsync(string path, string text)
        {
            string full = Full(PathGuard.CheckFile(path));
            if (File.Exists(full) || Directory.Exists(full)) return false;
            string temp = await WriteTempAsync(full, text).ConfigureAwait(false);
            try
            {
                File.Move(temp, full, overwrite: false);
                return true;
            }
            catch (IOException) when (File.Exists(full) || Directory.Exists(full))
            {
                return false;
            }
            finally
            {
                DeleteQuietly(temp);
            }
        }

        /// <inheritdoc />
        public Task RemoveAsync(string path)
        {
            string full = Full(PathGuard.CheckFile(path));
            if (!File.Exists(full)) throw new DocumentNotFoundException(path);
            File.Delete(full);
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir)
        {
            string full = Full(PathGuard.CheckFolder(dir));
            if (!Directory.Exists(full)) throw new DocumentNotFoundException(dir);
            var output = new List<DirectoryEntry>();
            foreach (FileSystemInfo info in new DirectoryInfo(full).EnumerateFileSystemInfos())
            {
                if (info is DirectoryInfo) output.Add(new DirectoryEntry(info.Name, "directory", 0, 0));
                else if (info is FileInfo f && !f.Name.EndsWith(TempSuffix, StringComparison.Ordinal)) output.Add(new DirectoryEntry(f.Name, "file", Millis(f.LastWriteTimeUtc), f.Length));
            }
            output.Sort((a, b) => string.CompareOrdinal(a.Name, b.Name));
            return Task.FromResult<IReadOnlyList<DirectoryEntry>>(output);
        }

        /// <inheritdoc />
        public Task<bool> ExistsAsync(string path)
        {
            string full = Full(PathGuard.CheckFolder(path));
            return Task.FromResult(File.Exists(full) || Directory.Exists(full));
        }

        /// <inheritdoc />
        public Task EnsureFolderAsync(string dir)
        {
            Directory.CreateDirectory(Full(PathGuard.CheckFolder(dir)));
            return Task.CompletedTask;
        }
    }
}
