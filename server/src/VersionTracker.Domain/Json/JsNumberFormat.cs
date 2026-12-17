// JavaScript Number::toString for doubles (shortest round-trip digits, exponent form outside 1e-7..1e21), used by JsonWriter and Js.ToJsString.
using System;
using System.Globalization;

namespace VersionTracker.Domain.Json
{
    /// <summary>Formats a double the way JavaScript's String(number) does.</summary>
    public static class JsNumberFormat
    {
        /// <summary>String(value) in JavaScript.</summary>
        public static string ToJsString(double value)
        {
            if (double.IsNaN(value)) return "NaN";
            if (value == 0) return "0"; // also -0
            if (double.IsPositiveInfinity(value)) return "Infinity";
            if (double.IsNegativeInfinity(value)) return "-Infinity";
            if (value < 0) return "-" + ToJsString(-value);

            // .NET Core 3.0+ "R" gives the shortest digit string that round-trips (the same digits ECMAScript requires).
            string r = value.ToString("R", CultureInfo.InvariantCulture);
            int ePos = r.IndexOfAny(new[] { 'E', 'e' });
            string mantissa = ePos >= 0 ? r.Substring(0, ePos) : r;
            int exp10 = ePos >= 0 ? int.Parse(r.Substring(ePos + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture) : 0;
            int dot = mantissa.IndexOf('.');
            string intPart = dot >= 0 ? mantissa.Substring(0, dot) : mantissa;
            string fracPart = dot >= 0 ? mantissa.Substring(dot + 1) : "";
            string digits = intPart + fracPart;
            int pointPos = intPart.Length + exp10; // decimal point position relative to the start of digits

            int lead = 0;
            while (lead < digits.Length - 1 && digits[lead] == '0') lead++;
            digits = digits.Substring(lead);
            pointPos -= lead;
            digits = digits.TrimEnd('0');
            if (digits.Length == 0) return "0";

            int k = digits.Length;
            int n = pointPos; // value = 0.digits * 10^n, i.e. digits * 10^(n-k)
            if (k <= n && n <= 21) return digits + new string('0', n - k);
            if (0 < n && n <= 21) return digits.Substring(0, n) + "." + digits.Substring(n);
            if (-6 < n && n <= 0) return "0." + new string('0', -n) + digits;
            int e = n - 1;
            string sign = e < 0 ? "-" : "+";
            string expText = Math.Abs(e).ToString(CultureInfo.InvariantCulture);
            if (k == 1) return digits + "e" + sign + expText;
            return digits.Substring(0, 1) + "." + digits.Substring(1) + "e" + sign + expText;
        }
    }
}
