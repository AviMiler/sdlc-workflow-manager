// copy_version_plan (docs/MCP_STAGE6B_PLAN.md §2): "העתקת תוכנית מגירסה אחרת" as one tool: the records of the same plan component in another version (live or archived) are matched by section and column id, copied with new ids, the status in every environment reset to the plan's default, the order continuing the target's. "append" adds after the existing records; "replace" hides the existing visible records (nothing is deleted) and adds the copy. The preview (counts and notes) is always returned; dry_run writes nothing. The source is only read. Permission and the released / cancelled lock are the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The plan copy tool.</summary>
    public static class PlanCopyTools
    {
        private static readonly Regex ArchivePath = new Regex(@"^archive/[0-9]{4}/[^/\\:*?""<>|\x00-\x1f]+\.json\z", RegexOptions.CultureInvariant);

        /// <summary>The tool.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("copy_version_plan", "Copy a plan from another version",
                "Copy the records of this plan component from another version (a live one: sourceFile, or an archived one: sourceArchive; exactly one, both from list_plan_copy_sources). Records are matched by section id and column id: a record in a section this plan does not define or hides is skipped, cells in unknown columns are skipped, a responsible who is not a registered user is cleared, removed and damaged source records are not copied. The copies get new ids, every status resets to the plan's default and the order continues the target's. mode 'append' (default) adds after the existing records; 'replace' hides this plan's existing visible records (nothing is deleted) and adds the copy, and needs recordRevs (plan.recordRevs from get_version_plan) so that no record changed or added since you read the plan is hidden unseen (stale otherwise). The result has the preview (total, per section, skippedRecords, skippedCells, clearedPeople, damaged, removedInSource) and the new record ids; nothing to copy is invalid. The source is never written. In a released or cancelled version the server refuses (forbidden).",
                Schema.Object(Schema.Props(new[]
                {
                    StructureReadTools.FileArg, VersionComponentAccess.ComponentArg,
                    ("sourceFile", Schema.Str("A live version file name from list_plan_copy_sources")),
                    ("sourceArchive", Schema.Str("An archived version path archive/<year>/<file>.json from list_plan_copy_sources")),
                    ("mode", Schema.Enum("append (default) or replace", "append", "replace")),
                    ("recordRevs", Schema.AnyObject("plan.recordRevs from get_version_plan ({record id: rev} of every visible record); required for mode replace"))
                }, Schema.WriteCommon()), "file", "componentId"), false, false, CopyAsync)
        };

        /// <summary>mode replace hides every visible record: the agent must have seen exactly those records at exactly those revs (otherwise stale, with what differs).</summary>
        private static void CheckSeen(JsObject doc, string cmpId, JsObject? given, int existing)
        {
            if (given is null) throw ToolFailure.Invalid("mode 'replace' hides " + existing + " existing record(s): pass recordRevs (plan.recordRevs from get_version_plan) so that nothing that changed since you read the plan is hidden unseen.");
            var unseen = new JsArray();
            var changed = new JsArray();
            var gone = new JsArray();
            List<PlanRecord> now = PlanRecords.Records(doc, cmpId);
            foreach (PlanRecord r in now)
            {
                JsValue? seen = given.Get(r.Id);
                if (seen is null) unseen.Add(r.Id);
                else if (!(seen is JsNumber n && Js.Get(r.El, "rev") is JsNumber cur && n.Value == cur.Value)) changed.Add(r.Id);
            }
            foreach (string id in given.Keys) if (now.All(r => r.Id != id)) gone.Add(id);
            if (unseen.Count + changed.Count + gone.Count == 0) return;
            throw new ToolFailure("stale", "The plan changed since you read it: records you have not seen (" + unseen.Count + "), records with another rev (" + changed.Count + "), records no longer visible (" + gone.Count + "). Read get_version_plan again before replacing; nothing was written.",
                Js.Obj(("notSeen", unseen), ("changed", changed), ("noLongerVisible", gone)));
        }

        private static async Task<JsObject> CopyAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string? sourceFile = ctx.Args.OptionalString("sourceFile");
            string? sourceArchive = ctx.Args.OptionalString("sourceArchive");
            if ((sourceFile is null) == (sourceArchive is null)) throw ToolFailure.Invalid("Give exactly one of 'sourceFile' (a live version) or 'sourceArchive' (an archived version), from list_plan_copy_sources");
            string mode = ctx.Args.OptionalString("mode") ?? "append";
            if (mode != "append" && mode != "replace") throw ToolFailure.Invalid("'mode' must be append or replace");
            JsObject? recordRevs = ctx.Args.OptionalObject("recordRevs");
            string sourcePath;
            if (sourceFile is not null)
            {
                string name = sourceFile.Trim();
                if (name.StartsWith("versions/", System.StringComparison.Ordinal)) name = name.Substring("versions/".Length);
                if (name.Contains('/') || name.Contains('\\') || !name.EndsWith(".json", System.StringComparison.Ordinal)) throw ToolFailure.Invalid("'sourceFile' must be a version file name from list_plan_copy_sources, got '" + sourceFile + "'");
                if (name == file) throw ToolFailure.Invalid("The source is this version itself; pick another version.");
                sourcePath = "versions/" + name;
            }
            else
            {
                sourcePath = sourceArchive!.Trim();
                if (!ArchivePath.IsMatch(sourcePath)) throw ToolFailure.Invalid("'sourceArchive' must be an archive path from list_plan_copy_sources (archive/<year>/<file>.json), got '" + sourceArchive + "'");
            }
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            ComponentIndex lib = await VersionComponentAccess.LibraryAsync(ctx).ConfigureAwait(false);
            VersionComponent comp = VersionComponentAccess.Find(doc, lib, cmpId, "plan");
            JsObject source = VersionTools.RequireVersion(await DataReader.ReadRequiredAsync(ctx.Api, sourcePath, "Source version " + sourcePath).ConfigureAwait(false), sourcePath);
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            CopyPlan copy = PlanCopy.Plan(source, doc, cmpId, comp.Def, id => users.Find(id) is not null, ctx.Rng);
            int existing = PlanRecords.Records(doc, cmpId).Count;
            bool replacing = mode == "replace" && existing > 0;
            if (replacing) CheckSeen(doc, cmpId, recordRevs, existing);
            JsObject preview = copy.Preview;
            if (copy.Adds.Count == 0)
                throw ToolFailure.Invalid("Nothing to copy: the source has no visible records that fit this plan's sections.", Js.Obj(("preview", preview)));
            JsObject result = await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                CopyApplied applied = PlanCopy.Apply(session, cmpId, copy, replacing ? "replace" : "append");
                extras.Set("componentId", cmpId);
                extras.Set("source", sourcePath);
                extras.Set("mode", replacing ? "replace" : "append");
                extras.Set("preview", preview);
                extras.Set("added", applied.Added);
                extras.Set("hidden", applied.Hidden);
                extras.Set("recordIds", Js.StringArray(copy.Adds.Select(a => a.Id)));
                if (mode == "replace" && !replacing) extras.Set("info", "The plan had no records, so replace added the copy without hiding anything.");
            }).ConfigureAwait(false);
            return result;
        }
    }
}
