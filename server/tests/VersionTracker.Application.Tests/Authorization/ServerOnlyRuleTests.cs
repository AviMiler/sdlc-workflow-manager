// Authorizer rules with no JS twin, and the end of the phase-B1 boundary: letter-case variants of tool paths are refused before any rule; the component lock of a released or cancelled version applies in every mode; nothing is refused as 'not-implemented' any more.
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
    public sealed class ServerOnlyRuleTests
    {
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה");

        /// <summary>Serves a fixed set of documents (no permissions file = enforcement off) and an empty archive folder.</summary>
        private sealed class FixedIo : IAuthorizerIo
        {
            private readonly Dictionary<string, JsObject> docs = new Dictionary<string, JsObject>();

            public FixedIo(bool enforced)
            {
                if (enforced) docs["config/permissions.json"] = (JsObject)JsonReader.Parse("{\"schemaVersion\":1,\"enforcement\":\"on\",\"roles\":{\"rev\":1,\"by\":{\"id\":\"s\"},\"at\":\"x\",\"note\":\"\",\"history\":[],\"list\":[]},\"positionRoles\":{},\"memberships\":{}}");
            }

            public Task<ReadOutcome> ReadJsonAsync(string path) => Task.FromResult(docs.TryGetValue(path, out JsObject? d) ? new ReadOutcome("ok", d) : new ReadOutcome("missing"));

            public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => Task.FromResult<IReadOnlyList<DirectoryEntry>>(Array.Empty<DirectoryEntry>());
        }

        private static JsObject Dirty(params string[] paths)
        {
            var d = new JsObject();
            foreach (string p in paths) d.Set(p, Js.Obj(("baseRev", 1), ("newContent", Js.Obj(("hidden", false)))));
            return d;
        }

        private static JsObject VersionWithStatus(string status) => Js.Obj(("meta", Js.Obj(("status", Js.Obj(("value", status))))));

        private static Task<Verdict> Check(string op, string path, bool enforced, JsObject? dirty = null, JsValue? doc = null, JsObject? fresh = null) =>
            new PermissionAuthorizer().CheckAsync(new AuthorizationRequest(op, path, Dana, dirty, op == "save" ? fresh ?? new JsObject() : null, doc, new FixedIo(enforced)));

        [Theory]
        [InlineData("config/Users.json", "users")]
        [InlineData("config/PERMISSIONS.json", "permissions")]
        [InlineData("versions/a.JSON", "version")]
        [InlineData("archive/2026/a.Json", "archivedVersion")]
        [InlineData("components/CMP_ABCDEFGH.json", "component")]
        [InlineData("components/Environments.json", "environments")]
        public async Task CaseVariantsOfToolPathsAreRefusedInEveryMode(string path, string kind)
        {
            foreach (bool enforced in new[] { false, true })
            {
                Verdict v = await Check("save", path, enforced, Dirty("x"));
                Assert.False(v.Ok);
                Assert.Equal("path-case", v.Reason);
                Assert.Equal("path-case", Assert.Single(v.Denied!).Reason);
                Assert.Contains(kind + " file path", v.Error);
            }
        }

        [Fact]
        public async Task FreeFormNamesKeepTheirCase()
        {
            Verdict v = await Check("save", "versions/Release-A.json", false, Dirty("meta.name"));
            Assert.True(v.Ok);
        }

        [Theory]
        [InlineData("released")]
        [InlineData("cancelled")]
        public async Task ComponentPathsOfAFinishedVersionAreLockedEvenWithEnforcementOff(string status)
        {
            Verdict v = await Check("save", "versions/a.json", false, Dirty("meta.name", "component:cmp_abcdefgh", "cmp:cmp_abcdefgh.rec:rec_abcdefgh"), fresh: VersionWithStatus(status));
            Assert.False(v.Ok);
            Assert.Equal("locked-version", v.Reason);
            Assert.Equal(new[] { "component:cmp_abcdefgh", "cmp:cmp_abcdefgh.rec:rec_abcdefgh" }, new[] { v.Denied![0].Path, v.Denied[1].Path });
            Assert.Equal("Refused: the version is released or cancelled, its components are read-only (component:cmp_abcdefgh, cmp:cmp_abcdefgh.rec:rec_abcdefgh)", v.Error);
        }

        [Fact]
        public async Task WithEnforcementOffAnActiveVersionAndEveryWholeFileOperationAreAllowed()
        {
            Assert.True((await Check("save", "versions/a.json", false, Dirty("component:cmp_abcdefgh", "sidelist:lst_abcdefgh"), fresh: VersionWithStatus("development"))).Ok);
            Assert.True((await Check("create", "versions/a.json", false, null, new JsObject())).Ok);
            Assert.True((await Check("remove", "versions/a.json", false, null, new JsObject())).Ok);
            Assert.True((await Check("create", "components/cmp_abcdefgh.json", false, null, new JsObject())).Ok);
        }

        [Theory]
        [InlineData("save", "versions/a.json", "sidelist:lst_abcdefgh")]
        [InlineData("save", "versions/a.json", "sidelist:lst_abcdefgh.entries.row_abcdefgh")]
        [InlineData("save", "versions/a.json", "component:cmp_abcdefgh")]
        [InlineData("save", "templates/t.json", "component:cmp_abcdefgh")]
        [InlineData("save", "components/cmp_abcdefgh.json", "def")]
        [InlineData("save", "components/environments.json", "env:env_abcdefgh")]
        [InlineData("create", "versions/a.json", null)]
        [InlineData("create", "components/cmp_abcdefgh.json", null)]
        [InlineData("create", "templates/t.json", null)]
        [InlineData("write", "versions/a.json", null)]
        [InlineData("write", "archive/2026/a.json", null)]
        [InlineData("remove", "versions/a.json", null)]
        [InlineData("remove", "archive/2026/a.json", null)]
        public async Task TheFormerPhaseB2AreasAreJudgedByTheRules(string op, string path, string? dirtyPath)
        {
            JsValue? doc = op == "create" && path.StartsWith("templates/", StringComparison.Ordinal) ? Js.Obj(("components", new JsObject())) : dirtyPath is null ? new JsObject() : null;
            Verdict v = await Check(op, path, true, dirtyPath is null ? null : Dirty(dirtyPath), doc);
            Assert.False(v.Ok);
            Assert.NotEqual("not-implemented", v.Reason);
            Assert.All(v.Denied!, d => Assert.NotEqual("not-implemented", d.Reason));
        }
    }
}
