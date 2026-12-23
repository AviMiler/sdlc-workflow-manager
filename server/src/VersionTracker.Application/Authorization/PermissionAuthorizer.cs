// The real authorizer (port of check/finalize in the former js/model/authorize.js): refuses letter-case variants of tool paths (server only), applies the MCP request-file rules and the MCP admin-file rules (SPEC §5.16) and the released/cancelled component lock in every mode, reads config/permissions.json, users.json and settings.json fresh on every call, gathers the archive/template facts of whole-file operations, and judges the request with the Domain requirement rules; a permanent deletion of something still in use (UsageScanner) is refused in every mode; finalize is the lockout guard.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Mcp;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Schema;

namespace VersionTracker.Application.Authorization
{
    /// <summary>The authorizer the server installs (SPEC 5.2א). check: path case, then the JS logic (component lock, enforcement mode, requirements); finalize: the lockout guard.</summary>
    public sealed class PermissionAuthorizer : IAuthorizer
    {
        private readonly TimeZoneInfo zone;

        /// <summary>Creates the authorizer for the host's time zone (the archive path of a version uses the local year of its status date, as in the browser).</summary>
        public PermissionAuthorizer() : this(TimeZoneInfo.Local) { }

        /// <summary>Creates the authorizer for a given time zone (tests).</summary>
        public PermissionAuthorizer(TimeZoneInfo zone) { this.zone = zone; }

        private const string PermsPath = "config/permissions.json";
        private const string UsersPath = "config/users.json";
        private const string SettingsPath = "config/settings.json";
        private static readonly Regex PlainFile = new Regex(@"^[^/\\]+\.json\z", RegexOptions.CultureInvariant);

        private sealed record PermsRead(string State, JsObject? Doc);

        /// <inheritdoc />
        public async Task<Verdict> CheckAsync(AuthorizationRequest req)
        {
            Verdict verdict = await CheckPermissionsAsync(req).ConfigureAwait(false);
            if (!verdict.Ok) return verdict;
            List<UsageScanner.Blocked> inUse = await UsageScanner.ScanAsync(req, req.Io).ConfigureAwait(false);
            return inUse.Count == 0 ? verdict : new Verdict(false, "in-use", inUse.Select(b => new DeniedItem(b.Path, b.Places.ToArray(), "in-use")).ToList(),
                "Refused: still in use (" + string.Join("; ", inUse.Select(b => b.Path + ": " + string.Join(", ", b.Places))) + "); remove it there first");
        }

        private async Task<Verdict> CheckPermissionsAsync(AuthorizationRequest req)
        {
            IAuthorizerIo io = req.Io;
            string? folded = FileKinds.CaseVariantOf(req.Path);
            if (folded is not null) return PathCaseVerdict(req.Path, folded);
            string kind = FileKinds.Of(req.Path);
            // SPEC §5.16: the approval requests are judged here alone, in every mode (only the requester; decisions never from the MCP client)
            if (kind == "mcpRequests") return McpVerdict(McpRequests.Judge(req.Op, req.Path, req.Actor?.Id, req.ViaMcp, req.Dirty, req.Fresh, req.Doc));
            if (kind == "mcpAdmin")
            {
                Verdict shape = McpVerdict(McpAdmin.Judge(req.Op, req.Dirty, req.Doc, req.ViaMcp)); // in every mode; mcp.manage follows the enforcement mode below
                if (!shape.Ok) return shape;
            }
            bool save = req.Op == "save";
            // מ12: a released or cancelled version keeps its components read-only for everyone, also with enforcement off or no permissions file
            List<string> locked = save && kind == "version" ? ComponentRules.LockedPaths(req.Dirty, req.Fresh) : new List<string>();
            if (locked.Count > 0) return LockedVersionVerdict(locked);
            PermsRead perms = save && req.Path == PermsPath ? ShapeChecked(req.Fresh) : await ReadPermissions(io).ConfigureAwait(false);
            string mode = PermissionRules.EnforcementOf(perms.Doc, perms.State);
            if (mode == "off") return Verdict.Allow;
            RequiredResult required = save
                ? RequiredObjects.Of(req.Dirty ?? new JsObject(), req.Fresh ?? new JsObject(), req.Path, req.Actor)
                : RequiredForDocument.Of(req.Op, req.Path, req.Doc, req.Actor, await FactGatherer.GatherAsync(req.Op, req.Path, req.Doc, io, zone).ConfigureAwait(false));
            if (required.Requirements.Count == 0 && required.Invalid.Count == 0) return Verdict.Allow;
            if (save && kind == "version" && TemplatePullRule.Applies(required)) await WidenForPull(required, req, io).ConfigureAwait(false);
            if (mode == "locked") return new Verdict(false, "locked", new DeniedItem[0], "Permissions are locked: config/permissions.json is " + (perms.State == "ok" ? "invalid" : perms.State));
            JsValue? usersDoc = req.Path == UsersPath && save ? req.Fresh : (await io.ReadJsonAsync(UsersPath).ConfigureAwait(false)).Doc;
            JsObject? user = PermissionRules.UserRecord(usersDoc, req.Actor is null ? null : new JsString(req.Actor.Id));
            JsValue? settings = req.Path == SettingsPath && save ? req.Fresh : await ReadSettings(io).ConfigureAwait(false);
            await ResolveRefs(required, io).ConfigureAwait(false);
            Evaluated verdict = Evaluation.Evaluate(required, user, new AccessContext(perms.Doc, mode, settings, usersDoc));
            if (verdict.Ok) return Verdict.Allow;
            // say WHY when the cause is not the user: the owners could not be read, so no manager/owner tier can be confirmed
            List<DeniedItem> denied = verdict.Denied.Select(d => new DeniedItem(d.Path, d.Objects, d.Reason,
                settings is null && d.Objects.Any(o => o == "@manager" || o == "@owner") ? "settings-unreadable" : d.Cause)).ToList();
            string reason = denied.Any(d => d.Reason == "unknown-path") ? "unknown-path" : "forbidden";
            return new Verdict(false, reason, denied, Describe(denied));
        }

        /// <inheritdoc />
        public async Task<Verdict> FinalizeAsync(FinalizeRequest req)
        {
            if (req.Path != PermsPath && req.Path != UsersPath) return Verdict.Allow;
            bool isPerms = req.Path == PermsPath;
            JsObject? otherDoc = isPerms ? (await req.Io.ReadJsonAsync(UsersPath).ConfigureAwait(false)).Doc : (await ReadPermissions(req.Io).ConfigureAwait(false)).Doc;
            var r = PermissionRules.CheckInvariants(
                isPerms ? req.Fresh : otherDoc, isPerms ? req.Merged : otherDoc,
                isPerms ? otherDoc : req.Fresh, isPerms ? otherDoc : req.Merged);
            if (r.Ok) return Verdict.Allow;
            var denied = new[] { new DeniedItem(req.Path, new[] { "permissions.manage" }, r.Reason!) };
            return new Verdict(false, "lockout", denied, "Refused: " + (r.Reason == "last-holder"
                ? "this would remove the last active holder of permissions.manage"
                : "enforcement cannot be on without an active holder of permissions.manage"));
        }

        /// <summary>describe: a short English description of what was refused (the UI builds the Hebrew message from `denied`).</summary>
        public static string Describe(IEnumerable<DeniedItem> denied) =>
            "Permission denied: " + string.Join("; ", denied.Select(d => d.Path + " (" + (d.Objects.Count > 0 ? "needs " + string.Join(" or ", d.Objects) : d.Reason) + ")"));

        /// <summary>Server only: a path that names a tool file only after case folding (e.g. config/Users.json, versions/a.JSON) is refused in every mode, before any rule.</summary>
        private static Verdict PathCaseVerdict(string path, string kind) =>
            new Verdict(false, "path-case", new[] { new DeniedItem(path, new string[0], "path-case") },
                "Refused: " + path + " differs only in letter case from a " + kind + " file path; use the exact lower-case form");

        /// <summary>The verdict of the MCP admin / request rules: allow when nothing was refused, else forbidden with each refused path and its reason.</summary>
        private static Verdict McpVerdict(IReadOnlyList<McpDenial> denied) => denied.Count == 0 ? Verdict.Allow
            : new Verdict(false, "forbidden", denied.Select(d => new DeniedItem(d.Path, new string[0], d.Reason)).ToList(),
                "Refused: " + string.Join("; ", denied.Select(d => d.Path + " (" + d.Reason + ")")));

        /// <summary>The component lock: every component path of a released or cancelled version is refused with 'locked-version'.</summary>
        private static Verdict LockedVersionVerdict(IReadOnlyList<string> locked) =>
            new Verdict(false, "locked-version", locked.Select(p => new DeniedItem(p, new string[0], "locked-version")).ToList(),
                "Refused: the version is released or cancelled, its components are read-only (" + string.Join(", ", locked) + ")");

        /// <summary>shapeChecked: a wrong shape counts as corrupt.</summary>
        private static PermsRead ShapeChecked(JsObject? doc) => SchemaRules.ValidateShape("permissions", doc).Ok ? new PermsRead("ok", doc) : new PermsRead("corrupt", null);

        /// <summary>readPermissions: the permissions file, classified (missing = no permissions; anything unreadable or misshapen locks).</summary>
        private static async Task<PermsRead> ReadPermissions(IAuthorizerIo io)
        {
            ReadOutcome r = await io.ReadJsonAsync(PermsPath).ConfigureAwait(false);
            return r.State == "ok" ? ShapeChecked(r.Doc) : new PermsRead(r.State, null);
        }

        /// <summary>readSettings: config/settings.json when it reads fine (it holds the system owners), else null (no owners: fail closed).</summary>
        private static async Task<JsObject?> ReadSettings(IAuthorizerIo io)
        {
            ReadOutcome r = await io.ReadJsonAsync(SettingsPath).ConfigureAwait(false);
            return r.State == "ok" ? r.Doc : null;
        }

        /// <summary>A version manager may pull from the template (SPEC 5.4): reads the version's own template and lets the rule widen the matching additions; no readable template = no widening.</summary>
        private static async Task WidenForPull(RequiredResult required, AuthorizationRequest req, IAuthorizerIo io)
        {
            string? templateId = Js.AsString(Js.Get(req.Fresh?.Get("origin"), "templateId"));
            if (templateId is null || !IdFactory.IsId(templateId, "tpl")) return;
            ReadOutcome template = await io.ReadJsonAsync("templates/" + templateId + ".json").ConfigureAwait(false);
            if (template.State == "ok") TemplatePullRule.Widen(required, req.Dirty!, req.Fresh!, template.Doc!);
        }

        /// <summary>resolveRefs: replaces {ref:'version'} scopes by the real scope of the version file they name; an unreadable or oddly named file drops that alternative.</summary>
        private static async Task ResolveRefs(RequiredResult required, IAuthorizerIo io)
        {
            var cache = new Dictionary<string, PermissionScope?>();
            async Task<PermissionScope?> ScopeFor(JsValue? file)
            {
                if (file is not JsString f || !PlainFile.IsMatch(f.Value) || f.Value.Contains("..")) return null;
                if (!cache.TryGetValue(f.Value, out PermissionScope? scope))
                {
                    ReadOutcome r = await io.ReadJsonAsync("versions/" + f.Value).ConfigureAwait(false);
                    scope = r.State == "ok" ? PermissionRules.ScopeOfVersion(r.Doc) : null;
                    cache[f.Value] = scope;
                }
                return scope;
            }
            for (int i = 0; i < required.Requirements.Count; i++)
            {
                Requirement req = required.Requirements[i];
                var kept = new List<Alternative>();
                foreach (Alternative a in req.AnyOf)
                {
                    PermissionScope? s = a is ObjectAlternative o ? o.Scope : (a as TierAlternative)?.Scope;
                    if (s is null || !s.IsVersionRef) { kept.Add(a); continue; }
                    PermissionScope? real = await ScopeFor(s.File).ConfigureAwait(false);
                    if (real is null) continue;
                    kept.Add(a is ObjectAlternative oa ? oa with { Scope = real } : ((TierAlternative)a) with { Scope = real });
                }
                required.Requirements[i] = req with { AnyOf = kept };
            }
        }
    }
}
