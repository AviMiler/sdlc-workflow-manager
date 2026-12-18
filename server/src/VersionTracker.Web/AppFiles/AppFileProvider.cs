// File provider for the static-file middleware: exposes only the files AppFileRules allows, from the app folder on disk; never lists a directory and never watches.
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Primitives;

namespace VersionTracker.Web.AppFiles
{
    /// <summary>A PhysicalFileProvider behind the allow-list.</summary>
    public sealed class AppFileProvider : IFileProvider, System.IDisposable
    {
        private readonly PhysicalFileProvider inner;

        /// <summary>Creates the provider over the app folder (the folder holding tracker.html).</summary>
        public AppFileProvider(string appFolder) { inner = new PhysicalFileProvider(appFolder); }

        /// <inheritdoc />
        public IFileInfo GetFileInfo(string subpath) =>
            AppFileRules.IsAllowed(subpath) ? inner.GetFileInfo(subpath) : new NotFoundFileInfo(subpath ?? string.Empty);

        /// <inheritdoc />
        public IDirectoryContents GetDirectoryContents(string subpath) => NotFoundDirectoryContents.Singleton;

        /// <inheritdoc />
        public IChangeToken Watch(string filter) => NullChangeToken.Singleton;

        /// <inheritdoc />
        public void Dispose() => inner.Dispose();
    }
}
