// The MCP admin layer against the real API (SPEC §5.16): the Hebrew catalog equals the tool list; a tool turned off is not listed and returns 'disabled'; a broken admin file turns every tool off; a tool that needs approval answers 'pending-approval' (same code while pending, dry runs exempt), runs once after the page approves (single use, same arguments only), reports a rejection, expires after 24 hours; the authorizer keeps decisions away from the MCP client and from other users in every mode, and guards config/mcp-admin.json (mcp.manage, implied by permissions.manage; never from the MCP client; sound entries only).
using System;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Mcp;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Hosting;
using VersionTracker.Mcp.Protocol;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    public sealed class McpAdminTests
    {
        private const string Dana = "usr_dana0001";
        private const string Other = McpHost.Pending;
        private static readonly string Requests = McpRequests.PathOf(Dana);

        private static JsObject AdminDoc(params (string Tool, bool Enabled, bool Approval, string Explanation)[] tools)
        {
            var map = new JsObject();
            foreach (var t in tools) map.Set(t.Tool, ElementModel.NewElement(Js.Obj(("enabled", t.Enabled), ("approval", t.Approval), ("explanation", t.Explanation)), McpHost.Dana, McpHost.T0));
            return Js.Obj(("schemaVersion", 1), ("tools", map));
        }

        /// <summary>A call as the page makes it: X-VT-User only, no X-VT-Client.</summary>
        private static async Task<JsObject> PageAsync(McpHost h, string user, string method, JsObject body)
        {
            using var http = new HttpClient();
            using var req = new HttpRequestMessage(HttpMethod.Post, h.BaseUrl.TrimEnd('/') + "/api/" + method) { Content = new StringContent(JsonWriter.Stringify(body)!, new UTF8Encoding(false), "application/json") };
            req.Headers.Add("X-VT-User", user);
            using HttpResponseMessage res = await http.SendAsync(req);
            return (JsObject)JsonReader.Parse(await res.Content.ReadAsStringAsync());
        }

        /// <summary>A call as the MCP server makes it (X-VT-Client: mcp).</summary>
        private static async Task<JsObject> McpChannelAsync(McpHost h, string user, string method, JsObject body)
        {
            using var c = new ApiClient(h.BaseUrl, user);
            return (JsObject)await c.CallAsync(method, body);
        }

        private static JsObject Request(McpHost h, string code) => (JsObject)Js.Get(h.ReadFile(Requests).Get("requests"), code)!;

        private static JsObject Decide(McpHost h, string code, string status, string? reason = null)
        {
            JsObject el = Request(h, code);
            JsObject content = ElementModel.ContentOf(el);
            content.Set("status", status);
            if (reason is not null) content.Set("reason", reason);
            return Js.Obj(("path", Requests), ("dirty", Js.Obj(("mcpRequest:" + code, Js.Obj(("baseRev", el.Get("rev")), ("newContent", content))))));
        }

        private static JsArray TagList(McpHost h) => (JsArray)Js.Get(h.ReadFile("config/settings.json").Get("tags"), "list")!;

        private static JsObject Tag(string name) => Js.Obj(("name", name));

        private static McpDispatcher At(McpHost h, string now, ApiClient client) =>
            Program.BuildDispatcher(new McpOptions { ApiUrl = h.BaseUrl, User = Dana }, client, _ => { }, () => now, new Random(7).NextDouble);

        private static async Task<JsObject> CallWith(McpDispatcher d, string tool, JsObject args)
        {
            JsObject? res = await d.HandleAsync(Js.Obj(("jsonrpc", "2.0"), ("id", 1), ("method", "tools/call"), ("params", Js.Obj(("name", tool), ("arguments", args)))));
            return (JsObject)Js.Get(Js.Get(res, "result"), "structuredContent")!;
        }

        private static async Task<string[]> ListedAsync(McpHost h)
        {
            JsObject? res = await h.Dispatcher.HandleAsync(Js.Obj(("jsonrpc", "2.0"), ("id", 1), ("method", "tools/list")));
            return ((JsArray)Js.Get(Js.Get(res, "result"), "tools")!).Items.Select(t => Js.AsString(Js.Get(t, "name"))!).ToArray();
        }

        [Fact]
        public void The_hebrew_catalog_lists_every_tool_once_with_its_write_flag()
        {
            var tools = Program.AllTools();
            Assert.Equal(115, tools.Length);
            Assert.Equal(tools.Select(t => t.Name).OrderBy(n => n, StringComparer.Ordinal), McpToolCatalog.All.Select(e => e.Name).OrderBy(n => n, StringComparer.Ordinal));
            foreach (var t in tools)
            {
                McpToolEntry e = McpToolCatalog.ByName(t.Name)!;
                Assert.True(e.Write == !t.ReadOnly, t.Name + ": write flag differs from readOnlyHint");
                Assert.False(string.IsNullOrWhiteSpace(e.Label));
                Assert.Contains(e.Category, McpToolCatalog.Categories);
            }
        }

        [Fact]
        public async Task Without_an_admin_file_every_tool_is_listed_and_runs()
        {
            await using McpHost h = await McpHost.StartAsync();
            Assert.Equal(115, (await ListedAsync(h)).Length);
            await h.OkAsync("add_tag", Tag("ללא קובץ"), "saved");
        }

        [Fact]
        public async Task A_tool_that_is_off_is_not_listed_and_does_nothing()
        {
            await using McpHost h = await McpHost.StartAsync();
            h.WriteFile(McpAdmin.Path, AdminDoc(("add_tag", false, false, "")));
            string[] listed = await ListedAsync(h);
            Assert.Equal(114, listed.Length);
            Assert.DoesNotContain("add_tag", listed);
            JsObject r = await h.FailAsync("add_tag", Tag("כבוי"), "disabled");
            Assert.Contains("turned off", Js.AsString(r.Get("message")));
            Assert.Equal(0, TagList(h).Count);
            // a dry run of an off tool is off as well
            await h.FailAsync("add_tag", Js.Obj(("name", "כבוי"), ("dry_run", true)), "disabled");
        }

        [Fact]
        public async Task A_broken_admin_file_turns_every_tool_off()
        {
            await using McpHost h = await McpHost.StartAsync();
            System.IO.File.WriteAllText(System.IO.Path.Combine(h.Data, "config", "mcp-admin.json"), "{ not json");
            Assert.Empty(await ListedAsync(h));
            JsObject r = await h.FailAsync("whoami", null, "disabled");
            Assert.Contains("corrupt", Js.AsString(r.Get("message")));
        }

        [Fact]
        public async Task A_tool_that_needs_approval_runs_once_after_the_page_approves()
        {
            await using McpHost h = await McpHost.StartAsync();
            h.WriteFile(McpAdmin.Path, AdminDoc(("add_tag", true, true, "מוסיף תגית חדשה לכל המערכות")));

            JsObject p1 = await h.FailAsync("add_tag", Tag("חדשה"), "pending-approval");
            string code = Js.AsString(p1.Get("requestCode"))!;
            Assert.StartsWith("apr_", code);
            Assert.Equal("2026-12-01T09:00:00.000Z", Js.AsString(p1.Get("expiresAt")));
            Assert.Contains("אישורי AI", Js.AsString(p1.Get("message")));
            Assert.Equal(0, TagList(h).Count);
            JsObject stored = ElementModel.ContentOf(Request(h, code));
            Assert.Equal("pending", Js.AsString(stored.Get("status")));
            Assert.Equal("add_tag", Js.AsString(stored.Get("tool")));
            Assert.Equal("הוספת תגית", Js.AsString(stored.Get("label")));
            Assert.Equal("מוסיף תגית חדשה לכל המערכות", Js.AsString(stored.Get("explanation")));
            Assert.True(ElementModel.ContentEquals(Tag("חדשה"), stored.Get("args")));

            // the same call while pending: the same code, no second request
            JsObject p2 = await h.FailAsync("add_tag", Js.Obj(("name", "חדשה"), ("dry_run", false)), "pending-approval");
            Assert.Equal(code, Js.AsString(p2.Get("requestCode")));
            Assert.Single(((JsObject)h.ReadFile(Requests).Get("requests")!).Keys);
            // a dry run needs no approval
            await h.OkAsync("add_tag", Js.Obj(("name", "חדשה"), ("dry_run", true)), "dry-run");
            // other arguments are another request
            JsObject other = await h.FailAsync("add_tag", Tag("אחרת"), "pending-approval");
            Assert.NotEqual(code, Js.AsString(other.Get("requestCode")));

            // nobody but the person, in the page, decides
            JsObject viaMcp = await McpChannelAsync(h, Dana, "save", Decide(h, code, "approved"));
            Assert.Equal("forbidden", Js.AsString(viaMcp.Get("status")));
            Assert.Equal("mcp-channel", Js.AsString(Js.Get(Js.Get(viaMcp.Get("denied"), "0"), "reason")));
            JsObject byOther = await PageAsync(h, Other, "save", Decide(h, code, "approved"));
            Assert.Equal("forbidden", Js.AsString(byOther.Get("status")));
            Assert.Equal("not-requester", Js.AsString(Js.Get(Js.Get(byOther.Get("denied"), "0"), "reason")));
            JsObject usedByPage = await PageAsync(h, Dana, "save", Decide(h, code, "used"));
            Assert.Equal("forbidden", Js.AsString(usedByPage.Get("status")));
            Assert.Equal("saved", Js.AsString((await PageAsync(h, Dana, "save", Decide(h, code, "approved"))).Get("status")));

            // the approved call goes through once
            JsObject ran = await h.OkAsync("add_tag", Tag("חדשה"), "saved");
            Assert.Equal(code, Js.AsString(ran.Get("approvalUsed")));
            Assert.Equal(1, TagList(h).Count);
            Assert.Equal("used", Js.AsString(Request(h, code).Get("status")));
            // single use: the next identical call asks again
            JsObject again = await h.FailAsync("add_tag", Tag("חדשה"), "pending-approval");
            Assert.NotEqual(code, Js.AsString(again.Get("requestCode")));
            Assert.Null(again.Get("previousRequest"));
            // a used request cannot be decided again
            Assert.Equal("forbidden", Js.AsString((await PageAsync(h, Dana, "save", Decide(h, code, "cancelled"))).Get("status")));
        }

        [Fact]
        public async Task An_approval_covers_only_the_same_arguments()
        {
            await using McpHost h = await McpHost.StartAsync();
            h.WriteFile(McpAdmin.Path, AdminDoc(("add_tag", true, true, "הסבר")));
            string code = Js.AsString((await h.FailAsync("add_tag", Tag("א"), "pending-approval")).Get("requestCode"))!;
            await PageAsync(h, Dana, "save", Decide(h, code, "approved"));
            await h.FailAsync("add_tag", Tag("ב"), "pending-approval");
            Assert.Equal("approved", Js.AsString(Request(h, code).Get("status")));
            Assert.Equal(0, TagList(h).Count);
        }

        [Fact]
        public async Task After_a_rejection_the_next_call_opens_a_new_request_and_says_why()
        {
            await using McpHost h = await McpHost.StartAsync();
            h.WriteFile(McpAdmin.Path, AdminDoc(("add_tag", true, true, "הסבר")));
            string code = Js.AsString((await h.FailAsync("add_tag", Tag("א"), "pending-approval")).Get("requestCode"))!;
            JsObject tooLong = Decide(h, code, "rejected", new string('x', 501));
            Assert.Equal("forbidden", Js.AsString((await PageAsync(h, Dana, "save", tooLong)).Get("status")));
            Assert.Equal("saved", Js.AsString((await PageAsync(h, Dana, "save", Decide(h, code, "rejected", "לא עכשיו"))).Get("status")));
            JsObject next = await h.FailAsync("add_tag", Tag("א"), "pending-approval");
            Assert.NotEqual(code, Js.AsString(next.Get("requestCode")));
            JsValue? prev = next.Get("previousRequest");
            Assert.Equal(code, Js.AsString(Js.Get(prev, "requestCode")));
            Assert.Equal("rejected", Js.AsString(Js.Get(prev, "status")));
            Assert.Equal("לא עכשיו", Js.AsString(Js.Get(prev, "reason")));
            Assert.NotNull(Js.AsString(Js.Get(prev, "rejectedAt")));
            Assert.Contains("was rejected", Js.AsString(next.Get("message")));
            Assert.Equal(0, TagList(h).Count);
        }

        [Fact]
        public async Task A_cancelled_request_is_never_used()
        {
            await using McpHost h = await McpHost.StartAsync();
            h.WriteFile(McpAdmin.Path, AdminDoc(("add_tag", true, true, "הסבר")));
            string code = Js.AsString((await h.FailAsync("add_tag", Tag("א"), "pending-approval")).Get("requestCode"))!;
            await PageAsync(h, Dana, "save", Decide(h, code, "approved"));
            Assert.Equal("forbidden", Js.AsString((await McpChannelAsync(h, Dana, "save", Decide(h, code, "cancelled"))).Get("status")));
            Assert.Equal("saved", Js.AsString((await PageAsync(h, Dana, "save", Decide(h, code, "cancelled"))).Get("status")));
            JsObject next = await h.FailAsync("add_tag", Tag("א"), "pending-approval");
            Assert.NotEqual(code, Js.AsString(next.Get("requestCode")));
            Assert.Equal(0, TagList(h).Count);
        }

        [Fact]
        public async Task Requests_expire_24_hours_after_creation()
        {
            await using McpHost h = await McpHost.StartAsync();
            h.WriteFile(McpAdmin.Path, AdminDoc(("add_tag", true, true, "הסבר")));
            string code = Js.AsString((await h.FailAsync("add_tag", Tag("א"), "pending-approval")).Get("requestCode"))!;
            await PageAsync(h, Dana, "save", Decide(h, code, "approved"));
            using var client = new ApiClient(h.BaseUrl, Dana);
            string later = DateTime.Parse(McpHost.T0, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal).AddHours(24).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
            JsObject r = await CallWith(At(h, later, client), "add_tag", Tag("א"));
            Assert.Equal("pending-approval", Js.AsString(r.Get("status")));
            Assert.NotEqual(code, Js.AsString(r.Get("requestCode")));
            Assert.Equal(0, TagList(h).Count);
            Assert.Equal("expired", McpRequests.StateOf(ElementModel.ContentOf(Request(h, code)), DateTime.Parse(later, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal)));
            string justBefore = DateTime.Parse(McpHost.T0, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal).AddHours(23).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
            Assert.Equal("approved", McpRequests.StateOf(ElementModel.ContentOf(Request(h, code)), DateTime.Parse(justBefore, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal)));
        }

        [Fact]
        public async Task Request_files_are_written_only_as_the_rules_allow()
        {
            await using McpHost h = await McpHost.StartAsync();
            // the page cannot create requests; the MCP client cannot create one for another user or with a wrong shape
            JsObject content = McpRequests.NewContent("add_tag", "הוספת תגית", "x", Tag("א"), McpHost.T0);
            JsObject add = Save("apr_aaaaaaaa", JsNull.Instance, content);
            Assert.Equal("created", Js.AsString((await PageAsync(h, Dana, "createDocument", Js.Obj(("path", Requests), ("doc", McpRequests.EmptyDoc())))).Get("status")));
            Assert.Equal("forbidden", Js.AsString((await PageAsync(h, Dana, "save", add)).Get("status")));
            Assert.Equal("forbidden", Js.AsString((await McpChannelAsync(h, Other, "save", add)).Get("status")));
            JsObject approvedAlready = (JsObject)Js.DeepClone(content)!;
            approvedAlready.Set("status", "approved");
            Assert.Equal("forbidden", Js.AsString((await McpChannelAsync(h, Dana, "save", Save("apr_aaaaaaaa", JsNull.Instance, approvedAlready))).Get("status")));
            Assert.Equal("saved", Js.AsString((await McpChannelAsync(h, Dana, "save", add)).Get("status")));
            // no whole-file write, no removal, no file for someone else
            Assert.False(Js.Truthy((await PageAsync(h, Dana, "writeVerified", Js.Obj(("path", Requests), ("doc", McpRequests.EmptyDoc())))).Get("ok")));
            Assert.Equal("ForbiddenError", Js.AsString(Js.Get((await PageAsync(h, Dana, "remove", Js.Obj(("path", Requests)))).Get("error"), "name")));
            Assert.Equal("forbidden", Js.AsString((await McpChannelAsync(h, Dana, "createDocument", Js.Obj(("path", McpRequests.PathOf(Other)), ("doc", McpRequests.EmptyDoc())))).Get("status")));
            // only status (and a rejection reason) may change
            JsObject el = Request(h, "apr_aaaaaaaa");
            JsObject edited = ElementModel.ContentOf(el);
            edited.Set("status", "approved");
            edited.Set("explanation", "שונה");
            Assert.Equal("forbidden", Js.AsString((await PageAsync(h, Dana, "save", Save("apr_aaaaaaaa", el.Get("rev"), edited))).Get("status")));
        }

        private static JsObject PermsOn(string adminRole) => Js.Obj(("schemaVersion", 1), ("enforcement", "on"),
            ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "role_admin"), ("name", "מנהל"), ("objects", Js.StringArray(new[] { adminRole })), ("hidden", false)) }))), McpHost.Dana, McpHost.T0)),
            ("positionRoles", new JsObject()), ("memberships", new JsObject()));

        private static void GiveDanaAdmin(McpHost h)
        {
            JsObject users = h.ReadFile("config/users.json");
            Js.Set(Js.Get(users.Get("users"), Dana), "directRoles", Js.StringArray(new[] { "role_admin" }));
            h.WriteFile("config/users.json", users);
        }

        private static JsObject AdminSave(string tool, bool enabled, bool approval, string explanation)
        {
            JsObject content = Js.Obj(("enabled", enabled), ("approval", approval), ("explanation", explanation));
            JsObject dirty = Js.Obj(("mcpTool:" + tool, Js.Obj(("baseRev", JsNull.Instance), ("newContent", content))));
            return Js.Obj(("path", McpAdmin.Path), ("dirty", dirty));
        }

        private static JsObject Save(string code, JsValue? baseRev, JsObject content)
        {
            JsObject dirty = Js.Obj(("mcpRequest:" + code, Js.Obj(("baseRev", baseRev), ("newContent", content))));
            return Js.Obj(("path", Requests), ("dirty", dirty));
        }

        [Fact]
        public async Task The_admin_file_needs_mcp_manage_and_never_comes_from_the_mcp_client()
        {
            await using McpHost h = await McpHost.StartAsync();
            // enforcement off (no permissions file): the page may write, the MCP client never, a bad entry never
            Assert.Equal("forbidden", Js.AsString((await McpChannelAsync(h, Dana, "createDocument", Js.Obj(("path", McpAdmin.Path), ("doc", McpAdmin.EmptyDoc())))).Get("status")));
            Assert.Equal("created", Js.AsString((await PageAsync(h, Dana, "createDocument", Js.Obj(("path", McpAdmin.Path), ("doc", McpAdmin.EmptyDoc())))).Get("status")));
            Assert.Equal("forbidden", Js.AsString((await McpChannelAsync(h, Dana, "save", AdminSave("add_tag", false, false, ""))).Get("status")));
            Assert.Equal("forbidden", Js.AsString((await PageAsync(h, Dana, "save", AdminSave("add_tag", true, true, "  "))).Get("status")));
            Assert.Equal("forbidden", Js.AsString((await PageAsync(h, Dana, "save", AdminSave("no_such_tool", false, false, ""))).Get("status")));
            Assert.False(Js.Truthy((await PageAsync(h, Dana, "writeVerified", Js.Obj(("path", McpAdmin.Path), ("doc", McpAdmin.EmptyDoc())))).Get("ok")));
            Assert.Equal("saved", Js.AsString((await PageAsync(h, Dana, "save", AdminSave("add_tag", false, false, ""))).Get("status")));

            // enforcement on: mcp.manage (or permissions.manage, which implies it) is needed
            h.WriteFile("config/permissions.json", PermsOn("template.view"));
            GiveDanaAdmin(h);
            JsObject refused = await PageAsync(h, Dana, "save", AdminSave("whoami", true, true, "הסבר"));
            Assert.Equal("forbidden", Js.AsString(refused.Get("status")));
            Assert.Contains("mcp.manage", JsonWriter.Stringify(refused.Get("denied")));
            h.WriteFile("config/permissions.json", PermsOn("permissions.manage"));
            Assert.Equal("saved", Js.AsString((await PageAsync(h, Dana, "save", AdminSave("whoami", true, true, "הסבר"))).Get("status")));
            h.WriteFile("config/permissions.json", PermsOn("mcp.manage"));
            Assert.Equal("saved", Js.AsString((await PageAsync(h, Dana, "save", AdminSave("list_users", false, false, ""))).Get("status")));
        }

        [Fact]
        public async Task The_tool_catalog_is_served_by_the_api()
        {
            await using McpHost h = await McpHost.StartAsync();
            JsObject cat = await PageAsync(h, Dana, "mcpToolCatalog", new JsObject());
            Assert.Equal(115, ((JsArray)cat.Get("tools")!).Count);
            Assert.Equal(McpToolCatalog.Categories.Length, ((JsArray)cat.Get("categories")!).Count);
            JsValue first = ((JsArray)cat.Get("tools")!)[0];
            Assert.Equal("whoami", Js.AsString(Js.Get(first, "name")));
            Assert.False(((JsBoolean)Js.Get(first, "write")!).Value);
        }
    }
}
