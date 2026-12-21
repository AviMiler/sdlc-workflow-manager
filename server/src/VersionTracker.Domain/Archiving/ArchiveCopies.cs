// The two copies of a version (live in versions/, archived in archive/<year>/) as the archive and restore rules compare them (port of archive.archivePathFor and sameVersion / equalExceptStatus in the former js/model/authorize.js): where the archive copy lives, and the comparisons that ignore the archive copy's component snapshot (and, for a restore, meta.status).
using System;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Archiving
{
    /// <summary>Archive copy location and comparisons.</summary>
    public static class ArchiveCopies
    {
        /// <summary>
        /// archivePathFor: "archive/&lt;year of meta.status.at in the host's time zone&gt;/&lt;file&gt;" ("archive/NaN/..." for an invalid date, like JS); null when the C# cannot be sure which
        /// year V8 would read from the value (see <see cref="JsDate"/>), so the caller treats the copy as not found (fail closed).
        /// </summary>
        public static string? ArchivePathFor(string file, JsValue? doc, TimeZoneInfo zone)
        {
            JsValue? at = Js.Get(Js.Get(Js.Get(doc, "meta"), "status"), "at");
            string? year = JsDate.FullYearText(at, zone);
            return year is null ? null : "archive/" + year + "/" + file;
        }

        /// <summary>sameVersion: the two version documents are identical, an archive copy's component snapshot aside.</summary>
        public static bool SameVersion(JsValue? a, JsValue? b) => ElementModel.ContentEquals(VersionComponents.WithoutSnapshot(a), VersionComponents.WithoutSnapshot(b));

        /// <summary>equalExceptStatus: identical except meta.status (the only thing a restore may change) and the archive copy's component snapshot.</summary>
        public static bool EqualExceptStatus(JsValue? archived, JsValue? doc)
        {
            static JsValue? Strip(JsValue? d)
            {
                JsValue? c = Js.DeepClone(VersionComponents.WithoutSnapshot(d));
                if (Js.Truthy(c) && Js.Get(c, "meta") is JsObject meta) meta.Remove("status");
                return c;
            }
            return ElementModel.ContentEquals(Strip(archived), Strip(doc));
        }
    }
}
