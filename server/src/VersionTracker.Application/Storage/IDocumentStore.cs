// The document store contract the Application needs (docs/SERVER_PLAN.md §3): document-level read/write/create-if-absent/remove/list/exists. Implemented by the folder store today, a Mongo store later.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;

namespace VersionTracker.Application.Storage
{
    /// <summary>A document's text and its change token (folder: last-write time in epoch ms).</summary>
    public sealed record StoredText(string Text, long Token);

    /// <summary>One listed entry: {name, kind:'file'|'directory', lastModified, size} (the shape the JS fs.list returns; directories carry 0/0).</summary>
    public sealed record DirectoryEntry(string Name, string Kind, long LastModified, long Size)
    {
        /// <summary>{name, kind, lastModified, size}.</summary>
        public JsObject ToJs() => Js.Obj(("name", Name), ("kind", Kind), ("lastModified", LastModified), ("size", Size));
    }

    /// <summary>
    /// Where documents live. Paths are "/"-separated and relative to the data root (e.g. "versions/x.json").
    /// Every method throws <see cref="InvalidDocumentPathException"/> for a path outside the data contract,
    /// and <see cref="DocumentNotFoundException"/> where noted; any other exception is an IO failure.
    /// </summary>
    public interface IDocumentStore
    {
        /// <summary>Reads a document. Throws DocumentNotFoundException when absent.</summary>
        Task<StoredText> ReadAsync(string path);

        /// <summary>Writes (replaces) a document, creating parent folders as needed.</summary>
        Task WriteAsync(string path, string text);

        /// <summary>Creates a document only if nothing exists at the path, atomically. Returns false when something already exists.</summary>
        Task<bool> CreateIfAbsentAsync(string path, string text);

        /// <summary>Removes a document. Throws DocumentNotFoundException when absent.</summary>
        Task RemoveAsync(string path);

        /// <summary>Lists a folder (files and sub-folders). Throws DocumentNotFoundException when the folder is absent.</summary>
        Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir);

        /// <summary>True for an existing document or folder.</summary>
        Task<bool> ExistsAsync(string path);

        /// <summary>Creates a folder (and its parents) if missing.</summary>
        Task EnsureFolderAsync(string dir);
    }
}
