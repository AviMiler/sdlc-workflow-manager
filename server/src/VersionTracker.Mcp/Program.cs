// Entry point: loads McpOptions (--User required), wires the API client, the identity gate and the tools, and serves MCP over stdio until stdin closes. Logs go to stderr; stdout is protocol only.
using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Hosting;
using VersionTracker.Mcp.Identity;
using VersionTracker.Mcp.Protocol;
using VersionTracker.Mcp.Tools.Restore;
using VersionTracker.Mcp.Tools;
using VersionTracker.Mcp.Tools.Components;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Settings;
using VersionTracker.Mcp.Tools.Templates;
using VersionTracker.Mcp.Tools.VersionComponentTools;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp
{
    /// <summary>The console host.</summary>
    public static class Program
    {
        /// <summary>The server version reported on initialize.</summary>
        public static string Version
        {
            get
            {
                Version? v = typeof(Program).Assembly.GetName().Version;
                return v is null ? "0.0.0" : v.Major + "." + v.Minor + "." + v.Build;
            }
        }

        /// <summary>Every tool in listing order (static list, docs/MCP_PLAN.md §14 ד).</summary>
        public static ToolSpec[] AllTools() => ReadTools.All().Concat(VersionTools.All()).Concat(TemplateCreateTools.All()).Concat(TemplateEditTools.All()).Concat(VersionCreateTools.All()).Concat(TeamTools.All()).Concat(PullTools.All()).Concat(FieldReadTools.All()).Concat(FieldValueTools.All()).Concat(ListRowTools.All()).Concat(DecisionTools.All()).Concat(LifecycleTools.All()).Concat(DetailsTools.All()).Concat(StructureReadTools.All()).Concat(StructureStageTools.All()).Concat(StructureFieldTools.All()).Concat(NotebookReadTools.All()).Concat(SideListTools.All()).Concat(SideListRowTools.All()).Concat(LinkedScreenTools.All())
            .Concat(ArchiveTools.All())
            .Concat(SystemTools.All()).Concat(TagTools.All()).Concat(PositionTools.All()).Concat(ParameterTools.All()) // stage 7: settings
            .Concat(ComponentLibraryTools.All()) // stage 6a: component library settings
            .Concat(VersionComponentSet.All()) // stage 6b: version components
            .Concat(Tools.Delete.DeleteTools.All()).ToArray();

        /// <summary>A uniform [0,1) random source for new ids.</summary>
        public static double SecureRandom()
        {
            Span<byte> b = stackalloc byte[8];
            RandomNumberGenerator.Fill(b);
            return (BitConverter.ToUInt64(b) >> 11) / (double)(1UL << 53);
        }

        /// <summary>Builds the dispatcher for options and an API (tests pass their own API).</summary>
        public static McpDispatcher BuildDispatcher(McpOptions options, IApi api, Action<string> log, Func<string>? now = null, Func<double>? rng = null)
        {
            var gate = new UserGate(api, options.User);
            var registry = new ToolRegistry(AllTools(), gate, api, now ?? (() => DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture)), rng ?? SecureRandom, log);
            return new McpDispatcher(registry, Version);
        }

        /// <summary>Runs the server.</summary>
        public static async Task<int> Main(string[] args)
        {
            TextWriter err = Console.Error;
            void Log(string line) { lock (err) err.WriteLine(line); }
            McpOptions options;
            try
            {
                options = McpOptions.Load(args, Environment.GetEnvironmentVariable);
            }
            catch (McpStartupException e)
            {
                Log("VersionTracker.Mcp: " + e.Message);
                return 2;
            }
            using var api = new ApiClient(options.ApiUrl, options.User);
            McpDispatcher dispatcher = BuildDispatcher(options, api, Log);
            Log("VersionTracker.Mcp " + Version + ": acting for " + options.User + " through " + options.ApiUrl);
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false, NewLine = "\n" };
            await StdioTransport.RunAsync(dispatcher, input, output, Log).ConfigureAwait(false);
            return 0;
        }
    }
}
