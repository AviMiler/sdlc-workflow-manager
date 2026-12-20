// MCP server settings: ApiUrl (default http://127.0.0.1:5080) and User (required, a user id). Sources, lowest first: VTMCP_<Key> environment variables, --<Key>=value command-line arguments.
using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace VersionTracker.Mcp.Hosting
{
    /// <summary>Thrown when the process must not start (bad settings).</summary>
    public sealed class McpStartupException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public McpStartupException(string message) : base(message) { }
    }

    /// <summary>The MCP server settings.</summary>
    public sealed class McpOptions
    {
        /// <summary>The API address used when none is configured.</summary>
        public const string DefaultApiUrl = "http://127.0.0.1:5080";

        private static readonly Regex UserIdPattern = new Regex("^[a-z0-9_]{1,64}$", RegexOptions.CultureInvariant);

        /// <summary>The API base address (no trailing slash).</summary>
        public string ApiUrl { get; init; } = DefaultApiUrl;

        /// <summary>The user the server acts for (sent as X-VT-User).</summary>
        public string User { get; init; } = "";

        /// <summary>Reads VTMCP_&lt;Key&gt; variables, then --&lt;Key&gt;=value (or --Key value) arguments; validates the result.</summary>
        public static McpOptions Load(string[] args, Func<string, string?> env)
        {
            var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (string key in new[] { "ApiUrl", "User" })
            {
                string? v = env("VTMCP_" + key);
                if (!string.IsNullOrWhiteSpace(v)) values[key] = v.Trim();
            }
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (!a.StartsWith("--", StringComparison.Ordinal)) throw new McpStartupException("Unexpected argument '" + a + "'. Use --ApiUrl=<url> and --User=<user id>.");
                string body = a.Substring(2);
                int eq = body.IndexOf('=');
                string key = eq >= 0 ? body.Substring(0, eq) : body;
                string? value = eq >= 0 ? body.Substring(eq + 1) : (i + 1 < args.Length ? args[++i] : null);
                if (!key.Equals("ApiUrl", StringComparison.OrdinalIgnoreCase) && !key.Equals("User", StringComparison.OrdinalIgnoreCase)) throw new McpStartupException("Unknown setting '" + key + "'. Known: ApiUrl, User.");
                if (string.IsNullOrWhiteSpace(value)) throw new McpStartupException("Setting '" + key + "' needs a value.");
                values[key] = value.Trim();
            }
            var o = new McpOptions
            {
                ApiUrl = (values.TryGetValue("ApiUrl", out string? url) ? url : DefaultApiUrl).TrimEnd('/'),
                User = values.TryGetValue("User", out string? user) ? user : ""
            };
            o.Validate();
            return o;
        }

        /// <summary>Refuses a missing or malformed user id and a non-http(s) API address.</summary>
        public void Validate()
        {
            if (User.Length == 0) throw new McpStartupException("No user configured. Pass --User=<user id> (or set VTMCP_User): the MCP server acts for that user.");
            if (!UserIdPattern.IsMatch(User)) throw new McpStartupException("Invalid user id '" + User + "': expected ^[a-z0-9_]{1,64}$.");
            if (!Uri.TryCreate(ApiUrl, UriKind.Absolute, out Uri? u) || (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps)) throw new McpStartupException("ApiUrl must be an http(s) address, got '" + ApiUrl + "'.");
        }
    }
}
