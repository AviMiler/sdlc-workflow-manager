// API support for the MCP server (docs/MCP_PLAN.md §4.5, §8): checkSave / checkCreate answer like save / createDocument without writing a byte, and a write sent with X-VT-Client: mcp gets one info log line.
using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Api.Tests
{
    public sealed class McpSupportTests
    {
        private static readonly Actor Dana = new Actor("usr_dana0001", "דנה כהן");
        private const string T0 = "2026-11-30T09:00:00.000Z";
        private const string TplPath = "templates/tpl_x0000001.json";

        private static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        private static JsObject Template() => Js.Obj(("schemaVersion", 3), ("id", "tpl_x0000001"), ("rev", 1),
            ("def", ElementModel.NewElement(Js.Obj(("name", "t"), ("description", ""), ("hidden", false)), Dana, T0)),
            ("rules", ElementModel.NewElement(Js.Obj(("releaseGate", "warn"), ("requireNoteOnOverride", true)), Dana, T0)), ("stages", new JsArray()));

        private static async Task<ServerFixture> StartAsync(Action<IServiceCollection>? services = null)
        {
            ServerFixture s = await ServerFixture.StartAsync(services);
            File.WriteAllText(Path.Combine(s.Data, "config", "users.json"), JsonWriter.ToFileText(Js.Obj(("schemaVersion", 1),
                ("users", Js.Obj((Dana.Id, ElementModel.NewElement(Js.Obj(("name", Dana.Name!), ("nationalId", "000000018"), ("roles", new JsArray()), ("hidden", false)), Dana, T0)))))));
            return s;
        }

        private static void EnforceWithNoRoles(ServerFixture s)
        {
            var perms = Js.Obj(("schemaVersion", 1), ("enforcement", "on"), ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray())), Dana, T0)), ("positionRoles", new JsObject()), ("memberships", new JsObject()));
            File.WriteAllText(Path.Combine(s.Data, "config", "permissions.json"), JsonWriter.ToFileText(perms));
        }

        private static JsObject NameEdit(double baseRev) => Js.Obj(("def", Js.Obj(("baseRev", baseRev), ("newContent", Js.Obj(("name", "חדש"), ("description", ""), ("hidden", false))), ("note", ""))));

        [Fact]
        public async Task CheckCreateAnswersWithoutCreating()
        {
            await using ServerFixture s = await StartAsync();
            var (st, res) = await s.PostAsync("checkCreate", Js.Obj(("path", TplPath), ("doc", Template())), Dana.Id);
            Assert.Equal(200, st);
            Assert.Equal("{\"status\":\"ok\"}", JsonWriter.Stringify(res));
            Assert.False(File.Exists(Path.Combine(s.Data, TplPath)));

            File.WriteAllText(Path.Combine(s.Data, TplPath), JsonWriter.ToFileText(Template()));
            (_, res) = await s.PostAsync("checkCreate", Js.Obj(("path", TplPath), ("doc", Template())), Dana.Id);
            Assert.Equal("exists", Js.AsString(At(res, "status")));

            var (st401, _) = await s.PostAsync("checkCreate", Js.Obj(("path", "templates/tpl_x0000002.json"), ("doc", Template())));
            Assert.Equal(401, st401);
        }

        [Fact]
        public async Task CheckWriteAnswersLikeWriteVerifiedWithoutWriting()
        {
            await using ServerFixture s = await StartAsync();
            var (st, res) = await s.PostAsync("checkWrite", Js.Obj(("path", TplPath), ("doc", Template())), Dana.Id);
            Assert.Equal(200, st);
            Assert.True(Js.Truthy(At(res, "ok")));
            Assert.False(File.Exists(Path.Combine(s.Data, TplPath)));

            EnforceWithNoRoles(s);
            (st, res) = await s.PostAsync("checkWrite", Js.Obj(("path", TplPath), ("doc", Template())), Dana.Id);
            Assert.Equal(200, st);
            Assert.False(Js.Truthy(At(res, "ok")));
            Assert.Equal("forbidden", Js.AsString(At(res, "status")));
            Assert.False(File.Exists(Path.Combine(s.Data, TplPath)));

            var (st401, _) = await s.PostAsync("checkWrite", Js.Obj(("path", TplPath), ("doc", Template())));
            Assert.Equal(401, st401);
        }

        [Fact]
        public async Task CheckSaveReturnsTheMergedDocumentAndLeavesTheFile()
        {
            await using ServerFixture s = await StartAsync();
            File.WriteAllText(Path.Combine(s.Data, TplPath), JsonWriter.ToFileText(Template()));
            byte[] before = File.ReadAllBytes(Path.Combine(s.Data, TplPath));

            var (st, res) = await s.PostAsync("checkSave", Js.Obj(("path", TplPath), ("dirty", NameEdit(1))), Dana.Id);
            Assert.Equal(200, st);
            Assert.Equal("ok", Js.AsString(At(res, "status")));
            Assert.Equal("חדש", Js.AsString(At(res, "doc", "def", "name")));
            Assert.Equal(2, Js.ToNumber(At(res, "doc", "def", "rev")));
            Assert.Equal("def", Js.AsString(At(res, "applied", "0", "path")));
            Assert.Equal(before, File.ReadAllBytes(Path.Combine(s.Data, TplPath)));

            (_, res) = await s.PostAsync("checkSave", Js.Obj(("path", TplPath), ("dirty", Js.Obj())), Dana.Id);
            Assert.Equal("ok", Js.AsString(At(res, "status")));

            (_, res) = await s.PostAsync("checkSave", Js.Obj(("path", "templates/tpl_none0001.json"), ("dirty", NameEdit(1))), Dana.Id);
            Assert.Equal("missing", Js.AsString(At(res, "status")));
        }

        [Fact]
        public async Task CheckSaveReportsConflictsLikeSave()
        {
            await using ServerFixture s = await StartAsync();
            File.WriteAllText(Path.Combine(s.Data, TplPath), JsonWriter.ToFileText(Template()));
            var (_, saved) = await s.PostAsync("save", Js.Obj(("path", TplPath), ("dirty", NameEdit(1))), Dana.Id);
            Assert.Equal("saved", Js.AsString(At(saved, "status")));
            JsObject other = Js.Obj(("def", Js.Obj(("baseRev", 1), ("newContent", Js.Obj(("name", "אחר"), ("description", ""), ("hidden", false))), ("note", ""))));
            byte[] before = File.ReadAllBytes(Path.Combine(s.Data, TplPath));
            var (_, res) = await s.PostAsync("checkSave", Js.Obj(("path", TplPath), ("dirty", other)), Dana.Id);
            Assert.Equal("conflicts", Js.AsString(At(res, "status")));
            Assert.Equal("def", Js.AsString(At(res, "conflicts", "0", "path")));
            Assert.Equal(before, File.ReadAllBytes(Path.Combine(s.Data, TplPath)));
        }

        [Fact]
        public async Task ChecksAskTheAuthorizer()
        {
            await using ServerFixture s = await StartAsync();
            File.WriteAllText(Path.Combine(s.Data, TplPath), JsonWriter.ToFileText(Template()));
            EnforceWithNoRoles(s);
            var (_, created) = await s.PostAsync("checkCreate", Js.Obj(("path", "templates/tpl_x0000002.json"), ("doc", Template())), Dana.Id);
            Assert.Equal("forbidden", Js.AsString(At(created, "status")));
            Assert.Equal("Permission denied: templates/tpl_x0000002.json (needs template.create)", Js.AsString(At(created, "error")));
            var (_, saved) = await s.PostAsync("checkSave", Js.Obj(("path", TplPath), ("dirty", NameEdit(1))), Dana.Id);
            Assert.Equal("forbidden", Js.AsString(At(saved, "status")));
        }

        [Fact]
        public async Task McpWritesGetOneInfoLine()
        {
            var sink = new CapturingProvider();
            await using ServerFixture s = await StartAsync(services => services.AddSingleton<ILoggerProvider>(sink));
            await s.PostAsync("createDocument", Js.Obj(("path", TplPath), ("doc", Template())), Dana.Id, client: "mcp");
            await s.PostAsync("save", Js.Obj(("path", TplPath), ("dirty", NameEdit(1))), Dana.Id); // from the page: no line
            await s.PostAsync("readJson", Js.Obj(("path", TplPath)), client: "mcp"); // a read: no line
            await s.PostAsync("checkSave", Js.Obj(("path", TplPath), ("dirty", NameEdit(2))), Dana.Id, client: "mcp"); // a dry run: no line
            await s.PostAsync("save", Js.Obj(("path", TplPath), ("dirty", NameEdit(2))), null, client: "mcp"); // refused: a line with the error
            List<string> lines = sink.Lines.FindAll(l => l.StartsWith("mcp write:", StringComparison.Ordinal));
            Assert.Equal(new[]
            {
                "mcp write: user=usr_dana0001 method=createDocument path=templates/tpl_x0000001.json outcome=created",
                "mcp write: user=- method=save path=templates/tpl_x0000001.json outcome=error 401"
            }, lines);
        }

        private sealed class CapturingProvider : ILoggerProvider
        {
            public List<string> Lines { get; } = new List<string>();

            public ILogger CreateLogger(string categoryName) => new Capturing(this);

            public void Dispose() { }

            private sealed class Capturing : ILogger
            {
                private readonly CapturingProvider owner;

                public Capturing(CapturingProvider owner) { this.owner = owner; }

                public IDisposable BeginScope<TState>(TState state) => new Nothing();

                public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Information;

                public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
                {
                    if (!IsEnabled(logLevel)) return;
                    lock (owner.Lines) owner.Lines.Add(formatter(state, exception));
                }
            }

            private sealed class Nothing : IDisposable
            {
                public void Dispose() { }
            }
        }
    }
}
