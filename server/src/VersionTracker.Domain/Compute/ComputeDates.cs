// Calendar-date helpers of compute.js: todayStr (the local "YYYY-MM-DD" of a moment, in the host time zone like `new Date(now)` in the page), addDays and dayDiff (pure calendar arithmetic, never shifted by daylight saving).
using System;
using System.Globalization;

namespace VersionTracker.Domain.Compute
{
    /// <summary>Same behaviour as compute.todayStr / addDays / dayDiff for ISO inputs.</summary>
    public static class ComputeDates
    {
        /// <summary>todayStr: the local calendar date of an ISO moment ("2026-12-20T09:00:00.000Z"; a bare "YYYY-MM-DD" is UTC midnight, as in JS) in the zone (default: the host's).</summary>
        public static string TodayStr(string now, TimeZoneInfo? zone = null)
        {
            DateTimeOffset at = ParseMoment(now);
            DateTime local = TimeZoneInfo.ConvertTime(at, zone ?? TimeZoneInfo.Local).DateTime;
            return local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        /// <summary>An ISO moment: with Z or an offset as written; a date alone as UTC midnight; a date-time without a zone as local time (the JS rules).</summary>
        public static DateTimeOffset ParseMoment(string now)
        {
            if (now.Length == 10 && DateTime.TryParseExact(now, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out DateTime day))
                return new DateTimeOffset(day, TimeSpan.Zero);
            bool zoned = now.EndsWith("Z", StringComparison.Ordinal) || (now.Length > 19 && (now[now.Length - 6] == '+' || now[now.Length - 6] == '-'));
            DateTimeStyles styles = zoned ? DateTimeStyles.AdjustToUniversal : DateTimeStyles.AssumeLocal;
            if (DateTimeOffset.TryParse(now, CultureInfo.InvariantCulture, styles, out DateTimeOffset at)) return at;
            throw new ArgumentException("Not an ISO date: " + now, nameof(now));
        }

        /// <summary>addDays: "YYYY-MM-DD" plus days (may be negative).</summary>
        public static string AddDays(string dateStr, int days)
        {
            string[] p = dateStr.Split('-');
            var d = new DateTime(int.Parse(p[0], CultureInfo.InvariantCulture), 1, 1, 0, 0, 0, DateTimeKind.Utc)
                .AddMonths(int.Parse(p[1], CultureInfo.InvariantCulture) - 1).AddDays(int.Parse(p[2], CultureInfo.InvariantCulture) - 1 + days);
            return d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        /// <summary>dayDiff: whole calendar days from b to a (negative when a is earlier).</summary>
        public static int DayDiff(string a, string b)
        {
            DateTime Utc(string s) => new DateTime(int.Parse(s.Substring(0, 4), CultureInfo.InvariantCulture), 1, 1, 0, 0, 0, DateTimeKind.Utc)
                .AddMonths(int.Parse(s.Substring(5, 2), CultureInfo.InvariantCulture) - 1).AddDays(int.Parse(s.Substring(8, 2), CultureInfo.InvariantCulture) - 1);
            return (int)Math.Round((Utc(a) - Utc(b)).TotalDays);
        }
    }
}
