// The export folders on disk: checks a folder the settings name (exists, writable, not one of the tool's data folders) and writes files through a temp file, so a reader never sees half a file.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using VersionTracker.Application.Exports;
using VersionTracker.Domain.Exports;
using VersionTracker.Infrastructure.Files;

namespace VersionTracker.Infrastructure.Exports
{
    /// <summary>File access of the completion export, with the Windows permissions of whoever runs the server.</summary>
    public sealed class ExportFolders : IExportFolders
    {
        private const int SharingViolation = unchecked((int)0x80070020), LockViolation = unchecked((int)0x80070021);
        private readonly string dataRoot;

        /// <summary>Creates the access; dataFolder = the server's data folder; it and the tool's subfolders in it are refused.</summary>
        public ExportFolders(string dataFolder) { dataRoot = Path.TrimEndingDirectorySeparator(Path.GetFullPath(dataFolder)); }

        private bool IsDataFolder(string folder)
        {
            string full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
            if (string.Equals(full, dataRoot, StringComparison.OrdinalIgnoreCase)) return true;
            return PathGuard.Roots.Any(r => (full + Path.DirectorySeparatorChar).StartsWith(Path.Combine(dataRoot, r) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase));
        }

        /// <inheritdoc />
        public string Check(string folder)
        {
            if (!ExportNames.IsFolderPath(folder)) return "invalid";
            try
            {
                if (IsDataFolder(folder)) return "data-folder";
                if (!Directory.Exists(folder)) return "missing";
                string probe = Path.Combine(folder, ".vt-check-" + Guid.NewGuid().ToString("N") + FileDocumentStore.TempSuffix);
                using (new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
                return "ok";
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is ArgumentException || e is NotSupportedException)
            {
                return "denied";
            }
        }

        /// <inheritdoc />
        public IReadOnlyList<ExportFileResult> Write(string folder, IReadOnlyList<string> subfolders, IReadOnlyList<ExportFile> files) => files.Select(f => WriteOne(folder, subfolders, f)).ToList();

        private static ExportFileResult WriteOne(string folder, IReadOnlyList<string> subfolders, ExportFile file)
        {
            string? temp = null;
            try
            {
                string dir = Path.Combine(new[] { folder }.Concat(subfolders).ToArray());
                Directory.CreateDirectory(dir);
                temp = Path.Combine(dir, "." + Guid.NewGuid().ToString("N") + FileDocumentStore.TempSuffix);
                File.WriteAllBytes(temp, file.Bytes);
                string full = Path.Combine(dir, file.Name);
                if (File.Exists(full)) using (new FileStream(full, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } // replacing an open file reports "access denied"; this tells the two apart
                File.Move(temp, full, overwrite: true);
                return new ExportFileResult(file.Name, true);
            }
            catch (UnauthorizedAccessException) { return new ExportFileResult(file.Name, false, "denied"); }
            catch (IOException e) { return new ExportFileResult(file.Name, false, e.HResult == SharingViolation || e.HResult == LockViolation ? "locked" : "failed"); }
            finally
            {
                try { if (temp is not null) File.Delete(temp); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { /* best effort; the result is what matters */ }
            }
        }
    }
}
