// MCP approval requests (SPEC §5.16): one file per user, config/mcp-requests/<user>.json = {schemaVersion:1, requests:{<apr_id>: element}}. The request content, the key that binds an approval to the exact arguments, the derived state (expired 24 hours after creation), and the rules every write of a request file must pass whatever the enforcement mode: only the requester, created only by the MCP client, decided (approve / reject / cancel) never by the MCP client, marked used only by it.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Mcp
{
    /// <summary>Request files and their rules.</summary>
    public static class McpRequests
    {
        /// <summary>The folder of the request files.</summary>
        public const string Dir = "config/mcp-requests";

        /// <summary>How long a pending or approved request stays usable, from its creation.</summary>
        public static readonly TimeSpan Lifetime = TimeSpan.FromHours(24);

        /// <summary>Longest rejection reason.</summary>
        public const int MaxReason = 500;

        private static readonly Regex UserFile = new Regex(@"^config/mcp-requests/([a-z0-9_]{1,64})\.json\z", RegexOptions.CultureInvariant);
        private static readonly string[] CreatedKeys = { "args", "argsKey", "createdAt", "explanation", "label", "status", "tool" };

        /// <summary>The request file of a user.</summary>
        public static string PathOf(string userId) => Dir + "/" + userId + ".json";

        /// <summary>The user a request file belongs to, or null for any other path.</summary>
        public static string? UserOfPath(string path)
        {
            Match m = UserFile.Match(path);
            return m.Success ? m.Groups[1].Value : null;
        }

        /// <summary>The empty file the MCP server creates before the first request: {schemaVersion:1, requests:{}}.</summary>
        public static JsObject EmptyDoc() => Js.Obj(("schemaVersion", 1), ("requests", new JsObject()));

        /// <summary>The key that binds an approval to the exact arguments: canonical JSON (keys sorted) of the arguments without dry_run (dry runs never need approval, and dry_run:false is the same call as none).</summary>
        public static string ArgsKey(JsObject args)
        {
            var copy = (JsObject)Js.DeepClone(args)!;
            copy.Remove("dry_run");
            return JsonWriter.Stringify(ElementModel.Canonical(copy))!;
        }

        /// <summary>The content of a new pending request.</summary>
        public static JsObject NewContent(string tool, string label, string explanation, JsObject args, string createdAt)
        {
            var copy = (JsObject)Js.DeepClone(args)!;
            copy.Remove("dry_run");
            return Js.Obj(("tool", tool), ("label", label), ("explanation", explanation), ("args", copy), ("argsKey", ArgsKey(args)), ("createdAt", createdAt), ("status", "pending"));
        }

        /// <summary>Parses an ISO time (UTC); null when it is not one.</summary>
        public static DateTime? ParseTime(string? iso)
        {
            if (iso is null) return null;
            return DateTime.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out DateTime t) ? t : null;
        }

        /// <summary>When a request stops being usable (createdAt + 24 hours), or null for a bad createdAt.</summary>
        public static DateTime? ExpiresAt(JsValue? content)
        {
            DateTime? created = ParseTime(Js.AsString(Js.Get(content, "createdAt")));
            return created is null ? null : created.Value + Lifetime;
        }

        /// <summary>The state shown and used: the stored status, except that a pending or approved request whose 24 hours are over (or whose createdAt is bad) is "expired".</summary>
        public static string StateOf(JsValue? content, DateTime nowUtc)
        {
            string status = Js.AsString(Js.Get(content, "status")) ?? "";
            if (status != "pending" && status != "approved") return status;
            DateTime? expires = ExpiresAt(content);
            return expires is null || nowUtc >= expires.Value ? "expired" : status;
        }

        /// <summary>Null when content is a sound new pending request (exactly the created keys, a known tool, args an object whose key matches); else what is wrong.</summary>
        public static string? CreateProblem(JsValue? content)
        {
            if (content is not JsObject o) return "content must be an object";
            if (!o.Keys.OrderBy(k => k, StringComparer.Ordinal).SequenceEqual(CreatedKeys)) return "a new request has exactly " + string.Join(", ", CreatedKeys);
            if (!Js.IsString(o.Get("status"), "pending")) return "a new request is pending";
            if (o.Get("tool") is not JsString tool || McpToolCatalog.ByName(tool.Value) is null) return "unknown tool";
            if (o.Get("label") is not JsString || o.Get("explanation") is not JsString) return "label and explanation must be text";
            if (o.Get("args") is not JsObject args || o.Get("argsKey") is not JsString key || key.Value != ArgsKey(args) || args.Has("dry_run")) return "argsKey must match args";
            if (ParseTime(Js.AsString(o.Get("createdAt"))) is null) return "createdAt must be an ISO time";
            return null;
        }

        /// <summary>
        /// Null when a stored request may change to newContent: only status (and, on a rejection, an optional reason up to 500 characters) changes;
        /// pending -> approved / rejected / cancelled and approved -> cancelled are decisions of the person (never the MCP client); approved -> used only by the MCP client.
        /// Else the reason code: forbidden-content, forbidden-transition, mcp-channel (a decision sent by the MCP client), page-channel (used marked by another client).
        /// </summary>
        public static string? ChangeProblem(JsObject stored, JsValue? newContent, bool viaMcp)
        {
            if (newContent is not JsObject n) return "forbidden-content";
            foreach (string k in stored.Keys.Concat(n.Keys).Distinct())
            {
                if (k == "status" || k == "reason") continue;
                if (!stored.Has(k) || !n.Has(k) || !ElementModel.ContentEquals(stored.Get(k), n.Get(k))) return "forbidden-content";
            }
            string from = Js.AsString(stored.Get("status")) ?? "";
            string to = Js.AsString(n.Get("status")) ?? "";
            if (n.Has("reason"))
            {
                if (to != "rejected" || n.Get("reason") is not JsString r || r.Value.Length > MaxReason) return "forbidden-content";
            }
            bool decision = (from == "pending" && (to == "approved" || to == "rejected" || to == "cancelled")) || (from == "approved" && to == "cancelled");
            if (decision) return viaMcp ? "mcp-channel" : null;
            if (from == "approved" && to == "used") return viaMcp ? null : "page-channel";
            return "forbidden-transition";
        }

        /// <summary>
        /// The rules of a write to a request file (applied whatever the enforcement mode): only the file's own user; create = the empty file; no whole-file write or removal;
        /// a save may only add a sound pending request (MCP client only) or change one as <see cref="ChangeProblem"/> allows.
        /// </summary>
        public static List<McpDenial> Judge(string op, string file, string? actorId, bool viaMcp, JsObject? dirty, JsObject? fresh, JsValue? doc)
        {
            var denied = new List<McpDenial>();
            string? owner = UserOfPath(file);
            if (owner is null || actorId != owner) { denied.Add(new McpDenial(file, "not-requester")); return denied; }
            if (op == "create")
            {
                if (!ElementModel.ContentEquals(doc, EmptyDoc())) denied.Add(new McpDenial(file, "forbidden-content"));
                return denied;
            }
            if (op != "save") { denied.Add(new McpDenial(file, "forbidden-document")); return denied; }
            JsValue? requests = fresh?.Get("requests");
            foreach (string path in (dirty ?? new JsObject()).Keys)
            {
                ParsedPath? p = McpAdmin.TryParse(path);
                JsValue? entry = dirty!.Get(path);
                if (p is null || p.Kind != "mcpRequest") { denied.Add(new McpDenial(path, "unknown-path")); continue; }
                if (JsProps.Has(entry, "deleted")) { denied.Add(new McpDenial(path, "forbidden-content")); continue; }
                JsValue? stored = Js.IsPlain(requests) && Js.HasOwn(requests, p.Key!) ? Js.Get(requests, p.Key!) : null;
                JsValue? content = Js.Get(entry, "newContent");
                string? why;
                if (!Js.IsPlain(stored)) why = !viaMcp ? "page-channel" : CreateProblem(content) is null ? null : "forbidden-content";
                else why = ChangeProblem(ElementModel.ContentOf(stored), content, viaMcp);
                if (why is not null) denied.Add(new McpDenial(path, why));
            }
            return denied;
        }
    }
}
