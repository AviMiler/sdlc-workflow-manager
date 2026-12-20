// The payload of the single-value field types (what an agent sends instead of the page's widgets): the data keys each of the 12 types writes (FIELD_TYPES.md; the same keys fieldRenderers.js writes), checked the way the widgets constrain them (a real date, an option that exists, a user who exists, whole numbers). Out-of-range numbers and non-matching text are NOT problems here: the page keeps them and shows a warning (ValueProblem), so does the agent tool.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Users;

namespace VersionTracker.Domain.Versions
{
    /// <summary>One thing wrong with one key of a payload.</summary>
    public sealed record PayloadProblem(string Key, string Message)
    {
        /// <summary>{key, message}.</summary>
        public JsObject ToJs() => Js.Obj(("key", Key), ("message", Message));
    }

    /// <summary>A user as the payload checks need them.</summary>
    public sealed record UserFact(bool Hidden, bool Active, IReadOnlyList<string> Positions);

    /// <summary>Validation result: the partial to merge into value.data (keys with an empty value remove the key), or the problems.</summary>
    public sealed record PayloadResult(JsObject? Partial, IReadOnlyList<PayloadProblem> Problems);

    /// <summary>Looks up users of config/users.json.</summary>
    public sealed class UserDirectory
    {
        private readonly JsValue? usersDoc;

        /// <summary>Wraps the users document.</summary>
        public UserDirectory(JsValue? usersDoc) { this.usersDoc = usersDoc; }

        /// <summary>The user, or null when absent.</summary>
        public UserFact? Find(string id)
        {
            if (!Js.Truthy(usersDoc) || Js.Get(usersDoc, "users") is not JsObject map || map.Get(id) is not JsObject rec) return null;
            return new UserFact(Js.Truthy(rec.Get("hidden")), UserRules.StatusOf(rec) == "active", UserRules.PositionsOf(rec).Select(p => Js.ToJsString(p)).ToList());
        }
    }

    /// <summary>The payload rules of the single-value types.</summary>
    public static class ValuePayload
    {
        private static readonly Regex DateRe = new Regex(@"^(\d{4})-(\d{2})-(\d{2})\z", RegexOptions.CultureInvariant);
        private static readonly Regex DateTimeRe = new Regex(@"^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?\z", RegexOptions.CultureInvariant);
        private static readonly string[] StatusValues = { "not_started", "in_progress", "blocked", "done" };

        /// <summary>The data keys each single-value type writes.</summary>
        public static readonly IReadOnlyDictionary<string, string[]> KeysOf = new Dictionary<string, string[]>
        {
            ["task"] = new[] { "done" }, ["status"] = new[] { "status" }, ["text"] = new[] { "text" }, ["textarea"] = new[] { "text" }, ["number"] = new[] { "number" },
            ["date"] = new[] { "date" }, ["datetime"] = new[] { "datetime" }, ["select"] = new[] { "selected" }, ["multiselect"] = new[] { "selected" },
            ["person"] = new[] { "userId" }, ["link"] = new[] { "url", "label" }, ["testResults"] = new[] { "passed", "failed", "blocked", "total" }
        };

        /// <summary>True for the 12 types set_field_value writes.</summary>
        public static bool IsSingleValueType(string type) => KeysOf.ContainsKey(type);

        /// <summary>A real calendar date written YYYY-MM-DD.</summary>
        public static bool IsDate(string s)
        {
            Match m = DateRe.Match(s);
            return m.Success && DateTime.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
        }

        /// <summary>A local date and time like the page's picker writes (YYYY-MM-DDTHH:mm, seconds and milliseconds tolerated, no time zone).</summary>
        public static bool IsLocalDateTime(string s)
        {
            Match m = DateTimeRe.Match(s);
            if (!m.Success || !IsDate(s.Substring(0, 10))) return false;
            int hour = int.Parse(m.Groups[4].Value, CultureInfo.InvariantCulture), minute = int.Parse(m.Groups[5].Value, CultureInfo.InvariantCulture);
            int second = m.Groups[6].Success ? int.Parse(m.Groups[6].Value, CultureInfo.InvariantCulture) : 0;
            return hour < 24 && minute < 60 && second < 60;
        }

        /// <summary>The ids of the options a select-like config offers: the visible ones, plus keep (an option already chosen, even if hidden since).</summary>
        public static List<string> OfferedOptionIds(JsValue? options, IEnumerable<string> keep) =>
            JsProps.Items(options).Where(o => !Js.Truthy(Js.Get(o, "hidden")) || keep.Contains(Js.ToJsString(Js.Get(o, "id")))).Select(o => Js.ToJsString(Js.Get(o, "id"))).ToList();

        /// <summary>
        /// Checks the payload of one single-value type against its config and the current data, and returns the partial to merge. Null for a key means "clear it"; "" and [] clear too (mergeData).
        /// current = the value's data now (an option or user already chosen stays acceptable). Problems are English and name the key.
        /// </summary>
        public static PayloadResult PartialFor(string type, JsValue? config, JsValue? current, JsObject input, UserDirectory users)
        {
            var problems = new List<PayloadProblem>();
            if (!KeysOf.TryGetValue(type, out string[]? allowed)) return new PayloadResult(null, new[] { new PayloadProblem("", "type " + type + " has no single value; use the tool for its kind") });
            if (input.Count == 0) problems.Add(new PayloadProblem("", "value needs at least one key: " + string.Join(", ", allowed)));
            var partial = new JsObject();
            foreach (string key in input.Keys)
            {
                JsValue? v = input.Get(key);
                if (!allowed.Contains(key)) { problems.Add(new PayloadProblem(key, "unknown key for a " + type + " field (allowed: " + string.Join(", ", allowed) + ")")); continue; }
                if (FieldValues.IsEmptyEntry(v)) { partial.Set(key, JsNull.Instance); continue; }
                string? problem = Check(type, key, v!, config, current, users);
                if (problem is not null) problems.Add(new PayloadProblem(key, problem)); else partial.Set(key, v);
            }
            return problems.Count > 0 ? new PayloadResult(null, problems) : new PayloadResult(partial, problems);
        }

        private static string? Check(string type, string key, JsValue v, JsValue? config, JsValue? current, UserDirectory users)
        {
            JsValue? chosen = Js.Truthy(current) ? Js.Get(current, key) : null;
            switch (type)
            {
                case "task": return v is JsBoolean ? null : "must be true or false";
                case "status": return v is JsString s && StatusValues.Contains(s.Value) ? null : "must be one of " + string.Join(", ", StatusValues);
                case "text":
                case "textarea": return v is JsString ? null : "must be a string";
                case "number": return v is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? null : "must be a finite number";
                case "date": return v is JsString d && IsDate(d.Value) ? null : "must be a real date written YYYY-MM-DD";
                case "datetime": return v is JsString dt && IsLocalDateTime(dt.Value) ? null : "must be a local date and time written YYYY-MM-DDTHH:mm (no time zone)";
                case "select":
                {
                    if (v is not JsString id) return "must be an option id (a string)";
                    List<string> ok = OfferedOptionIds(Js.Get(config, "options"), chosen is JsString c ? new[] { c.Value } : Array.Empty<string>());
                    return ok.Contains(id.Value) ? null : "unknown option id '" + id.Value + "' (offered: " + string.Join(", ", ok) + ")";
                }
                case "multiselect":
                {
                    if (v is not JsArray list) return "must be an array of option ids";
                    List<string> ok = OfferedOptionIds(Js.Get(config, "options"), JsProps.Items(chosen).Select(x => Js.ToJsString(x)));
                    var seen = new HashSet<string>();
                    foreach (JsValue item in list.Items)
                    {
                        if (item is not JsString id) return "must hold option ids (strings)";
                        if (!ok.Contains(id.Value)) return "unknown option id '" + id.Value + "' (offered: " + string.Join(", ", ok) + ")";
                        if (!seen.Add(id.Value)) return "option id '" + id.Value + "' is listed twice";
                    }
                    return null;
                }
                case "person": return CheckPerson(v, Js.Get(config, "role"), chosen, users);
                case "link": return v is JsString ? null : "must be a string";
                case "testResults": return v is JsNumber t && !double.IsNaN(t.Value) && !double.IsInfinity(t.Value) && t.Value >= 0 && Math.Floor(t.Value) == t.Value ? null : "must be a whole number, 0 or more";
                default: return "unsupported type";
            }
        }

        private static string? CheckPerson(JsValue v, JsValue? role, JsValue? chosen, UserDirectory users)
        {
            if (v is not JsString id) return "must be a user id (a string)";
            UserFact? user = users.Find(id.Value);
            if (user is null) return "no such user '" + id.Value + "'";
            if (Js.IsString(chosen, id.Value)) return null; // already the chosen person: kept, as the page keeps it in its picker
            if (user.Hidden || !user.Active) return "user '" + id.Value + "' is not an active, visible user";
            if (Js.Truthy(role) && role is JsString r && !user.Positions.Contains(r.Value)) return "user '" + id.Value + "' does not hold the position '" + r.Value + "' this field is limited to";
            return null;
        }
    }
}
