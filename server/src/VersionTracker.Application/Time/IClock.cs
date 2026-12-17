// Time source for element stamps: ISO-8601 UTC with milliseconds, exactly like JS new Date().toISOString().
using System;
using System.Globalization;

namespace VersionTracker.Application.Time
{
    /// <summary>Supplies the `at` timestamp of new and changed elements.</summary>
    public interface IClock
    {
        /// <summary>Now as "yyyy-MM-ddTHH:mm:ss.fffZ".</summary>
        string NowIso();
    }

    /// <summary>The wall clock.</summary>
    public sealed class SystemClock : IClock
    {
        /// <summary>Formats a UTC instant like JS toISOString.</summary>
        public static string Format(DateTime utc) => utc.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

        /// <inheritdoc />
        public string NowIso() => Format(DateTime.UtcNow);
    }
}
