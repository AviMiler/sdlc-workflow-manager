// Exceptions of the store contract: not found (JS NotFoundError) and a path outside the data contract (never classified as a read/write failure).
using System;

namespace VersionTracker.Application.Storage
{
    /// <summary>The document or folder does not exist (the JS fs rejects with error.name === 'NotFoundError').</summary>
    public sealed class DocumentNotFoundException : Exception
    {
        /// <summary>Creates the exception with the JS message "Not found: &lt;path&gt;".</summary>
        public DocumentNotFoundException(string path) : base("Not found: " + path) { Path = path; }

        /// <summary>The path that was not found.</summary>
        public string Path { get; }
    }

    /// <summary>A path the store refuses (outside config/ versions/ templates/ archive/ components/, not .json, "..", Windows-unsafe names). StorageService lets it propagate.</summary>
    public sealed class InvalidDocumentPathException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public InvalidDocumentPathException(string message) : base(message) { }
    }
}
