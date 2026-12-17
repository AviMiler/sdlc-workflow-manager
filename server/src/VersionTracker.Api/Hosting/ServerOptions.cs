// Server settings: data folder (required, no default), port (5080), bind address (127.0.0.1), CORS allow-list (empty). Sources, lowest first: appsettings.json section "VersionTracker", VT_<Key> environment variables, --<Key>=value command line.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using Microsoft.Extensions.Configuration;

namespace VersionTracker.Api.Hosting
{
    /// <summary>Thrown when the server must not start (bad settings or a failed folder bootstrap).</summary>
    public sealed class ServerStartupException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public ServerStartupException(string message) : base(message) { }
    }

    /// <summary>The server settings.</summary>
    public sealed class ServerOptions
    {
        /// <summary>appsettings.json section name.</summary>
        public const string Section = "VersionTracker";

        /// <summary>Default port.</summary>
        public const int DefaultPort = 5080;

        /// <summary>The data folder (the folder holding config/, versions/, ...). Required.</summary>
        public string? DataFolder { get; init; }

        /// <summary>TCP port (0 = any free port).</summary>
        public int Port { get; init; } = DefaultPort;

        /// <summary>IP address to listen on.</summary>
        public string BindAddress { get; init; } = "127.0.0.1";

        /// <summary>Origins allowed to call the API from a browser page (CORS). Empty = no cross-origin access.</summary>
        public IReadOnlyList<string> AllowedOrigins { get; init; } = Array.Empty<string>();

        /// <summary>Reads the settings from appsettings ("VersionTracker" section), then VT_&lt;Key&gt; environment variables, then --&lt;Key&gt;=value arguments.</summary>
        public static ServerOptions Load(IConfiguration appConfig, string[] args)
        {
            IConfiguration overrides = new ConfigurationBuilder().AddEnvironmentVariables("VT_").AddCommandLine(args).Build();
            IConfigurationSection section = appConfig.GetSection(Section);
            string? Pick(string key) => NonEmpty(overrides[key]) ?? NonEmpty(section[key]);

            string? portText = Pick("Port");
            int port = DefaultPort;
            if (portText is not null && (!int.TryParse(portText, out port) || port < 0 || port > 65535)) throw new ServerStartupException("Port must be a number from 0 to 65535, got '" + portText + "'");

            IReadOnlyList<string> origins = Origins(overrides.GetSection("AllowedOrigins"));
            if (origins.Count == 0) origins = Origins(section.GetSection("AllowedOrigins"));

            return new ServerOptions { DataFolder = Pick("DataFolder"), Port = port, BindAddress = Pick("BindAddress") ?? "127.0.0.1", AllowedOrigins = origins };
        }

        private static string? NonEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

        private static IReadOnlyList<string> Origins(IConfigurationSection s)
        {
            IEnumerable<string?> raw = NonEmpty(s.Value) is string joined ? joined.Split(';', ',') : s.GetChildren().Select(c => c.Value);
            return raw.Select(NonEmpty).Where(o => o is not null).Select(o => o!).ToList();
        }

        /// <summary>Refuses to start without an existing data folder or with a bad bind address.</summary>
        public void Validate()
        {
            if (DataFolder is null) throw new ServerStartupException("No data folder configured. Set VersionTracker:DataFolder in appsettings.json, VT_DataFolder, or --DataFolder=<path>.");
            if (!Directory.Exists(DataFolder)) throw new ServerStartupException("The data folder does not exist: " + Path.GetFullPath(DataFolder));
            if (!IPAddress.TryParse(BindAddress, out _)) throw new ServerStartupException("BindAddress must be an IP address, got '" + BindAddress + "'");
        }
    }
}
