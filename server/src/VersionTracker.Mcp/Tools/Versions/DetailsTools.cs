// update_version_details, set_stage_target_date, set_version_rules (docs/MCP_STAGE4_PLAN.md §2): the "עריכת פרטים" drawer of the version page (name, number, system, planned release, Jira, tags, notes: meta.<key> elements; a target date per visible stage: stage:<id>.def) and the version's enforcement rules (release gate mode, note on override: the rules element). Every changed element needs the rev the agent read (a different rev = conflict, never an overwrite; no resolutions). Checked locally: name and number not blank and no duplicate (system, number) pair (as the page does), a real date, an existing system and tags. Who may edit (version.meta.edit, the owner of a new system, version.structure.edit, version.rules.edit) is the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Compute;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The version details tools.</summary>
    public static class DetailsTools
    {
        private static readonly string[] Keys = { "name", "versionNumber", "productId", "plannedRelease", "jiraLink", "tags", "notes" };
        private static readonly JsObject FileProp = Schema.Str("The version file name from list_versions (e.g. prd_a1b2c3d4__4.2.0__ab12.json)");

        /// <summary>The three tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("update_version_details", "Update version details", "Edit the version's details as the page's \"עריכת פרטים\" does: send only the keys to change, among name, versionNumber, productId (a system id), plannedRelease (YYYY-MM-DD, \"\" clears), jiraLink, tags (tag ids, replaces the list) and notes. revs = {key: rev} for every key you send, the rev from get_version details (null only for a detail that was never written); a different rev in the file means someone changed it meanwhile: you get 'conflict' and nothing is written. name and versionNumber cannot be blank, as on the page; the system and tags must exist. Changing the system or number to a pair another version already has = status 'duplicate' with its file, nothing written, as on the page. The system is the server's call (you need to own the new one). A value equal to the current one is unchanged. The status is not a detail: use the lifecycle tools.",
                Schema.Object(Schema.Props(new (string, JsObject)[]
                {
                    ("file", FileProp),
                    ("revs", Js.Obj(("type", "object"), ("additionalProperties", Schema.Rev("The rev of that detail")), ("description", "{key: rev} for each key being changed, as get_version details[key].rev"))),
                    ("name", Schema.Str("Version name")), ("versionNumber", Schema.Str("Version number")), ("productId", Schema.Str("System id (prd_xxxxxxxx, get_settings)")),
                    ("plannedRelease", Schema.Str("Planned release date YYYY-MM-DD, or an empty string to clear")), ("jiraLink", Schema.Str("Jira / Epic link, \"\" clears")),
                    ("tags", Schema.Array("Tag ids (get_settings); replaces the tags", Schema.Str("tag_xxxxxxxx"))), ("notes", Schema.Str("Notes"))
                }, Schema.WriteCommon()), "file", "revs"), false, false, DetailsAsync),
            new ToolSpec("set_stage_target_date", "Set stage target date", "Set (or clear with null) the target date of a visible stage of the version, as the details drawer does. The stage turns overdue after the date while it is not done. rev = the stage's rev from get_version (stages[].rev). Needs the structure permission (the server decides).",
                Schema.Object(Schema.Props(new (string, JsObject)[]
                {
                    ("file", FileProp), ("stageId", Schema.Str("Stage id stg_xxxxxxxx")), ("rev", Schema.Rev("The stage's rev from get_version")),
                    ("targetDate", Js.Obj(("type", new JsArray(new JsValue[] { "string", "null" })), ("description", "YYYY-MM-DD, or null to clear")))
                }, Schema.WriteCommon()), "file", "stageId", "rev", "targetDate"), false, false, StageDateAsync),
            new ToolSpec("set_version_rules", "Set version rules", "The version's own enforcement rules (the rules editor of the structure tab): releaseGate (enforce = incomplete 'block' fields stop the release, warn = the release asks to override, off = no gate) and requireNoteOnOverride (a note is needed to overwrite another user's value). Send one or both. rev = get_version rules.rev.",
                Schema.Object(Schema.Props(new (string, JsObject)[]
                {
                    ("file", FileProp), ("rev", Schema.Rev("The rules' rev from get_version")), ("releaseGate", Schema.Enum("enforce, warn or off", "enforce", "warn", "off")), ("requireNoteOnOverride", Schema.Bool("Require a note when overriding"))
                }, Schema.WriteCommon()), "file", "rev"), false, false, RulesAsync)
        };

        private static JsValue? Current(JsObject doc, string key) => Js.Get(Js.Get(Js.Get(doc, "meta"), key), "value");

        /// <summary>The checked new value of one detail (ToolFailure 'invalid' naming the key).</summary>
        private static JsValue Normalize(string key, JsValue raw, JsObject? settings)
        {
            string Text() => raw is JsString s ? s.Value : throw ToolFailure.Invalid("'" + key + "' must be a string");
            switch (key)
            {
                case "name":
                case "versionNumber":
                    string t = Js.Trim(Text());
                    return t.Length > 0 ? new JsString(t) : throw ToolFailure.Invalid("'" + key + "' cannot be blank");
                case "plannedRelease":
                    string d = Text().Trim();
                    return d.Length == 0 || VersionFactory.IsCalendarDay(d) ? new JsString(d) : throw ToolFailure.Invalid("'plannedRelease' must be a real date as YYYY-MM-DD, or an empty string to clear");
                case "productId":
                    string id = Text();
                    JsArray products = Js.Get(settings?.Get("products"), "list") as JsArray ?? new JsArray();
                    return products.Items.Any(p => Js.IsString(Js.Get(p, "id"), id) && !Js.Truthy(Js.Get(p, "hidden"))) ? new JsString(id) : throw ToolFailure.Invalid("Unknown or hidden system '" + id + "' (get_settings lists the systems)");
                case "tags":
                    if (raw is not JsArray list) throw ToolFailure.Invalid("'tags' must be an array of tag ids");
                    JsArray known = Js.Get(settings?.Get("tags"), "list") as JsArray ?? new JsArray();
                    var tags = new List<string>();
                    foreach (JsValue v in list.Items)
                    {
                        string tag = v is JsString s ? s.Value : "";
                        if (!known.Items.Any(x => Js.IsString(Js.Get(x, "id"), tag))) throw ToolFailure.Invalid("Unknown tag '" + tag + "' (get_settings lists the tags)");
                        if (!tags.Contains(tag)) tags.Add(tag);
                    }
                    return Js.StringArray(tags);
                default:
                    return new JsString(Text());
            }
        }

        private static async Task<JsObject> DetailsAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            JsObject revs = ctx.Args.OptionalObject("revs") ?? throw ToolFailure.Invalid("'revs' is required: {key: rev} for every key you change (get_version details)");
            foreach (string k in revs.Keys) if (!Keys.Contains(k)) throw ToolFailure.Invalid("'revs' names an unknown detail '" + k + "' (" + string.Join(", ", Keys) + ")");
            var wanted = Keys.Where(k => ctx.Args.Has(k)).ToList();
            if (wanted.Count == 0) throw ToolFailure.Invalid("Send at least one of: " + string.Join(", ", Keys));
            foreach (string k in ctx.Args.Raw.Keys) if (k is not ("file" or "revs" or "dry_run" or "note") && !Keys.Contains(k)) throw ToolFailure.Invalid("Unknown argument '" + k + "'");
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            var values = new Dictionary<string, JsValue>();
            foreach (string k in wanted) values[k] = Normalize(k, ctx.Args.Get(k)!, settings);
            List<DirEntry>? others = null;
            if (values.ContainsKey("productId") || values.ContainsKey("versionNumber")) others = await DataReader.LoadDirAsync(ctx.Api, "versions").ConfigureAwait(false);

            JsObject result = await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                var changed = new JsObject();
                var same = new JsArray();
                var warnings = new JsArray();
                foreach (string k in wanted)
                {
                    string path = "meta." + k;
                    JsValue now = values[k];
                    JsValue? cur = Current(session.Base, k);
                    if (ElementModel.ContentEquals(Js.Obj(("value", cur)), Js.Obj(("value", now)))) { same.Add(k); continue; }
                    if (!revs.Has(k)) throw ToolFailure.Invalid("'revs." + k + "' is required: the rev of the detail as get_version returned it (null if it was never written)");
                    JsValue r = revs.Get(k)!;
                    FieldAccess.CheckRev(session.Base, path, r is JsNull ? null : r is JsNumber n && n.Value >= 1 && n.Value == System.Math.Floor(n.Value) ? (int)n.Value : throw ToolFailure.Invalid("'revs." + k + "' must be a whole number >= 1 or null"), "The version's " + k);
                    session.Set(path, Js.Obj(("value", now)), ctx.Args.Note);
                    changed.Set(k, Js.Obj(("from", cur ?? JsNull.Instance), ("to", now)));
                }
                if (changed.Count > 0 && others is not null)
                {
                    string product = Js.ToJsString(Current(session.Working, "productId")), number = Js.ToJsString(Current(session.Working, "versionNumber"));
                    string? dup = VersionFactory.FindDuplicate(others.Where(e => e.File != file).Select(e => new VersionFileEntry(e.File, e.State, e.Doc)), product, number);
                    if (dup is not null && (changed.Has("productId") || changed.Has("versionNumber"))) throw new ToolFailure("duplicate", "A version with this system and number already exists; nothing was written.", Js.Obj(("file", dup)));
                }
                if (changed.Has("jiraLink") && Js.Get(changed.Get("jiraLink"), "to") is JsString link && link.Value.Trim().Length > 0 && !UrlRules.IsWebUrl(link.Value)) warnings.Add("jiraLink is not an http/https web address: the page shows it as plain text, not as a link.");
                if (changed.Has("productId")) warnings.Add("The system changed: who may manage this version (the system's owners) changes with it.");
                if (changed.Count == 0) extras.Set("message", "Every value already matches; nothing to change.");
                extras.Set("changed", changed);
                extras.Set("unchanged", same);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
            if (Js.IsString(result.Get("status"), "saved") && result.Get("changed") is JsObject ch)
            {
                var newRevs = new JsObject();
                foreach (string k in ch.Keys) if (FieldAccess.AppliedRev(result, "meta." + k) is JsValue rv) newRevs.Set(k, rv);
                result.Set("revs", newRevs);
            }
            return result;
        }

        private static async Task<JsObject> StageDateAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string stageId = ctx.Args.Id("stageId", "stg");
            int? rev = ctx.Args.Rev();
            if (!ctx.Args.Raw.Has("targetDate")) throw ToolFailure.Invalid("'targetDate' is required: YYYY-MM-DD, or null to clear it");
            JsValue raw = ctx.Args.Raw.Get("targetDate")!;
            string? date = raw is JsNull ? null : raw is JsString s ? s.Value.Trim() : throw ToolFailure.Invalid("'targetDate' must be a string YYYY-MM-DD or null");
            if (date is not null && !VersionFactory.IsCalendarDay(date)) throw ToolFailure.Invalid("'targetDate' must be a real date as YYYY-MM-DD, or null to clear it");
            string path = "stage:" + stageId + ".def";
            return await VersionWriter.EditAsync(ctx, file, (session, extras) =>
            {
                JsValue? stage = Js.Get(session.Base, "stages") is JsArray list ? list.Items.FirstOrDefault(x => Js.IsString(Js.Get(x, "id"), stageId)) : null;
                if (stage is null || Js.Truthy(Js.Get(Js.Get(stage, "def"), "hidden"))) throw ToolFailure.NotFound("No visible stage " + stageId + " in this version (get_version lists the stages)");
                string? current = VersionState.StageTarget(stage);
                extras.Set("stageId", stageId);
                extras.Set("title", Js.Get(Js.Get(stage, "def"), "title"));
                if (current == date) { extras.Set("targetDate", current is null ? JsNull.Instance : new JsString(current)); extras.Set("message", "The stage already has this target date."); return; }
                FieldAccess.CheckRev(session.Base, path, rev, "The stage");
                session.Patch(path, Js.Obj(("targetDate", date is null ? JsNull.Instance : new JsString(date))), ctx.Args.Note);
                JsValue after = Js.Get(session.Working, "stages") is JsArray l2 ? l2.Items.First(x => Js.IsString(Js.Get(x, "id"), stageId)) : stage;
                extras.Set("previous", current is null ? JsNull.Instance : new JsString(current));
                extras.Set("targetDate", date is null ? JsNull.Instance : new JsString(date));
                extras.Set("overdue", VersionState.IsVersionStageOverdue(session.Working, after, ctx.Now()));
                extras.Set("path", path);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> RulesAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            int? rev = ctx.Args.Rev();
            JsValue? gate = ctx.Args.Get("releaseGate");
            JsValue? note = ctx.Args.Get("requireNoteOnOverride");
            if (gate is null && note is null) throw ToolFailure.Invalid("give releaseGate and/or requireNoteOnOverride");
            return await FieldAccess.EditAsync(ctx, file, (session, extras) =>
            {
                JsValue? el = session.Get("rules");
                JsObject current = Js.Truthy(el) ? ElementModel.ContentOf(el) : new JsObject();
                JsObject next = FieldInput.Rules(current, gate, note);
                if (ElementModel.ContentEquals(current, next)) { extras.Set("message", "The rules already match; nothing to change."); extras.Set("rules", current); return; }
                FieldAccess.CheckRev(session.Base, "rules", rev, "The version's rules");
                session.Set("rules", next, ctx.Args.Note);
                extras.Set("path", "rules");
                extras.Set("previous", current);
                extras.Set("rules", next);
            }).ConfigureAwait(false);
        }
    }
}
