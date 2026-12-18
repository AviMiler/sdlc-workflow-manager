// Phase B1 rules that have no JS twin: letter-case variants of tool paths are refused before any rule, and everything phase B2 judges (component lock in every mode; side lists, components, version-file moves while enforced or locked) is refused with 'not-implemented'.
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
    public sealed class PhaseB1BoundaryTests
    {
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה");

        /// <summary>Serves a fixed set of documents (no permissions file = enforcement off).</summary>
        private sealed class FixedIo : IAuthorizerIo
        {
            private readonly Dictionary<string, JsObject> docs = new Dictionary<string, JsObject>();

            public FixedIo(bool enforced)
            {
                if (enforced) docs["config/permissions.json"] = (JsObject)JsonReader.Parse("{\"schemaVersion\":1,\"enforcement\":\"on\",\"roles\":{\"rev\":1,\"by\":{\"id\":\"s\"},\"at\":\"x\",\"note\":\"\",\"history\":[],\"list\":[]},\"positionRoles\":{},\"memberships\":{}}");
            }

            public Task<ReadOutcome> ReadJsonAsync(string path) => Task.FromResult(docs.TryGetValue(path, out JsObject? d) ? new ReadOutcome("ok", d) : new ReadOutcome("missing"));

            public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => throw new InvalidOperationException("no listing in phase B1");
        }

        private static JsObject Dirty(params string[] paths)
        {
            var d = new JsObject();
            foreach (string p in paths) d.Set(p, Js.Obj(("baseRev", 1), ("newContent", Js.Obj(("hidden", false)))));
            return d;
        }

        private static Task<Verdict> Check(string op, string path, bool enforced, JsObject? dirty = null, JsValue? doc = null) =>
            new PermissionAuthorizer().CheckAsync(new AuthorizationRequest(op, path, Dana, dirty, op == "save" ? new JsObject() : null, doc, new FixedIo(enforced)));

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

        [Fact]
        public async Task ComponentPathsOfAVersionAreRefusedEvenWithEnforcementOff()
        {
            Verdict v = await Check("save", "versions/a.json", false, Dirty("meta.name", "component:cmp_abcdefgh", "cmp:cmp_abcdefgh.rec:rec_abcdefgh"));
            Assert.False(v.Ok);
            Assert.Equal("not-implemented", v.Reason);
            Assert.Equal(2, v.Denied!.Count);
            Assert.All(v.Denied, d => Assert.Equal("components", d.Cause));
            Assert.StartsWith("Not available until server phase B2: component:cmp_abcdefgh (components)", v.Error);
        }

        [Fact]
        public async Task EnforcementOffAllowsWhatOnlyEnforcedB2RulesWouldJudge()
        {
            Assert.True((await Check("save", "versions/a.json", false, Dirty("sidelist:lst_abcdefgh"))).Ok);
            Assert.True((await Check("create", "versions/a.json", false, null, new JsObject())).Ok);
            Assert.True((await Check("remove", "versions/a.json", false, null, new JsObject())).Ok);
        }

        [Theory]
        [InlineData("save", "versions/a.json", "sidelist:lst_abcdefgh", "side-lists")]
        [InlineData("save", "versions/a.json", "sidelist:lst_abcdefgh.entries.row_abcdefgh", "side-lists")]
        [InlineData("save", "templates/t.json", "component:cmp_abcdefgh", "components")]
        [InlineData("save", "components/cmp_abcdefgh.json", "def", "components")]
        [InlineData("save", "components/environments.json", "env:env_abcdefgh", "components")]
        [InlineData("create", "versions/a.json", null, "archive")]
        [InlineData("create", "components/cmp_abcdefgh.json", null, "components")]
        [InlineData("write", "versions/a.json", null, "archive")]
        [InlineData("write", "archive/2026/a.json", null, "archive")]
        [InlineData("remove", "versions/a.json", null, "archive")]
        [InlineData("remove", "archive/2026/a.json", null, "archive")]
        public async Task PhaseB2AreasAreRefusedWhileEnforced(string op, string path, string? dirtyPath, string area)
        {
            Verdict v = await Check(op, path, true, dirtyPath is null ? null : Dirty(dirtyPath), dirtyPath is null ? new JsObject() : null);
            Assert.False(v.Ok);
            Assert.Equal("not-implemented", v.Reason);
            Assert.Equal(area, Assert.Single(v.Denied!).Cause);
        }

        [Fact]
        public async Task ATemplateCreatedWithAComponentListIsPhaseB2()
        {
            Verdict v = await Check("create", "templates/t.json", true, null, Js.Obj(("components", new JsObject())));
            Assert.Equal("not-implemented", v.Reason);
            Verdict plain = await Check("create", "templates/t.json", true, null, new JsObject());
            Assert.Equal("forbidden", plain.Reason); // a normal template creation is judged (template.create)
        }
    }
}
