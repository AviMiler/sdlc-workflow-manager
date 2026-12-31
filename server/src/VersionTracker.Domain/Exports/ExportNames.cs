// Names of the completion export (SPEC §5.9): <year>/<MM of the release>/<system> - <version>/<system>_<version>.csv|.pdf, read from the saved version and settings; and what counts as a folder path in the settings.
using System;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Exports
{
    /// <summary>Where one version's export files go under an export folder.</summary>
    public sealed record ExportTarget(string Year, string Month, string Folder, string FileBase);

    /// <summary>Pure naming rules of the completion export.</summary>
    public static class ExportNames
    {
        private const RegexOptions Opt = RegexOptions.CultureInvariant;
        private const int MaxPath = 400;
        private static readonly Regex Illegal = new Regex(@"[\\/:*?""<>|\x00-\x1f]", Opt);
        private static readonly Regex IllegalOrSpace = new Regex(@"[\\/:*?""<>|\s\x00-\x1f]", Opt); // as csvFileName in js/model/versionEdit.js
        private static readonly Regex DrivePath = new Regex(@"^[A-Za-z]:[\\/]", Opt);
        private static readonly Regex SharePath = new Regex(@"^\\\\[^\\/.?][^\\/]*[\\/][^\\/]+", Opt);
        private static readonly Regex BadPathChar = new Regex(@"[*?""<>|\x00-\x1f]", Opt);

        /// <summary>True for a full Windows folder path: "M:\exports" or "\\server\share"; never a relative or device path.</summary>
        public static bool IsFolderPath(string text)
        {
            if (text.Length > MaxPath || BadPathChar.IsMatch(text)) return false;
            if (!DrivePath.IsMatch(text) && !SharePath.IsMatch(text)) return false;
            return text.IndexOf(':', 2) < 0 && !text.Split('\\', '/').Any(p => p == "." || p == "..");
        }

        /// <summary>A folder name Windows keeps as it is: illegal characters and trailing dots become "_".</summary>
        private static string FolderName(string text)
        {
            string clean = Illegal.Replace(text, "_").Trim();
            string body = clean.TrimEnd('.', ' ');
            return body + new string('_', clean.Length - body.Length);
        }

        /// <summary>The value at a key path; null when any step is missing.</summary>
        private static JsValue? At(JsValue? value, params string[] keys)
        {
            foreach (string k in keys) value = (value as JsObject)?.Get(k);
            return value;
        }

        private static string MetaText(JsObject doc, string key) => Js.AsString(At(doc, "meta", key, "value")) ?? "";

        /// <summary>The system's name in the settings (hidden ones too), or its id when it is no longer there.</summary>
        private static string SystemName(JsValue? settings, string productId)
        {
            JsValue? hit = (At(settings, "products", "list") as JsArray)?.Items.FirstOrDefault(p => Js.IsString(At(p, "id"), productId));
            return At(hit, "name") is JsString name && name.Value.Trim().Length > 0 ? name.Value : productId;
        }

        /// <summary>The target of a released version; null when it is not released or its release time cannot be read. The month is the local month of the release (meta.status.at).</summary>
        public static ExportTarget? TargetOf(JsObject doc, JsValue? settings, TimeZoneInfo zone)
        {
            JsValue? status = At(doc, "meta", "status");
            if (!Js.IsString(At(status, "value"), "released") || At(status, "at") is not JsString at) return null;
            if (!DateTimeOffset.TryParse(at.Value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out DateTimeOffset when)) return null;
            DateTimeOffset local = TimeZoneInfo.ConvertTime(when, zone);
            string system = SystemName(settings, MetaText(doc, "productId")), version = MetaText(doc, "versionNumber");
            return new ExportTarget(local.Year.ToString("0000", CultureInfo.InvariantCulture), local.Month.ToString("00", CultureInfo.InvariantCulture),
                FolderName(system.Trim() + " - " + version.Trim()), IllegalOrSpace.Replace(system, "_") + "_" + IllegalOrSpace.Replace(version, "_"));
        }
    }
}
