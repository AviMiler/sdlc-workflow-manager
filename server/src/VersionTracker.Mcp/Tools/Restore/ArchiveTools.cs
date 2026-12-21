// restore_archived_version (docs/MCP_STAGE8_PLAN.md): the archive screen's "שחזר לפעילות" as a tool. Archiving itself is automatic (archiveAfterDays), so restore is the only archive write. Same steps as archive.restoreVersion: read the archive copy, ask for a new status when the version would be archived again at once, refuse when the live name is taken, write the live copy (writeVerified, without the component snapshot), remove the archive copy. The server's authorizer decides (version.archive in the version's scope, plus the status-change permission when the status is changed); dry_run asks it through checkWrite and writes nothing.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Archiving;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Restore
{
    /// <summary>The archive restore tool.</summary>
    public static class ArchiveTools
    {
        private static readonly Regex ArchivePath = new Regex(@"^archive/[0-9]{4}/[^/\\:*?""<>|\x00-\x1f]+\.json\z", RegexOptions.CultureInvariant);

        /// <summary>The tool.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("restore_archived_version", "Restore archived version", "Move an archived version back to the active list (\"שחזר לפעילות\"): the archive copy becomes versions/<file> (without its component snapshot: a live version reads the library live) and the archive copy is removed. Nothing is deleted from the data, and the version can be archived again later. Archiving itself is automatic once a released or cancelled version is older than archiveAfterDays, so this is the only archive write. If the version is still released or cancelled and older than archiveAfterDays it would be archived again at once: then 'status' is required (status 'invalid' with requiresStatus), and the change is recorded in the status history with the note \"שוחזר מהארכיון\". A live file with the same name that is not identical = status 'duplicate' (nothing written). Permission (version.archive) is the server's. dry_run checks everything and asks the server without writing.",
                Schema.Object(new[]
                {
                    ("path", Schema.Str("The archive path from list_archive (archive/<year>/<file>.json)")),
                    ("status", Schema.Enum("The status the restored version gets: active or on_hold. Required when the version would be archived again at once; optional otherwise (omitted = the stored status is kept)", "active", "on_hold")),
                    ("dry_run", Schema.Bool("true = check everything and ask the server's authorizer without writing"))
                }, "path"), false, false, RestoreAsync)
        };

        private static double ArchiveDays(JsObject? settings)
        {
            JsValue? n = settings?.Get("archiveAfterDays");
            return n is JsNumber num && !double.IsNaN(num.Value) && !double.IsInfinity(num.Value) && num.Value > 0 ? num.Value : ConfigDefaults.DefaultArchiveAfterDays;
        }

        private static JsObject Forbidden(JsValue answer) =>
            Js.Obj(("status", "forbidden"), ("message", Js.Get(answer, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(answer, "reason")), ("denied", Js.Get(answer, "denied")))));

        private static async Task<JsObject> RestoreAsync(ToolContext ctx)
        {
            string path = ctx.Args.String("path").Trim();
            if (!ArchivePath.IsMatch(path)) throw ToolFailure.Invalid("'path' must be an archive path from list_archive (archive/<year>/<file>.json), got '" + path + "'");
            string? statusArg = ctx.Args.OptionalString("status");
            if (statusArg is not null && statusArg != "active" && statusArg != "on_hold") throw ToolFailure.Invalid("'status' must be active or on_hold");
            string? newStatus = statusArg is null ? null : statusArg == "active" ? VersionState.ActiveValue : "on_hold";
            bool dry = ctx.Args.DryRun;

            JsObject archived = VersionTools.RequireVersion(await DataReader.ReadRequiredAsync(ctx.Api, path, "Archived version " + path).ConfigureAwait(false), path);
            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            double days = ArchiveDays(settings);
            string dest = ArchiveRestore.LivePathOf(path);
            string file = dest.Substring("versions/".Length);
            ReadDoc live = await DataReader.ReadAsync(ctx.Api, dest).ConfigureAwait(false);
            RestorePlan plan = ArchiveRestore.Plan(archived, path, live.State, live.Doc, ctx.Now(), days, ctx.Actor, newStatus, TimeZoneInfo.Local);
            JsValue? storedBefore = Js.Get(Js.Get(Js.Get(archived, "meta"), "status"), "value");

            if (plan.Status == "needs-status")
                throw ToolFailure.Invalid("The version is " + (VersionState.LifecycleOf(storedBefore)) + " and older than archiveAfterDays (" + days.ToString(CultureInfo.InvariantCulture) + " days), so it would be archived again at once. Pass status: active or on_hold (ask the user which). Nothing was written.",
                    Js.Obj(("requiresStatus", true), ("options", Js.StringArray(new[] { "active", "on_hold" })), ("storedStatus", storedBefore), ("archiveAfterDays", days)));
            if (plan.Status == "exists")
                throw new ToolFailure("duplicate", "A different live version with this file name already exists, so the restore was cancelled (nothing was written). Use get_version on that file.", Js.Obj(("file", file)));

            JsObject doc = plan.Doc!;
            JsValue? storedAfter = Js.Get(Js.Get(doc.Get("meta"), "status"), "value");
            string lifecycle = VersionState.LifecycleOf(storedAfter);
            var warnings = new JsArray();
            if (lifecycle == "released" || lifecycle == "cancelled")
                warnings.Add("The version is still " + lifecycle + ": it goes back to the archive automatically once its status is older than " + days.ToString(CultureInfo.InvariantCulture) + " days. Pass status to change it now.");
            if (VersionComponents.IsLocked(doc)) warnings.Add("The version's components stay read-only while it is released or cancelled.");
            JsObject Report(string status, string message) => Js.Obj(("status", status), ("message", message), ("file", file), ("path", dest), ("archivePath", path), ("storedStatus", storedAfter), ("lifecycle", lifecycle),
                ("statusChanged", newStatus is not null), ("warnings", warnings));

            if (dry)
            {
                if (plan.Write)
                {
                    JsValue check = await ctx.Api.CallAsync("checkWrite", Js.Obj(("path", dest), ("doc", doc))).ConfigureAwait(false);
                    if (!Js.Truthy(Js.Get(check, "ok"))) return Js.Get(check, "status") is JsString s && s.Value == "forbidden" ? Forbidden(check) : Js.Obj(("status", "failed"), ("message", Js.Get(check, "error") ?? new JsString("The check failed")));
                }
                JsObject preview = Report("dry-run", plan.Write
                    ? "Nothing was written. The server would accept restoring this version: " + dest + " would be written and " + path + " removed."
                    : "Nothing was written. An identical live copy already exists: only " + path + " would be removed.");
                preview.Set("writesLiveCopy", plan.Write);
                return preview;
            }

            if (plan.Write)
            {
                JsValue written = await ctx.Api.CallAsync("writeVerified", Js.Obj(("path", dest), ("doc", doc))).ConfigureAwait(false);
                if (!Js.Truthy(Js.Get(written, "ok"))) return Js.Get(written, "status") is JsString s && s.Value == "forbidden" ? Forbidden(written) : Js.Obj(("status", "failed"), ("message", Js.Get(written, "error") ?? new JsString("Writing the live copy failed")));
            }
            try
            {
                await ctx.Api.CallAsync("remove", Js.Obj(("path", path))).ConfigureAwait(false);
            }
            catch (ApiCallException e) when (e.Status != 404)
            {
                JsObject partial = Js.Obj(("status", e.Status == 403 ? "forbidden" : "failed"), ("message", "The live copy " + dest + " was written, but the archive copy could not be removed (" + e.Message + "). The version is active; the archive copy is still there."), ("file", file), ("liveWritten", true), ("verdict", e.Verdict));
                return partial;
            }
            return Report("saved", "The version was restored to the active list as " + dest + "; the archive copy was removed.");
        }
    }
}
