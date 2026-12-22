// The in-use rule of a permission role: a save that drops a role is refused while a position maps to it or a visible user holds it directly, also with enforcement off.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Schema;
using Xunit;

namespace VersionTracker.Application.Tests.Authorization
{
    public sealed class RoleInUseTests
    {
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה");

        private sealed class DocsIo : IAuthorizerIo
        {
            public Dictionary<string, ReadOutcome> Docs { get; } = new Dictionary<string, ReadOutcome>();

            public Task<ReadOutcome> ReadJsonAsync(string path) => Task.FromResult(Docs.TryGetValue(path, out ReadOutcome? d) ? d : new ReadOutcome("missing"));

            public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => Task.FromResult<IReadOnlyList<DirectoryEntry>>(Array.Empty<DirectoryEntry>());
        }

        private static JsObject Json(string text) => (JsObject)JsonReader.Parse(text);

        private static readonly JsObject Perms = Json("{\"schemaVersion\":1,\"enforcement\":\"off\",\"roles\":{\"rev\":1,\"list\":[{\"id\":\"role_a\"},{\"id\":\"role_b\"}]},\"positionRoles\":{\"qa\":{\"rev\":1,\"roleIds\":[\"role_a\"]}},\"memberships\":{}}");

        private static DocsIo Io(bool hiddenHolder)
        {
            var io = new DocsIo();
            io.Docs["config/permissions.json"] = new ReadOutcome("ok", Perms);
            io.Docs["config/users.json"] = new ReadOutcome("ok", Json("{\"users\":{\"usr_noa00001\":{\"name\":\"נועה\",\"directRoles\":[\"role_b\"],\"hidden\":" + (hiddenHolder ? "true" : "false") + "}}}"));
            io.Docs["config/settings.json"] = new ReadOutcome("ok", Json("{\"positions\":{\"list\":[{\"id\":\"qa\",\"name\":\"בדיקות\"}]}}"));
            return io;
        }

        private static Task<Verdict> Drop(DocsIo io, string keptRole, JsObject? mapping = null)
        {
            JsObject dirty = Json("{\"roles\":{\"baseRev\":1,\"newContent\":{\"list\":[{\"id\":\"" + keptRole + "\"}]}}}");
            if (mapping is not null) dirty.Set("positionRole:qa", mapping);
            return new PermissionAuthorizer().CheckAsync(new AuthorizationRequest("save", "config/permissions.json", Dana, dirty, Perms, null, io));
        }

        [Fact]
        public async Task ARoleAPositionMapsToIsRefusedAndSaysWhere()
        {
            Verdict v = await Drop(Io(hiddenHolder: true), "role_b");
            Assert.False(v.Ok);
            Assert.Equal("in-use", v.Reason);
            Assert.Contains("תפקיד: בדיקות", v.Error);
        }

        [Fact]
        public async Task DroppingTheRoleTogetherWithItsMappingPasses()
        {
            Verdict v = await Drop(Io(hiddenHolder: true), "role_b", Json("{\"baseRev\":1,\"newContent\":{\"roleIds\":[]}}"));
            Assert.True(v.Ok, v.Error);
        }

        [Fact]
        public async Task ADirectRoleOfAVisibleUserIsRefusedAndAHiddenUsersIsNot()
        {
            Verdict refused = await Drop(Io(hiddenHolder: false), "role_a");
            Assert.False(refused.Ok);
            Assert.Contains("משתמש: נועה", refused.Error);
            Verdict allowed = await Drop(Io(hiddenHolder: true), "role_a");
            Assert.True(allowed.Ok, allowed.Error);
        }

        [Fact]
        public async Task AnUnreadableUsersFileRefuses()
        {
            DocsIo io = Io(hiddenHolder: true);
            io.Docs["config/users.json"] = new ReadOutcome("corrupt");
            Verdict v = await Drop(io, "role_a");
            Assert.False(v.Ok);
            Assert.Contains("config/users.json", v.Error);
        }
    }
}
