// Web host settings: app folder (required, must hold tracker.html), port (5081), bind address (127.0.0.1), API address handed to the page (http://127.0.0.1:5080). Sources, lowest first: appsettings.json section "VersionTrackerWeb", VTWEB_<Key> environment variables, --<Key>=value command line.
using System;
using System.IO;
using System.Net;
using Microsoft.Extensions.Configuration;
using VersionTracker.Web.AppFiles;

namespace VersionTracker.Web.Hosting
{
    /// <summary>Thrown when the web host must not start (bad settings).</summary>
    public sealed class WebStartupException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public WebStartupException(string message) : base(message) { }
    }

    /// <summary>The web host settings.</summary>
    public sealed class WebOptions
    {
        /// <summary>appsettings.json section name.</summary>
        public const string Section = "VersionTrackerWeb";

        /// <summary>Default port.</summary>
        public const int DefaultPort = 5081;

        /// <summary>Default API address (the API's default port on loopback).</summary>
        public const string DefaultApiUrl = "http://127.0.0.1:5080";

        /// <summary>The folder holding tracker.html, js/, css/, assets/. Required.</summary>
        public string? AppFolder { get; init; }

        /// <summary>TCP port (0 = any free port).</summary>
        public int Port { get; init; } = DefaultPort;

        /// <summary>IP address to listen on.</summary>
        public string BindAddress { get; init; } = "127.0.0.1";

        /// <summary>The API base address the page calls (served to it in /vt-server.json).</summary>
        public string ApiUrl { get; init; } = DefaultApiUrl;

        /// <summary>Reads the settings from appsettings ("VersionTrackerWeb" section), then VTWEB_&lt;Key&gt; environment variables, then --&lt;Key&gt;=value arguments.</summary>
        public static WebOptions Load(IConfiguration appConfig, string[] args)
        {
            IConfiguration overrides = new ConfigurationBuilder().AddEnvironmentVariables("VTWEB_").AddCommandLine(args).Build();
            IConfigurationSection section = appConfig.GetSection(Section);
            string? Pick(string key) => NonEmpty(overrides[key]) ?? NonEmpty(section[key]);

            string? portText = Pick("Port");
            int port = DefaultPort;
            if (portText is not null && (!int.TryParse(portText, out port) || port < 0 || port > 65535)) throw new WebStartupException("Port must be a number from 0 to 65535, got '" + portText + "'");

            return new WebOptions { AppFolder = Pick("AppFolder"), Port = port, BindAddress = Pick("BindAddress") ?? "127.0.0.1", ApiUrl = (Pick("ApiUrl") ?? DefaultApiUrl).TrimEnd('/') };
        }

        private static string? NonEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

        /// <summary>Refuses to start without an app folder holding tracker.html, with a bad bind address or a bad API address.</summary>
        public void Validate()
        {
            if (AppFolder is null) throw new WebStartupException("No app folder configured. Set VersionTrackerWeb:AppFolder in appsettings.json, VTWEB_AppFolder, or --AppFolder=<path> (the folder holding tracker.html).");
            if (!File.Exists(Path.Combine(AppFolder, AppFileRules.StartPage))) throw new WebStartupException("The app folder has no " + AppFileRules.StartPage + ": " + Path.GetFullPath(AppFolder));
            if (!IPAddress.TryParse(BindAddress, out _)) throw new WebStartupException("BindAddress must be an IP address, got '" + BindAddress + "'");
            if (!Uri.TryCreate(ApiUrl, UriKind.Absolute, out Uri? api) || (api.Scheme != Uri.UriSchemeHttp && api.Scheme != Uri.UriSchemeHttps) || api.AbsolutePath != "/" || api.Query.Length > 0)
                throw new WebStartupException("ApiUrl must be an http(s) address without a path, got '" + ApiUrl + "'");
        }
    }
}
