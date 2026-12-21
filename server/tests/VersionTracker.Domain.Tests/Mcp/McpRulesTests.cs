// Pure rules of the MCP admin layer (SPEC §5.16): the two new path kinds, the file kinds and their letter-case variants, the catalog object mcp.manage (implied by permissions.manage), the admin entry shape and policy, the request key, state and transitions.
using System;
using System.Globalization;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Mcp;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Permissions.Requirements;
using Xunit;

namespace VersionTracker.Domain.Tests.Mcp
{
    public sealed class McpRulesTests
    {
        private const string T0 = "2026-11-30T09:00:00.000Z";

        private static DateTime At(string iso) => DateTime.Parse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal);

        [Fact]
        public void The_new_paths_parse_as_map_elements()
        {
            ParsedPath tool = PathGrammar.Parse("mcpTool:add_tag");
            Assert.Equal(("mcpTool", "tools", "add_tag"), (tool.Kind, tool.Map, tool.Key));
            ParsedPath req = PathGrammar.Parse("mcpRequest:apr_ab12cd34");
            Assert.Equal(("mcpRequest", "requests", "apr_ab12cd34"), (req.Kind, req.Map, req.Key));
            Assert.Throws<PathException>(() => PathGrammar.Parse("mcpRequest:x"));
            Assert.Throws<PathException>(() => PathGrammar.Parse("mcpTool:Add"));
            var doc = new JsObject();
            Assert.True(DocumentPaths.SetAt(doc, "mcpRequest:apr_ab12cd34", Js.Obj(("status", "pending"))));
            Assert.Equal("pending", Js.AsString(Js.Get(DocumentPaths.GetAt(doc, "mcpRequest:apr_ab12cd34"), "status")));
        }

        [Fact]
        public void File_kinds_and_case_variants()
        {
            Assert.Equal("mcpAdmin", FileKinds.Of("config/mcp-admin.json"));
            Assert.Equal("mcpRequests", FileKinds.Of("config/mcp-requests/usr_dana0001.json"));
            Assert.Equal("unknown", FileKinds.Of("config/mcp-requests/a/b.json"));
            Assert.Equal("mcpAdmin", FileKinds.CaseVariantOf("config/MCP-admin.json"));
            Assert.Equal("mcpRequests", FileKinds.CaseVariantOf("config/mcp-requests/Usr_x.json"));
            Assert.Null(FileKinds.CaseVariantOf("config/mcp-requests/usr_x.json"));
        }

        [Fact]
        public void Mcp_manage_is_global_and_comes_with_permissions_manage()
        {
            Assert.Equal(18, PermissionCatalog.Catalog.Count);
            Assert.Equal("G", PermissionCatalog.ById("mcp.manage")!.Scope);
            Assert.Equal("permissions.manage", PermissionCatalog.ImpliedBy(new JsString("mcp.manage"), Js.StringArray(new[] { "permissions.manage" })));
            Assert.Contains("mcp.manage", PermissionCatalog.SeedRoles[0].Objects);
            Assert.DoesNotContain("mcp.manage", PermissionCatalog.SeedRoles[1].Objects);
        }

        [Fact]
        public void Admin_entries_and_policy()
        {
            Assert.Null(McpAdmin.ContentProblem(Js.Obj(("enabled", true), ("approval", true), ("explanation", "הסבר"))));
            Assert.NotNull(McpAdmin.ContentProblem(Js.Obj(("enabled", true), ("approval", true), ("explanation", " "))));
            Assert.NotNull(McpAdmin.ContentProblem(Js.Obj(("enabled", true), ("approval", false))));
            Assert.NotNull(McpAdmin.ContentProblem(Js.Obj(("enabled", "yes"), ("approval", false), ("explanation", ""))));
            Assert.NotNull(McpAdmin.ContentProblem(Js.Obj(("enabled", true), ("approval", false), ("explanation", ""), ("extra", 1))));
            Assert.Equal(ToolPolicy.Default, McpAdmin.PolicyOf(null, "add_tag"));
            JsObject doc = Js.Obj(("schemaVersion", 1), ("tools", Js.Obj(("add_tag", Js.Obj(("rev", 1), ("enabled", false), ("approval", true), ("explanation", "x"))))));
            Assert.Equal(new ToolPolicy(false, true, "x"), McpAdmin.PolicyOf(doc, "add_tag"));
            Assert.Equal(ToolPolicy.Default, McpAdmin.PolicyOf(doc, "whoami"));
            Assert.Equal("mcp-channel", McpAdmin.Judge("save", new JsObject(), null, true).Single().Reason);
        }

        [Fact]
        public void The_request_key_ignores_key_order_and_dry_run_false()
        {
            string a = McpRequests.ArgsKey(Js.Obj(("b", 1), ("a", Js.Obj(("y", 2), ("x", 1)))));
            Assert.Equal(a, McpRequests.ArgsKey(Js.Obj(("a", Js.Obj(("x", 1), ("y", 2))), ("b", 1), ("dry_run", false))));
            Assert.NotEqual(a, McpRequests.ArgsKey(Js.Obj(("a", Js.Obj(("x", 1), ("y", 3))), ("b", 1))));
            JsObject c = McpRequests.NewContent("add_tag", "הוספת תגית", "x", Js.Obj(("name", "א"), ("dry_run", false)), T0);
            Assert.Null(McpRequests.CreateProblem(c));
            Assert.False(((JsObject)c.Get("args")!).Has("dry_run"));
        }

        [Fact]
        public void The_state_expires_24_hours_after_creation()
        {
            JsObject c = McpRequests.NewContent("add_tag", "l", "x", new JsObject(), T0);
            Assert.Equal("pending", McpRequests.StateOf(c, At("2026-12-01T08:59:59.999Z")));
            Assert.Equal("expired", McpRequests.StateOf(c, At("2026-12-01T09:00:00.000Z")));
            c.Set("status", "rejected");
            Assert.Equal("rejected", McpRequests.StateOf(c, At("2027-01-01T00:00:00.000Z")));
        }

        [Theory]
        [InlineData("pending", "approved", false, null)]
        [InlineData("pending", "approved", true, "mcp-channel")]
        [InlineData("pending", "rejected", false, null)]
        [InlineData("pending", "cancelled", false, null)]
        [InlineData("approved", "cancelled", false, null)]
        [InlineData("approved", "cancelled", true, "mcp-channel")]
        [InlineData("approved", "used", true, null)]
        [InlineData("approved", "used", false, "page-channel")]
        [InlineData("pending", "used", true, "forbidden-transition")]
        [InlineData("rejected", "approved", false, "forbidden-transition")]
        [InlineData("used", "approved", false, "forbidden-transition")]
        [InlineData("cancelled", "pending", false, "forbidden-transition")]
        public void Transitions(string from, string to, bool viaMcp, string? expected)
        {
            JsObject stored = McpRequests.NewContent("add_tag", "l", "x", new JsObject(), T0);
            stored.Set("status", from);
            JsObject next = (JsObject)Js.DeepClone(stored)!;
            next.Set("status", to);
            Assert.Equal(expected, McpRequests.ChangeProblem(stored, next, viaMcp));
        }

        [Fact]
        public void Only_status_and_a_rejection_reason_change()
        {
            JsObject stored = McpRequests.NewContent("add_tag", "l", "x", new JsObject(), T0);
            JsObject next = (JsObject)Js.DeepClone(stored)!;
            next.Set("status", "approved");
            next.Set("reason", "x");
            Assert.Equal("forbidden-content", McpRequests.ChangeProblem(stored, next, false));
            next.Set("status", "rejected");
            Assert.Null(McpRequests.ChangeProblem(stored, next, false));
            next.Set("args", Js.Obj(("name", "other")));
            Assert.Equal("forbidden-content", McpRequests.ChangeProblem(stored, next, false));
            Assert.Equal("not-requester", McpRequests.Judge("save", McpRequests.PathOf("usr_a"), "usr_b", false, new JsObject(), new JsObject(), null).Single().Reason);
        }
    }
}
