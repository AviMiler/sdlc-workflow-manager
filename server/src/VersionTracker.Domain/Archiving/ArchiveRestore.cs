// Restoring an archived version to active (port of isArchiveEligible and the decision part of restoreVersion in js/model/archive.js): whether the status is old enough to be archived again at once, and the plan of a restore (needs a new status / the live name is taken / write the live copy and remove the archive one), with the live document it would write.
using System;
using System.Globalization;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Archiving
{
    /// <summary>What a restore would do: Status 'needs-status' | 'exists' | 'restore'; for 'restore' the live document, whether it has to be written (false = an identical live file is already there) and the live path.</summary>
    public sealed record RestorePlan(string Status, JsObject? Doc, bool Write, string Dest);

    /// <summary>Archive eligibility and the restore plan.</summary>
    public static class ArchiveRestore
    {
        private const double DayMs = 86400000;
        private const string RestoreNote = "שוחזר מהארכיון";
        private static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        private static readonly Regex DateOnly = new Regex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})\z", RegexOptions.CultureInvariant);
        private static readonly Regex DateTimeForm = new Regex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]{3}))?)?(Z|[+-][0-9]{2}:[0-9]{2})?\z", RegexOptions.CultureInvariant);

        /// <summary>
        /// Date.parse(v) in milliseconds for the values a status date holds: the strict ISO forms (a date alone is UTC; a time without an offset is local time in the zone), NaN for what V8 certainly rejects
        /// (nothing, null, an empty string), and null when the C# cannot be sure what V8 would give (any other string, a number, a day that overflows its month, a local time inside a clock change).
        /// </summary>
        public static double? ParseMs(JsValue? v, TimeZoneInfo zone)
        {
            if (v is null || v is JsNull) return double.NaN;
            if (v is not JsString str) return null;
            string s = str.Value;
            if (s.Length == 0) return double.NaN;
            Match d = DateOnly.Match(s);
            if (d.Success)
            {
                DateTime? day = Day(d.Groups[1].Value, d.Groups[2].Value, d.Groups[3].Value);
                return day is null ? null : (DateTime.SpecifyKind(day.Value, DateTimeKind.Utc) - Epoch).TotalMilliseconds;
            }
            Match m = DateTimeForm.Match(s);
            if (!m.Success) return null;
            DateTime? date = Day(m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value);
            int hour = Num(m.Groups[4].Value), minute = Num(m.Groups[5].Value), second = m.Groups[6].Success ? Num(m.Groups[6].Value) : 0;
            if (date is null || hour > 23 || minute > 59 || second > 59) return null;
            DateTime wall = date.Value.AddHours(hour).AddMinutes(minute).AddSeconds(second).AddMilliseconds(m.Groups[7].Success ? Num(m.Groups[7].Value) : 0);
            if (!m.Groups[8].Success)
            {
                if (zone.IsInvalidTime(wall) || zone.IsAmbiguousTime(wall)) return null;
                return (TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(wall, DateTimeKind.Unspecified), zone) - Epoch).TotalMilliseconds;
            }
            string zoneText = m.Groups[8].Value;
            TimeSpan offset = zoneText == "Z" ? TimeSpan.Zero : new TimeSpan(Num(zoneText.Substring(1, 2)), Num(zoneText.Substring(4, 2)), 0);
            if (offset.Hours > 23 || offset.Minutes > 59) return null;
            DateTime utc = zoneText.StartsWith("-", StringComparison.Ordinal) ? wall + offset : wall - offset;
            return (DateTime.SpecifyKind(utc, DateTimeKind.Utc) - Epoch).TotalMilliseconds;
        }

        /// <summary>
        /// isArchiveEligible: released or cancelled and the status changed more than `days` days before `now` (age from meta.status.at). True / false as in JS; null when a date is in a form the C# cannot be sure about
        /// (the caller must not assume either answer). A version without a status element is false.
        /// </summary>
        public static bool? IsArchiveEligible(JsValue? doc, string now, double days, TimeZoneInfo zone)
        {
            JsValue? status = Js.Get(Js.Get(doc, "meta"), "status");
            if (!Js.Truthy(status)) return false;
            if (VersionState.IsActiveStatus(Js.Get(status, "value"))) return false;
            double? nowMs = ParseMs(new JsString(now), zone);
            double? atMs = ParseMs(Js.Get(status, "at"), zone);
            if (nowMs is null || atMs is null) return null;
            if (double.IsNaN(nowMs.Value) || double.IsNaN(atMs.Value)) return false;
            return nowMs.Value - atMs.Value > days * DayMs;
        }

        /// <summary>The live path of an archive path: "versions/" + the file name.</summary>
        public static string LivePathOf(string archivePath) => "versions/" + archivePath.Substring(archivePath.LastIndexOf('/') + 1);

        /// <summary>
        /// The decision of restoreVersion for a readable archive copy. 'needs-status' when no status is given and the version would be archived again at once (an unsure date counts as eligible: asking is the safe side);
        /// else the live document = the archive copy without its component snapshot and, with a status, meta.status changed by `actor` with the note "שוחזר מהארכיון";
        /// 'exists' when the live path is taken by anything but an identical document (existingState = the read state of the live path: ok / missing / corrupt / newer / unreadable); else 'restore'.
        /// </summary>
        public static RestorePlan Plan(JsObject archived, string archivePath, string existingState, JsValue? existing, string now, double days, Actor actor, string? status, TimeZoneInfo zone)
        {
            string dest = LivePathOf(archivePath);
            if (string.IsNullOrEmpty(status) && IsArchiveEligible(archived, now, days, zone) != false) return new RestorePlan("needs-status", null, false, dest);
            JsValue? stripped = VersionComponents.WithoutSnapshot(archived);
            var doc = (JsObject)(stripped as JsObject ?? new JsObject());
            if (!string.IsNullOrEmpty(status))
            {
                doc = (JsObject)Js.DeepClone(doc)!;
                JsValue? meta = doc.Get("meta");
                if (meta is JsObject metaObj) metaObj.Set("status", ElementModel.ApplyChange(metaObj.Get("status")!, Js.Obj(("value", status)), actor, now, new JsString(RestoreNote)));
            }
            if (existingState != "missing" && !(existingState == "ok" && ElementModel.ContentEquals(existing, doc))) return new RestorePlan("exists", doc, false, dest);
            return new RestorePlan("restore", doc, existingState == "missing", dest);
        }

        private static DateTime? Day(string y, string mo, string d)
        {
            int year = Num(y), month = Num(mo), day = Num(d);
            if (year < 1 || month < 1 || month > 12 || day < 1 || day > DateTime.DaysInMonth(year, month)) return null;
            return new DateTime(year, month, day, 0, 0, 0, DateTimeKind.Unspecified);
        }

        private static int Num(string digits) => int.Parse(digits, NumberStyles.None, CultureInfo.InvariantCulture);
    }
}
