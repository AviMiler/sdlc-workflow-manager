// Phase A authorizer: permits every operation (permissions are NOT enforced until phase B plugs the real authorizer in).
using System.Threading.Tasks;

namespace VersionTracker.Application.Authorization
{
    /// <summary>Phase A: permits everything (permissions are NOT enforced until phase B).</summary>
    public sealed class AllowAllAuthorizer : IAuthorizer
    {
        /// <inheritdoc />
        public Task<Verdict> CheckAsync(AuthorizationRequest request) => Task.FromResult(Verdict.Allow);

        /// <inheritdoc />
        public Task<Verdict> FinalizeAsync(FinalizeRequest request) => Task.FromResult(Verdict.Allow);
    }
}
