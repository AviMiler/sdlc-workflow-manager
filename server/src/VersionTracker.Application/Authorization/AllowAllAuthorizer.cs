// An authorizer that permits every operation: used only by tests and the storage parity runs (the server installs PermissionAuthorizer).
using System.Threading.Tasks;

namespace VersionTracker.Application.Authorization
{
    /// <summary>Permits everything (tests and storage parity only; never installed by the server).</summary>
    public sealed class AllowAllAuthorizer : IAuthorizer
    {
        /// <inheritdoc />
        public Task<Verdict> CheckAsync(AuthorizationRequest request) => Task.FromResult(Verdict.Allow);

        /// <inheritdoc />
        public Task<Verdict> FinalizeAsync(FinalizeRequest request) => Task.FromResult(Verdict.Allow);
    }
}
