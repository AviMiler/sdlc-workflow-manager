// Test host: the real API in-process on a free port over a temp folder (users: an active one with positions, a pending one; settings with positions qa, dev and a hidden ops) and an MCP dispatcher acting for a chosen user through a real ApiClient (fixed clock, seeded ids). Calls tools as an MCP client would (tools/call) and checks the text content mirrors structuredContent.
using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using VersionTracker.Api.Hosting;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Hosting;
using VersionTracker.Mcp.Protocol;
using Xunit;

namespace VersionTracker.Mcp.Tests
{
    /// <summary>A running API plus helpers.</summary>
    public sealed class McpHost : IAsyncDisposable
    {
        public static readonly Actor Dana = new Actor("usr_dana0001", "דנה כהן");
        public const string Pending = "usr_pend0001";
        public const string T0 = "2026-11-30T09:00:00.000Z";

        private WebApplication? app;
        private ApiClient? client;
        private int nextId;
        private int seed;
        private string actingUser = "usr_dana0001";

        public string Data { get; } = Path.Combine(Path.GetTempPath(), "vt-mcp-" + Guid.NewGuid().ToString("N"));

        public string BaseUrl { get; private set; } = "";

        public McpDispatcher Dispatcher { get; private set; } = null!;

        public static async Task<McpHost> StartAsync(string user = "usr_dana0001", int seed = 20261220)
        {
            var h = new McpHost();
            Directory.CreateDirectory(h.Data);
            h.app = await ServerHost.CreateAsync(new[] { "--DataFolder=" + h.Data, "--Port=0" });
            await h.app.StartAsync();
            h.BaseUrl = h.app.Urls.First();
            h.WriteFile("config/users.json", Js.Obj(("schemaVersion", 1), ("users", Js.Obj(
                (Dana.Id, ElementModel.NewElement(Js.Obj(("name", Dana.Name!), ("nationalId", "123456782"), ("roles", Js.StringArray(new[] { "qa" })), ("hidden", false)), Dana, T0)),
                (Pending, ElementModel.NewElement(Js.Obj(("name", "ממתין"), ("nationalId", "000000026"), ("roles", new JsArray()), ("hidden", false), ("status", "pending")), Dana, T0)),
                ("usr_gone0001", ElementModel.NewElement(Js.Obj(("name", "הוסר"), ("nationalId", "000000034"), ("roles", new JsArray()), ("hidden", true)), Dana, T0))))));
            h.WriteFile("config/settings.json", Js.Obj(("schemaVersion", 1),
                ("products", ElementModel.NewElement(Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "prd_aaaa0001"), ("name", "גבייה"), ("hidden", false)) }))), Dana, T0)),
                ("tags", ElementModel.NewElement(Js.Obj(("list", new JsArray())), Dana, T0)),
                ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "qa"), ("name", "QA")), Js.Obj(("id", "dev"), ("name", "פיתוח")), Js.Obj(("id", "ops"), ("name", "תפעול"), ("hidden", true)) }))), Dana, T0)),
                ("owners", Js.Obj(("prd_aaaa0001:usr_dana0001", ElementModel.NewElement(Js.Obj(("hidden", false)), Dana, T0)))),
                ("archiveAfterDays", 30), ("refreshSeconds", 30)));
            h.seed = seed;
            h.ActAs(user);
            return h;
        }

        /// <summary>Points the dispatcher at another user (a fresh client, same API).</summary>
        public void ActAs(string user, string? apiUrl = null)
        {
            actingUser = user;
            client?.Dispose();
            client = new ApiClient(apiUrl ?? BaseUrl, user);
            var seeded = new Random(seed); // fixed ids for the golden files
            Dispatcher = Program.BuildDispatcher(new McpOptions { ApiUrl = apiUrl ?? BaseUrl, User = user }, client, _ => { }, () => T0, seeded.NextDouble);
        }

        /// <summary>A new id seed for the same user (a world built with one seed would hand out the same ids again after ActAs).</summary>
        public void Reseed(int newSeed)
        {
            seed = newSeed;
            ActAs(actingUser);
        }

        /// <summary>Acts as another user through an API that runs beforeCall(method, body) before each call (a competing writer in the gap between a tool's read and its save).</summary>
        public void ActAsRacing(string user, Func<string, JsObject, Task> beforeCall)
        {
            client?.Dispose();
            client = new ApiClient(BaseUrl, user);
            var seeded = new Random(seed);
            Dispatcher = Program.BuildDispatcher(new McpOptions { ApiUrl = BaseUrl, User = user }, new RacingApi(client, beforeCall), _ => { }, () => T0, seeded.NextDouble);
        }

        /// <summary>A second writer with its own client and ids (does not disturb the dispatcher in use): runs tools/call as that user.</summary>
        public async Task<JsObject> AsAnotherAsync(string user, string tool, JsObject args, int idSeed)
        {
            using var other = new ApiClient(BaseUrl, user);
            var seeded = new Random(idSeed);
            McpDispatcher d = Program.BuildDispatcher(new McpOptions { ApiUrl = BaseUrl, User = user }, other, _ => { }, () => T0, seeded.NextDouble);
            JsObject? res = await d.HandleAsync(Js.Obj(("jsonrpc", "2.0"), ("id", ++nextId), ("method", "tools/call"), ("params", Js.Obj(("name", tool), ("arguments", args)))));
            return (JsObject)Js.Get(Js.Get(res, "result"), "structuredContent")!;
        }

        private sealed class RacingApi : IApi
        {
            private readonly IApi inner;
            private readonly Func<string, JsObject, Task> before;

            public RacingApi(IApi inner, Func<string, JsObject, Task> before)
            {
                this.inner = inner;
                this.before = before;
            }

            public string BaseUrl => inner.BaseUrl;

            public async Task<JsValue> CallAsync(string method, JsObject body)
            {
                await before(method, body);
                return await inner.CallAsync(method, body);
            }
        }

        public void WriteFile(string relative, JsValue doc)
        {
            string path = Path.Combine(Data, relative);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, JsonWriter.ToFileText(doc));
        }

        public string FileText(string relative) => File.ReadAllText(Path.Combine(Data, relative));

        public bool Exists(string relative) => File.Exists(Path.Combine(Data, relative));

        public JsObject ReadFile(string relative) => (JsObject)JsonReader.Parse(FileText(relative));

        /// <summary>tools/call; returns structuredContent and isError.</summary>
        public async Task<(JsObject Result, bool IsError)> CallAsync(string tool, JsObject? args = null)
        {
            JsObject msg = Js.Obj(("jsonrpc", "2.0"), ("id", ++nextId), ("method", "tools/call"), ("params", Js.Obj(("name", tool), ("arguments", args ?? new JsObject()))));
            JsObject? res = await Dispatcher.HandleAsync(msg);
            Assert.NotNull(res);
            JsValue? result = res!.Get("result");
            Assert.True(result is JsObject, "no result: " + JsonWriter.Stringify(res));
            var structured = (JsObject)Js.Get(result, "structuredContent")!;
            string text = Js.AsString(Js.Get(Js.Get(Js.Get(result, "content"), "0"), "text"))!;
            Assert.Equal(JsonWriter.Stringify(structured, 2), text);
            return (structured, Js.Truthy(Js.Get(result, "isError")));
        }

        /// <summary>tools/call that must succeed with the given status.</summary>
        public async Task<JsObject> OkAsync(string tool, JsObject? args = null, string status = "ok")
        {
            (JsObject r, bool isError) = await CallAsync(tool, args);
            Assert.True(Js.IsString(r.Get("status"), status), tool + " expected " + status + ", got " + JsonWriter.Stringify(r, 2));
            Assert.False(isError);
            return r;
        }

        /// <summary>tools/call that must fail with the given status.</summary>
        public async Task<JsObject> FailAsync(string tool, JsObject? args, string status)
        {
            (JsObject r, bool isError) = await CallAsync(tool, args);
            Assert.True(Js.IsString(r.Get("status"), status), tool + " expected " + status + ", got " + JsonWriter.Stringify(r, 2));
            Assert.True(isError);
            return r;
        }

        public async ValueTask DisposeAsync()
        {
            client?.Dispose();
            if (app is not null)
            {
                await app.StopAsync();
                await app.DisposeAsync();
            }
            if (Directory.Exists(Data)) Directory.Delete(Data, true);
        }
    }
}
