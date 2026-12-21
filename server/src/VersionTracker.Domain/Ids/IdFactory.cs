// Prefixed random identifiers "<prefix>_<8 base36>" and the 4-char file-name suffix (port of js/core/ids.js).
using System;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace VersionTracker.Domain.Ids
{
    /// <summary>Identifier helpers, same behaviour as js/core/ids.js.</summary>
    public static class IdFactory
    {
        /// <summary>Known id prefixes.</summary>
        public static readonly string[] Prefixes = { "stg", "itm", "tpl", "ver", "usr", "prd", "opt", "ent", "row", "col", "scr", "lst", "rol", "req", "tag", "cmp", "sec", "sts", "env", "rec", "fld", "blk" };

        private const string Alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
        private static readonly Regex IdPattern = new Regex(@"^([a-z]{3})_[a-z0-9]{8}\z", RegexOptions.CultureInvariant);

        /// <summary>The default random source in [0,1).</summary>
        public static double DefaultRng() => Random.Shared.NextDouble();

        private static string RandomChars(int n, Func<double> rng)
        {
            var sb = new StringBuilder();
            for (int i = 0; i < n; i++)
            {
                double f = Math.Floor(rng() * 36);
                double idx = f % 36; // JS % keeps the sign; an index outside the alphabet reads undefined
                sb.Append(idx >= 0 && idx < 36 ? Alphabet[(int)idx].ToString() : "undefined");
            }
            return sb.ToString();
        }

        /// <summary>New identifier "&lt;prefix&gt;_&lt;8 base36 chars&gt;". Throws on an unknown prefix.</summary>
        public static string NewId(string prefix, Func<double>? rng = null)
        {
            if (!Prefixes.Contains(prefix)) throw new ArgumentException("Unknown id prefix: " + prefix);
            return prefix + "_" + RandomChars(8, rng ?? DefaultRng);
        }

        /// <summary>True if value looks like an id (optionally of that prefix; an empty prefix means any).</summary>
        public static bool IsId(object? value, string? prefix = null)
        {
            if (value is not string s) return false;
            Match m = IdPattern.Match(s);
            return m.Success && (string.IsNullOrEmpty(prefix) || m.Groups[1].Value == prefix);
        }

        /// <summary>4 random base36 chars (version file name suffix).</summary>
        public static string Rand4(Func<double>? rng = null) => RandomChars(4, rng ?? DefaultRng);
    }
}
