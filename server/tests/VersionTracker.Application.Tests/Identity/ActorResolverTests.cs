// Identity rules (owner answer Q1-A): reads need no header; writes resolve the header id against config/users.json whatever the record's status; no record -> only a self-registration save of config/users.json with actorName; otherwise UnauthenticatedException.
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Identity;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared.Storage;
using Xunit;

namespace VersionTracker.Application.Tests.Identity
{
    public sealed class ActorResolverTests
    {
        private const string Users = "{\"schemaVersion\":2,\"users\":{"
            + "\"usr_dana0001\":{\"rev\":1,\"name\":\"דנה\",\"status\":\"active\"},"
            + "\"usr_pend0001\":{\"rev\":1,\"name\":\"ממתין\",\"status\":\"pending\"},"
            + "\"usr_prov0001\":{\"rev\":1,\"name\":\"מוקצה\",\"status\":\"provisioned\"},"
            + "\"usr_hide0001\":{\"rev\":1,\"name\":\"מוסתר\",\"hidden\":true}}}";

        private static ActorResolver Resolver(string? usersText = Users)
        {
            var store = new ParityDocumentStore();
            if (usersText is not null) store.Put("config/users.json", usersText);
            return new ActorResolver(new StorageService(store, new AllowAllAuthorizer(), new NoLocks(), new StepClock(ScenarioRunner.T2)));
        }

        private static IdentityRequest Write(string? user, string method = "createDocument", string path = "versions/a.json", JsObject? dirty = null, string? actorName = null) =>
            new IdentityRequest(user, true, method, path, dirty, actorName);

        [Fact]
        public async Task ReadsNeedNoIdentity()
        {
            Assert.Null(await Resolver().ResolveAsync(new IdentityRequest(null, false, "readJson", "versions/a.json", null, null)));
        }

        [Theory]
        [InlineData("usr_dana0001", "דנה")]
        [InlineData("usr_pend0001", "ממתין")]
        [InlineData("usr_prov0001", "מוקצה")]
        [InlineData("usr_hide0001", "מוסתר")]
        public async Task AnyRecordStatusResolvesWithTheRecordName(string id, string name)
        {
            Actor? a = await Resolver().ResolveAsync(Write(id, actorName: "ignored"));
            Assert.Equal(new Actor(id, name), a);
        }

        [Fact]
        public async Task WritesWithoutHeaderOrUnknownUserAreRefused()
        {
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write(null)));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("")));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("usr_none0001")));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("USR bad")));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver(null).ResolveAsync(Write("usr_dana0001")));
        }

        [Fact]
        public async Task SelfRegistrationNeedsAUsersSaveAddingThatUserAndAName()
        {
            var adds = Js.Obj(("user:usr_new00001", new JsObject()));
            Actor? a = await Resolver().ResolveAsync(Write("usr_new00001", "save", "config/users.json", adds, "חדש"));
            Assert.Equal(new Actor("usr_new00001", "חדש"), a);
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("usr_new00001", "save", "config/users.json", adds, null)));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("usr_new00001", "save", "config/users.json", Js.Obj(("user:usr_other001", new JsObject())), "חדש")));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("usr_new00001", "save", "versions/a.json", adds, "חדש")));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => Resolver().ResolveAsync(Write("usr_new00001", "createDocument", "config/users.json", adds, "חדש")));
        }

        [Fact]
        public async Task AFirstUserCanRegisterBeforeUsersJsonExists()
        {
            var adds = Js.Obj(("user:usr_new00001", new JsObject()));
            Actor? a = await Resolver(null).ResolveAsync(Write("usr_new00001", "save", "config/users.json", adds, "ראשון"));
            Assert.Equal("ראשון", a!.Name);
        }

        [Fact]
        public async Task StorageIsNotTouchedByIdentityForUnknownStoreErrors()
        {
            var store = new ParityDocumentStore();
            store.Put("config/users.json", "{broken");
            var r = new ActorResolver(new StorageService(store, new AllowAllAuthorizer(), new NoLocks(), new StepClock(ScenarioRunner.T2)));
            await Assert.ThrowsAsync<UnauthenticatedException>(() => r.ResolveAsync(Write("usr_dana0001")));
            Assert.Equal(0, store.WriteCount);
            Assert.IsType<DocumentNotFoundException>(await Record.ExceptionAsync(() => store.ReadAsync("config/none.json")));
        }
    }
}
