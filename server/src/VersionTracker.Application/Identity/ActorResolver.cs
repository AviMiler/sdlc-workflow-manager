// Identity (docs/SERVER_PLAN.md §5, owner answer Q1-A): resolves the X-VT-User id to an actor from config/users.json (a record of any status); with no record only a self-registration save of config/users.json gets {id, actorName}. Reads need no identity.
using System;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Application.Identity
{
    /// <summary>The caller could not be identified for a write (HTTP 401, error name 'UnauthenticatedError').</summary>
    public sealed class UnauthenticatedException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public UnauthenticatedException(string message) : base(message) { }
    }

    /// <summary>What identity resolution looks at. SaveDirty / ActorName only matter for a save of config/users.json (self-registration).</summary>
    public sealed record IdentityRequest(string? UserId, bool IsWrite, string Method, string? Path, JsObject? SaveDirty, string? ActorName);

    /// <summary>Builds the acting user from the header id and config/users.json. Same trust model as the page: the id is the one the page keeps in localStorage (no real authentication).</summary>
    public sealed class ActorResolver
    {
        private static readonly Regex UserIdPattern = new Regex(@"^[a-z0-9_]{1,64}\z", RegexOptions.CultureInvariant);
        private readonly StorageService storage;

        /// <summary>Creates the resolver.</summary>
        public ActorResolver(StorageService storage) { this.storage = storage; }

        /// <summary>
        /// Reads: null (no identity needed). Writes: the users.json record's {id, name} whatever its status; with no record, only a save of
        /// config/users.json whose dirty adds `user:&lt;id&gt;` and that carries actorName (self-registration) gets {id, actorName}.
        /// Throws <see cref="UnauthenticatedException"/> otherwise. A client-sent actor is never used.
        /// </summary>
        public async Task<Actor?> ResolveAsync(IdentityRequest request)
        {
            if (!request.IsWrite) return null;
            string? id = request.UserId;
            if (string.IsNullOrEmpty(id)) throw new UnauthenticatedException("The X-VT-User header is required for " + request.Method);
            if (!UserIdPattern.IsMatch(id)) throw new UnauthenticatedException("Invalid user id in X-VT-User");

            ReadOutcome users = await storage.ReadJsonAsync(ConfigDefaults.UsersPath).ConfigureAwait(false);
            JsValue? map = users.State == "ok" || users.State == "newer" ? users.Doc!.Get("users") : null;
            JsValue? record = Js.IsPlain(map) ? ((JsObject)map!).Get(id) : null;
            if (Js.IsPlain(record)) return new Actor(id, Js.AsString(((JsObject)record!).Get("name")));

            bool selfRegistration = request.Method == "save" && request.Path == ConfigDefaults.UsersPath
                && request.SaveDirty is not null && request.SaveDirty.Has("user:" + id) && !string.IsNullOrWhiteSpace(request.ActorName);
            if (selfRegistration) return new Actor(id, request.ActorName!);
            throw new UnauthenticatedException("Unknown user: " + id);
        }
    }
}
