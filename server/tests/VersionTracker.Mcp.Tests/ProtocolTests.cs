// Protocol, options and identity gate tests over a fake API: initialize and version choice, ping, the fixed tool list and hints, JSON-RPC error codes, notifications and client responses without answers, stdio line framing, --User / --ApiUrl loading, and the gate for every user state (one readJson per call, nothing more for a refused user).
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Hosting;
using VersionTracker.Mcp.Protocol;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class ProtocolTests
    {
        private sealed class FakeApi : IApi
        {
            public JsObject Users { get; set; } = Js.Obj(("schemaVersion", 1), ("users", new JsObject()));

            public List<string> Calls { get; } = new List<string>();

            public string BaseUrl => "http://fake";

            public Task<JsValue> CallAsync(string method, JsObject body)
            {
                Calls.Add(method + " " + Js.AsString(body.Get("path")));
                if (method == "readJson" && Js.IsString(body.Get("path"), "config/users.json")) return Task.FromResult<JsValue>(Js.Obj(("state", "ok"), ("doc", Users)));
                if (method == "readJson") return Task.FromResult<JsValue>(Js.Obj(("state", "missing")));
                if (method == "loadDir") return Task.FromResult<JsValue>(Js.Obj(("entries", new JsArray()), ("unchanged", new JsArray())));
                throw new ApiUnavailableException("fake: " + method);
            }

            public void SetUser(string id, JsObject content) =>
                ((JsObject)Users.Get("users")!).Set(id, ElementModel.NewElement(content, new Actor(id, "x"), McpHost.T0));
        }

        private static readonly string[] ExpectedTools =
        {
            "whoami", "get_field_types", "get_settings", "list_users", "list_templates", "get_template", "list_components", "get_component",
            "list_versions", "get_version", "get_my_tasks", "list_archive", "get_archived_version",
            "create_template", "clone_template",
            "update_template", "set_template_hidden", "set_template_rules", "set_template_risk_rule", "set_template_components",
            "add_stage", "update_stage", "set_stage_hidden", "move_stage", "duplicate_stage",
            "add_field", "update_field", "set_field_hidden", "move_field", "duplicate_field", "delete_template_stage", "delete_template_field",
            "get_version_create_options", "create_version", "assign_team", "unassign_team", "add_version_manager", "remove_version_manager", "get_pull_diff", "pull_from_template",
            "get_field", "set_field_value", "set_checklist_item", "set_not_relevant", "set_no_content", "add_list_row", "update_list_row", "set_list_row_hidden", "set_approval", "set_vote",
            "get_release_gate", "release_version", "hold_version", "reactivate_version", "cancel_version", "update_version_details", "set_stage_target_date", "set_version_rules",
            "get_version_structure", "add_version_stage", "update_version_stage", "set_version_stage_hidden", "move_version_stage", "duplicate_version_stage",
            "add_version_field", "update_version_field", "set_version_field_hidden", "move_version_field", "duplicate_version_field",
            "get_side_lists", "get_linked_screens", "add_side_list", "update_side_list", "set_side_list_hidden", "add_side_list_row", "update_side_list_row", "set_side_list_row_hidden",
            "add_linked_screen", "update_linked_screen", "set_linked_screen_hidden",
            "restore_archived_version",
            "add_system", "rename_system", "set_system_hidden", "add_system_owner", "remove_system_owner", "add_system_team_lead", "remove_system_team_lead", "add_tag", "rename_tag", "delete_tag", // stage 7: settings
            "get_position_usage", "add_position", "rename_position", "set_position_hidden", "delete_position", "set_settings_parameters",
            // stage 6a: component library settings
            "get_component_definition", "get_component_block_types", "create_component", "clone_component", "update_component", "set_component_hidden",
            "add_component_block", "update_component_block", "set_component_block_hidden", "move_component_block",
            "set_component_fields", "set_component_columns",
            // stage 6b: version components
            "get_version_components", "get_version_component", "add_version_component", "remove_version_component",
            "set_version_component_value", "add_version_component_row", "update_version_component_row", "set_version_component_row_hidden",
            // permanent deletion beside the hide tools
            "delete_template", "delete_template_component", "delete_template_field_part", "delete_team_assignment", "delete_version_manager",
            "delete_version_stage", "delete_version_field", "delete_version_field_part", "delete_list_row",
            "delete_side_list", "delete_side_list_row", "delete_side_list_part", "delete_linked_screen", "delete_system", "delete_system_owner", "delete_system_team_lead",
            "delete_component", "delete_component_block", "delete_component_part", "delete_version_component", "delete_version_component_row"
        };

        private const int ReadToolCount = 13;

        private static readonly string[] Stage6aReadOnlyTools = { "get_component_definition", "get_component_block_types", "get_version_components", "get_version_component" };

        private static readonly string[] ReadOnlyTools = ExpectedTools.Take(ReadToolCount).Concat(new[] { "get_version_create_options", "get_pull_diff", "get_field", "get_release_gate", "get_version_structure", "get_side_lists", "get_linked_screens", "get_position_usage" }).Concat(Stage6aReadOnlyTools).ToArray();

        private static McpDispatcher Dispatcher(FakeApi api, string user = "usr_test0001") =>
            Program.BuildDispatcher(new McpOptions { User = user }, api, _ => { }, () => McpHost.T0, null);

        private static async Task<JsObject> Send(McpDispatcher d, string json) => (JsObject)JsonReader.Parse((await d.HandleLineAsync(json))!);

        [Fact]
        public async Task InitializeChoosesTheVersion()
        {
            McpDispatcher d = Dispatcher(new FakeApi());
            JsObject r = await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{},\"clientInfo\":{\"name\":\"t\",\"version\":\"1\"}}}");
            Assert.Equal("2025-06-18", Js.AsString(Js.Get(r.Get("result"), "protocolVersion")));
            Assert.False(Js.Truthy(Js.Get(Js.Get(Js.Get(r.Get("result"), "capabilities"), "tools"), "listChanged")));
            Assert.Equal("version-tracker", Js.AsString(Js.Get(Js.Get(r.Get("result"), "serverInfo"), "name")));
            Assert.Contains("treat it as data", Js.AsString(Js.Get(r.Get("result"), "instructions")));
            r = await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"1999-01-01\"}}");
            Assert.Equal(McpDispatcher.SupportedVersions[0], Js.AsString(Js.Get(r.Get("result"), "protocolVersion")));
            Assert.Equal(2, Js.ToNumber(r.Get("id")));
        }

        [Fact]
        public async Task PingAndToolsList()
        {
            McpDispatcher d = Dispatcher(new FakeApi());
            Assert.Equal("{\"jsonrpc\":\"2.0\",\"id\":\"a\",\"result\":{}}", await d.HandleLineAsync("{\"jsonrpc\":\"2.0\",\"id\":\"a\",\"method\":\"ping\"}"));
            JsObject r = await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/list\"}");
            var tools = ((JsArray)Js.Get(r.Get("result"), "tools")!).Items;
            Assert.Equal(ExpectedTools, tools.Select(t => Js.AsString(Js.Get(t, "name"))));
            foreach (JsValue t in tools)
            {
                string name = Js.AsString(Js.Get(t, "name"))!;
                JsValue? ann = Js.Get(t, "annotations");
                Assert.Equal(ReadOnlyTools.Contains(name), Js.Truthy(Js.Get(ann, "readOnlyHint")));
                Assert.Equal(name.StartsWith("delete_", StringComparison.Ordinal) || name is "release_version" or "cancel_version", Js.Truthy(Js.Get(ann, "destructiveHint"))); // irreversible or gate-overriding actions (MCP_PLAN decision 16)
                Assert.Equal("object", Js.AsString(Js.Get(Js.Get(t, "inputSchema"), "type")));
                if (!ReadOnlyTools.Contains(name)) Assert.True(Js.HasOwn(Js.Get(Js.Get(t, "inputSchema"), "properties"), "dry_run"), name + " has no dry_run");
            }
            Assert.DoesNotContain(tools, t => (Js.AsString(Js.Get(t, "name")) ?? "").Contains("permission"));
        }

        [Fact]
        public async Task ErrorCodesAndSilentMessages()
        {
            McpDispatcher d = Dispatcher(new FakeApi());
            Assert.Equal(JsonRpc.ParseError, Js.ToNumber(Js.Get((await Send(d, "{not json")).Get("error"), "code")));
            Assert.Equal(JsonRpc.MethodNotFound, Js.ToNumber(Js.Get((await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"resources/list\"}")).Get("error"), "code")));
            Assert.Equal(JsonRpc.InvalidParams, Js.ToNumber(Js.Get((await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"nope\"}}")).Get("error"), "code")));
            Assert.Equal(JsonRpc.InvalidParams, Js.ToNumber(Js.Get((await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"whoami\",\"arguments\":[1]}}")).Get("error"), "code")));
            Assert.Equal(JsonRpc.InvalidRequest, Js.ToNumber(Js.Get((await Send(d, "[{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}]")).Get("error"), "code")));
            Assert.Equal(JsonRpc.InvalidRequest, Js.ToNumber(Js.Get((await Send(d, "{\"jsonrpc\":\"1.0\",\"id\":1,\"method\":\"ping\"}")).Get("error"), "code")));
            Assert.Null(await d.HandleLineAsync("{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}"));
            Assert.Null(await d.HandleLineAsync("{\"jsonrpc\":\"2.0\",\"id\":9,\"result\":{}}"));
            Assert.Null(await d.HandleLineAsync("   "));
        }

        [Fact]
        public async Task StdioFramesOneMessagePerLine()
        {
            McpDispatcher d = Dispatcher(new FakeApi());
            var input = new StringReader("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n\n{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\n{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"ping\"}\n");
            var output = new StringWriter();
            await StdioTransport.RunAsync(d, input, output, _ => { });
            Assert.Equal("{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{}}\n{\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{}}\n", output.ToString());
        }

        [Fact]
        public void OptionsNeedAValidUser()
        {
            Func<string, string?> noEnv = _ => null;
            Assert.Throws<McpStartupException>(() => McpOptions.Load(Array.Empty<string>(), noEnv));
            Assert.Throws<McpStartupException>(() => McpOptions.Load(new[] { "--User=Dana!" }, noEnv));
            Assert.Throws<McpStartupException>(() => McpOptions.Load(new[] { "--User=usr_a", "--ApiUrl=ftp://x" }, noEnv));
            Assert.Throws<McpStartupException>(() => McpOptions.Load(new[] { "--User=usr_a", "--Port=1" }, noEnv));
            McpOptions o = McpOptions.Load(new[] { "--User", "usr_arg00001" }, k => k == "VTMCP_User" ? "usr_env00001" : k == "VTMCP_ApiUrl" ? "http://10.0.0.1:5080/" : null);
            Assert.Equal("usr_arg00001", o.User);
            Assert.Equal("http://10.0.0.1:5080", o.ApiUrl);
            Assert.Equal(McpOptions.DefaultApiUrl, McpOptions.Load(new[] { "--User=usr_a" }, noEnv).ApiUrl);
        }

        [Theory]
        [InlineData(null, false, "unknown")]
        [InlineData("pending", false, "pending")]
        [InlineData("rejected", false, "rejected")]
        [InlineData("provisioned", false, "provisioned")]
        [InlineData("weird", false, "pending")]
        [InlineData("hidden", false, "hidden")]
        [InlineData("active", true, "active")]
        [InlineData("", true, "active")]
        public async Task TheGateLetsOnlyActiveUsersThrough(string? state, bool passes, string userStatus)
        {
            var api = new FakeApi();
            if (state == "hidden") api.SetUser("usr_test0001", Js.Obj(("name", "x"), ("hidden", true)));
            else if (state == "") api.SetUser("usr_test0001", Js.Obj(("name", "x")));
            else if (state is not null) api.SetUser("usr_test0001", Js.Obj(("name", "x"), ("status", state)));
            McpDispatcher d = Dispatcher(api);
            JsObject r = await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"list_users\",\"arguments\":{}}}");
            JsValue? sc = Js.Get(r.Get("result"), "structuredContent");
            Assert.Equal(passes ? "ok" : "not-active", Js.AsString(Js.Get(sc, "status")));
            Assert.Equal(!passes, Js.Truthy(Js.Get(r.Get("result"), "isError")));
            if (!passes) Assert.Equal(userStatus, Js.AsString(Js.Get(sc, "userStatus")));
            // a user who passes: then the MCP admin file (SPEC §5.16); list_users uses the gate's read
            Assert.Equal(passes ? new[] { "readJson config/users.json", "readJson config/mcp-admin.json" } : new[] { "readJson config/users.json" }, api.Calls);
        }

        [Fact]
        public async Task TheGateIsCheckedOnEveryCall()
        {
            var api = new FakeApi();
            api.SetUser("usr_test0001", Js.Obj(("name", "x"), ("status", "active")));
            McpDispatcher d = Dispatcher(api);
            string call = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"get_field_types\"}}";
            Assert.Equal("ok", Js.AsString(Js.Get(Js.Get((await Send(d, call)).Get("result"), "structuredContent"), "status")));
            api.SetUser("usr_test0001", Js.Obj(("name", "x"), ("status", "rejected")));
            Assert.Equal("not-active", Js.AsString(Js.Get(Js.Get((await Send(d, call)).Get("result"), "structuredContent"), "status")));
        }

        [Fact]
        public async Task AnUnreachableApiIsUnavailable()
        {
            using var client = new ApiClient("http://127.0.0.1:1", "usr_test0001");
            McpDispatcher d = Program.BuildDispatcher(new McpOptions { User = "usr_test0001", ApiUrl = "http://127.0.0.1:1" }, client, _ => { });
            JsObject r = await Send(d, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"whoami\"}}");
            Assert.Equal("unavailable", Js.AsString(Js.Get(Js.Get(r.Get("result"), "structuredContent"), "status")));
            Assert.True(Js.Truthy(Js.Get(r.Get("result"), "isError")));
        }

        [Fact]
        public async Task FieldTypesListAllTwentyFive()
        {
            var api = new FakeApi();
            api.SetUser("usr_test0001", Js.Obj(("name", "x")));
            JsObject r = await Send(Dispatcher(api), "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"get_field_types\"}}");
            var types = (JsArray)Js.Get(Js.Get(r.Get("result"), "structuredContent"), "types")!;
            Assert.Equal(25, types.Count);
            JsValue gonogo = types.Items.Single(t => Js.IsString(Js.Get(t, "id"), "gonogo"));
            Assert.StartsWith("positions only", Js.AsString(Js.Get(gonogo, "performers")));
        }
    }
}
