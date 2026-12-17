// Path guard for the data folder (docs/SERVER_PLAN.md §4): only config/ versions/ templates/ archive/ components/, files must be .json, no "..", and nothing Windows would reinterpret (backslash, colon, device names, trailing dot or space).
using System;
using System.Linq;
using VersionTracker.Application.Storage;

namespace VersionTracker.Infrastructure.Files
{
    /// <summary>Validates "/"-separated data paths before they reach the disk. Throws <see cref="InvalidDocumentPathException"/>.</summary>
    public static class PathGuard
    {
        /// <summary>The only top-level folders a client may touch.</summary>
        public static readonly string[] Roots = { "config", "versions", "templates", "archive", "components" };

        private const int MaxLength = 400;
        private static readonly char[] Forbidden = { '\\', ':', '*', '?', '"', '<', '>', '|' };
        private static readonly string[] DeviceNames =
        {
            "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
            "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"
        };

        /// <summary>A document path: under a root, at least one folder deep, ending in .json. Returns the segments.</summary>
        public static string[] CheckFile(string path)
        {
            string[] segs = CheckSegments(path);
            if (segs.Length < 2) throw Bad(path, "a document must be inside one of the data folders");
            if (!segs[segs.Length - 1].EndsWith(".json", StringComparison.OrdinalIgnoreCase)) throw Bad(path, "only .json documents are allowed");
            return segs;
        }

        /// <summary>A folder path (or any path for exists): one of the roots or something inside it. Returns the segments.</summary>
        public static string[] CheckFolder(string path) => CheckSegments(path);

        private static string[] CheckSegments(string path)
        {
            if (string.IsNullOrEmpty(path)) throw Bad(path ?? "", "empty path");
            if (path.Length > MaxLength) throw Bad(path, "path too long");
            if (path.Any(c => c < 0x20 || c == 0x7f || Array.IndexOf(Forbidden, c) != -1)) throw Bad(path, "forbidden character");
            string[] segs = path.Split('/');
            foreach (string s in segs)
            {
                if (s.Length == 0) throw Bad(path, "empty path segment");
                if (s == "." || s == "..") throw Bad(path, "relative segment");
                if (s.EndsWith(".", StringComparison.Ordinal) || s.EndsWith(" ", StringComparison.Ordinal) || s.StartsWith(" ", StringComparison.Ordinal)) throw Bad(path, "segment with a leading space or trailing dot/space");
                string stem = s.Split('.')[0].TrimEnd(' ');
                if (DeviceNames.Contains(stem, StringComparer.OrdinalIgnoreCase)) throw Bad(path, "reserved device name");
            }
            if (!Roots.Contains(segs[0], StringComparer.Ordinal)) throw Bad(path, "outside the data folders (" + string.Join(", ", Roots) + ")");
            return segs;
        }

        private static InvalidDocumentPathException Bad(string path, string why) => new InvalidDocumentPathException("Invalid path '" + path + "': " + why);
    }
}
