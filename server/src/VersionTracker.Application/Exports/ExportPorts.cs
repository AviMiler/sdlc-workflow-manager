// What the completion export needs from the machine: printing a page to PDF, writing into an export folder, and the Windows folder dialog. Implemented in Infrastructure/Exports.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace VersionTracker.Application.Exports
{
    /// <summary>The PDF could not be made. Reason: 'no-browser' | 'timeout' | 'failed'.</summary>
    public sealed class PdfException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public PdfException(string reason, string message) : base(message) { Reason = reason; }

        /// <summary>The reason code the page turns into Hebrew.</summary>
        public string Reason { get; }
    }

    /// <summary>Prints HTML to PDF.</summary>
    public interface IPdfPrinter
    {
        /// <summary>The PDF bytes of a complete HTML document. Throws <see cref="PdfException"/>.</summary>
        Task<byte[]> PrintAsync(string html);
    }

    /// <summary>One file to write.</summary>
    public sealed record ExportFile(string Name, byte[] Bytes);

    /// <summary>The outcome of one file. Reason (when not Ok): 'locked' (open in another program) | 'denied' | 'failed'.</summary>
    public sealed record ExportFileResult(string Name, bool Ok, string? Reason = null);

    /// <summary>Access to the export folders (outside the data folder rules).</summary>
    public interface IExportFolders
    {
        /// <summary>'ok' | 'invalid' (not a full path) | 'data-folder' (the data folder itself or one of the tool's folders in it) | 'missing' | 'denied' (no write permission). Writes and removes a probe file.</summary>
        string Check(string folder);

        /// <summary>Writes the files into folder/subfolders, creating the subfolders and replacing files of the same name; the folder itself must exist. Nothing else is touched.</summary>
        IReadOnlyList<ExportFileResult> Write(string folder, IReadOnlyList<string> subfolders, IReadOnlyList<ExportFile> files);
    }

    /// <summary>The result of the folder dialog: 'picked' (with Folder) | 'cancelled' | 'busy' (one is already open) | 'unavailable' (not Windows, or the server is not local).</summary>
    public sealed record PickResult(string Status, string? Folder = null);

    /// <summary>The Windows folder dialog on the server's own computer.</summary>
    public interface IFolderPicker
    {
        /// <summary>Opens the dialog, starting at a folder when it exists, and waits for the user.</summary>
        Task<PickResult> PickAsync(string? start);
    }
}
