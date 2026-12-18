// The allow-list of what the web host may serve: tracker.html at the root, js/**/*.js, css/**/*.css, assets/*.png|*.ico. Exact (case-sensitive) names; dot segments, hidden names, ':' and '\' are refused. Everything else (data folders, server/, docs, any listing) is not served.
using System;
using System.Collections.Generic;

namespace VersionTracker.Web.AppFiles
{
    /// <summary>Decides whether a request path names one of the app's own files.</summary>
    public static class AppFileRules
    {
        /// <summary>The app's start page.</summary>
        public const string StartPage = "tracker.html";

        /// <summary>Top folder -> extensions allowed in it, and whether subfolders are allowed.</summary>
        private static readonly Dictionary<string, (string[] Extensions, bool Nested)> Folders = new Dictionary<string, (string[], bool)>(StringComparer.Ordinal)
        {
            ["js"] = (new[] { ".js" }, true),
            ["css"] = (new[] { ".css" }, true),
            ["assets"] = (new[] { ".png", ".ico" }, false)
        };

        /// <summary>
        /// True when <paramref name="path"/> ("/js/ui/app.js" or "js/ui/app.js", already URL-decoded) is an app file the host may serve.
        /// A folder path (trailing "/") is never allowed, so there is no directory listing.
        /// </summary>
        public static bool IsAllowed(string? path)
        {
            if (string.IsNullOrEmpty(path)) return false;
            string p = path[0] == '/' ? path.Substring(1) : path;
            if (p.Length == 0 || p.IndexOf('\\') >= 0 || p.IndexOf(':') >= 0 || p.IndexOf('\0') >= 0) return false;
            string[] parts = p.Split('/');
            foreach (string part in parts)
            {
                if (part.Length == 0 || part[0] == '.' || part.Trim() != part) return false;
            }
            if (parts.Length == 1) return string.Equals(parts[0], StartPage, StringComparison.Ordinal);
            if (!Folders.TryGetValue(parts[0], out var rule)) return false;
            if (!rule.Nested && parts.Length > 2) return false;
            string file = parts[parts.Length - 1];
            foreach (string ext in rule.Extensions)
            {
                if (file.Length > ext.Length && file.EndsWith(ext, StringComparison.Ordinal)) return true;
            }
            return false;
        }
    }
}
