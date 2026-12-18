// `new Date(v).getFullYear()` for the values a version's meta.status.at can hold, where .NET is known to agree with V8: ISO strings in the strict toISOString-like form, numbers, null and booleans; any other value (V8's lenient legacy date parser, day overflow, 24:00) is reported as uncertain so the caller can fail closed.
using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace VersionTracker.Domain.Json
{
    /// <summary>The JS Date semantics the archive path needs.</summary>
    public static class JsDate
    {
        private const double MaxTime = 8.64e15;
        private static readonly Regex DateOnly = new Regex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})\z", RegexOptions.CultureInvariant);
        private static readonly Regex DateTimeForm = new Regex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]{3}))?)?(Z|[+-][0-9]{2}:[0-9]{2})?\z", RegexOptions.CultureInvariant);

        /// <summary>
        /// String(new Date(v).getFullYear()) in the given time zone (JS uses the host's): a year such as "2026", "NaN" for an invalid date, or null when the C# cannot be sure what V8 would give.
        /// </summary>
        public static string? FullYearText(JsValue? v, TimeZoneInfo zone)
        {
            switch (v)
            {
                case null: return "NaN";
                case JsNull _: return LocalYear(0, zone);
                case JsBoolean b: return LocalYear(b.Value ? 1 : 0, zone);
                case JsNumber n: return LocalYear(n.Value, zone);
                case JsString s: return YearOfString(s.Value, zone);
                default: return null;
            }
        }

        private static string? LocalYear(double ms, TimeZoneInfo zone)
        {
            if (double.IsNaN(ms) || double.IsInfinity(ms) || Math.Abs(ms) > MaxTime) return "NaN";
            double t = Math.Truncate(ms);
            DateTime epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            double minMs = (DateTime.MinValue.AddDays(2) - epoch).TotalMilliseconds, maxMs = (DateTime.MaxValue.AddDays(-2) - epoch).TotalMilliseconds;
            if (t < minMs || t > maxMs) return null;
            DateTime local = TimeZoneInfo.ConvertTimeFromUtc(epoch.AddMilliseconds(t), zone);
            return local.Year.ToString(CultureInfo.InvariantCulture);
        }

        private static string? YearOfString(string s, TimeZoneInfo zone)
        {
            Match d = DateOnly.Match(s);
            if (d.Success)
            {
                DateTime? day = Day(d.Groups[1].Value, d.Groups[2].Value, d.Groups[3].Value);
                return day is null ? null : LocalYear((DateTime.SpecifyKind(day.Value, DateTimeKind.Utc) - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds, zone);
            }
            Match m = DateTimeForm.Match(s);
            if (!m.Success) return null;
            DateTime? date = Day(m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value);
            int hour = Num(m.Groups[4].Value), minute = Num(m.Groups[5].Value), second = m.Groups[6].Success ? Num(m.Groups[6].Value) : 0;
            if (date is null || hour > 23 || minute > 59 || second > 59) return null;
            if (!m.Groups[8].Success) return date.Value.Year.ToString(CultureInfo.InvariantCulture); // local wall time: its local year is the one written
            DateTime wall = date.Value.AddHours(hour).AddMinutes(minute).AddSeconds(second).AddMilliseconds(m.Groups[7].Success ? Num(m.Groups[7].Value) : 0);
            string zoneText = m.Groups[8].Value;
            TimeSpan offset = zoneText == "Z" ? TimeSpan.Zero : new TimeSpan(Num(zoneText.Substring(1, 2)), Num(zoneText.Substring(4, 2)), 0);
            if (offset.Hours > 23 || offset.Minutes > 59) return null;
            DateTime utc = zoneText.StartsWith("-", StringComparison.Ordinal) ? wall + offset : wall - offset;
            return LocalYear((DateTime.SpecifyKind(utc, DateTimeKind.Utc) - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds, zone);
        }

        /// <summary>The calendar day, or null for a month outside 1-12 or a day outside the month (V8 rolls some of those over: not modelled).</summary>
        private static DateTime? Day(string y, string mo, string d)
        {
            int year = Num(y), month = Num(mo), day = Num(d);
            if (year < 1 || month < 1 || month > 12 || day < 1 || day > DateTime.DaysInMonth(year, month)) return null;
            return new DateTime(year, month, day, 0, 0, 0, DateTimeKind.Unspecified);
        }

        private static int Num(string digits) => int.Parse(digits, NumberStyles.None, CultureInfo.InvariantCulture);
    }
}
