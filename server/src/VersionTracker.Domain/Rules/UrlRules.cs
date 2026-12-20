// The http/https guard for a user-supplied link (port of isWebUrl in js/core/urls.js): only an absolute web address with a host and no user name or password is shown as a clickable link; anything else (a drive path, javascript:, relative) is plain text.
using System;
using System.Text.RegularExpressions;

namespace VersionTracker.Domain.Rules
{
    /// <summary>Same answer as VT.urls.isWebUrl for the strings an agent or a form sends.</summary>
    public static class UrlRules
    {
        private static readonly Regex Shape = new Regex(@"^https?://[^\s]+\z", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
        private static readonly Regex Authority = new Regex(@"^https?://([^/?#]*)", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

        /// <summary>isWebUrl: true only for an absolute http: or https: URL with a host and no credentials (surrounding spaces are ignored).</summary>
        public static bool IsWebUrl(string u)
        {
            string t = VersionTracker.Domain.Json.Js.Trim(u);
            if (!Shape.IsMatch(t)) return false;
            if (Authority.Match(t).Groups[1].Value.IndexOf('@') != -1) return false;
            if (!Uri.TryCreate(t, UriKind.Absolute, out Uri? parsed)) return false;
            return (parsed.Scheme == Uri.UriSchemeHttp || parsed.Scheme == Uri.UriSchemeHttps) && parsed.Host.Length > 0 && parsed.UserInfo.Length == 0;
        }
    }
}
