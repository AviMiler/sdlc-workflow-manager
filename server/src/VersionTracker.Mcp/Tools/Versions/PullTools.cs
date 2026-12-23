// get_pull_diff and pull_from_template (docs/MCP_STAGE2_PLAN.md §2): what the version's template gained since the version was created, and adding the chosen stages / fields. Same rules as the page's "pull new fields" dialog (TemplatePull = pullDiff / applyPull); the page keeps the pull in the session until "save", the tool saves at once (dry_run previews). An explicit selection is required. The server's authorizer decides: structure edit permission, or a manager of the version (or owner of its system) whose additions match the template; and valid performers.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>The pull tools.</summary>
    public static class PullTools
    {
        private const int MaxIds = 200;
        private static readonly JsObject FileProp = Schema.Str("The version file name from list_versions");

        /// <summary>The two tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("get_pull_diff", "Pull diff", "What the version's template has that the version lacks (as the \"pull new fields from the template\" dialog lists it): new stages with their fields, and new fields in stages the version already has. Per field: id, label, type, and hasValidPerformers (a field whose performers are missing or invalid in the template cannot be pulled; fix the template first). Hidden template stages and fields are left out. Pass the ids to pull_from_template.",
                Schema.Object(new[] { ("file", FileProp) }, "file"), true, false, DiffAsync),
            new ToolSpec("pull_from_template", "Pull from template", "Add chosen new template stages / fields to a version (ids and template links are kept; nothing existing changes). Requires stageIds and/or itemIds from get_pull_diff. stageIds = new stages to add (with all their fields unless itemIds is given); itemIds = fields to add (new fields of existing stages, or the chosen fields of a selected new stage). Fields without valid performers in the template are skipped ('no-performers'), as are fields that would close a dependency cycle with the version's own dependencies ('dependency-cycle'; the rest is added); a chosen field of a stage that was not selected is skipped ('stage-not-selected'). Saved immediately (the page waits for \"save\"): run with dry_run first.",
                Schema.Object(Schema.Props(new (string, JsObject)[]
                {
                    ("file", FileProp),
                    ("stageIds", Schema.Array("New template stage ids (stg_xxxxxxxx) to add", Schema.Str("stg_xxxxxxxx"))),
                    ("itemIds", Schema.Array("Template field ids (itm_xxxxxxxx) to add", Schema.Str("itm_xxxxxxxx")))
                }, Schema.WriteCommon()), "file"), false, false, PullAsync)
        };

        private static async Task<(JsObject Doc, JsObject Template)> LoadAsync(ToolContext ctx, string file)
        {
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            string? templateId = Js.AsString(Js.Get(doc.Get("origin"), "templateId"));
            if (templateId is null || !IdFactory.IsId(templateId, "tpl")) throw new ToolFailure("failed", "The version has no template link (origin.templateId); there is nothing to pull from.", Js.Obj(("file", file)));
            ReadDoc t = await DataReader.ReadAsync(ctx.Api, DataReader.TemplatePath(templateId)).ConfigureAwait(false);
            if (t.State != "ok") throw new ToolFailure("failed", "The version's template cannot be read (" + t.State + "): " + templateId, Js.Obj(("templateId", templateId), ("fileState", t.State)));
            return (doc, t.Doc!);
        }

        private static JsObject Field(JsObject item)
        {
            JsValue? def = item.Get("def");
            bool display = FieldTypeCatalog.IsDisplayOnly(Js.Get(def, "type"));
            return Js.Obj(("id", item.Get("id")), ("label", Js.Get(def, "label") ?? new JsString("")), ("type", Js.Get(def, "type")), ("displayOnly", display), ("hasValidPerformers", !TeamRules.PerformersSpecOf(item).Damaged));
        }

        private static async Task<JsObject> DiffAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            (JsObject doc, JsObject tpl) = await LoadAsync(ctx, file).ConfigureAwait(false);
            PullDiff diff = TemplatePull.Diff(doc, tpl);
            JsValue? tdef = tpl.Get("def");
            return Js.Obj(("status", "ok"), ("file", file), ("templateId", tpl.Get("id")), ("templateName", Js.Get(tdef, "name")), ("isEmpty", diff.IsEmpty),
                ("newStages", new JsArray(diff.Stages.Select(s => (JsValue)Js.Obj(("id", s.Stage.Get("id")), ("title", Js.Get(s.Stage.Get("def"), "title")), ("fields", new JsArray(s.Items.Select(i => (JsValue)Field(i)))))))),
                ("newFields", new JsArray(diff.Items.Select(i =>
                {
                    JsObject f = Field(i.Item);
                    return (JsValue)Js.Obj(("stageId", i.VersionStageId), ("stageTitle", Js.Get(i.Stage.Get("def"), "title")), ("id", f.Get("id")), ("label", f.Get("label")), ("type", f.Get("type")), ("displayOnly", f.Get("displayOnly")), ("hasValidPerformers", f.Get("hasValidPerformers")));
                }))));
        }

        private static List<string>? IdList(ToolArgs args, string key, string prefix)
        {
            JsArray? list = args.OptionalArray(key);
            if (list is null) return null;
            if (list.Count > MaxIds) throw ToolFailure.Invalid("'" + key + "' holds too many ids (max " + MaxIds + ")");
            var ids = new List<string>();
            foreach (JsValue v in list.Items)
            {
                if (!(v is JsString s && IdFactory.IsId(s.Value, prefix))) throw ToolFailure.Invalid("'" + key + "' must hold ids like " + prefix + "_xxxxxxxx");
                if (!ids.Contains(s.Value)) ids.Add(s.Value);
            }
            return ids;
        }

        private static async Task<JsObject> PullAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            List<string>? stageIds = IdList(ctx.Args, "stageIds", "stg");
            List<string>? itemIds = IdList(ctx.Args, "itemIds", "itm");
            if ((stageIds?.Count ?? 0) + (itemIds?.Count ?? 0) == 0) throw ToolFailure.Invalid("Nothing selected: pass stageIds and/or itemIds from get_pull_diff (nothing is pulled by default).");
            (JsObject doc, JsObject tpl) = await LoadAsync(ctx, file).ConfigureAwait(false);
            PullDiff offered = TemplatePull.Diff(doc, tpl);
            var availableStages = offered.Stages.Select(s => Js.ToJsString(s.Stage.Get("id"))).ToList();
            var availableItems = offered.Stages.SelectMany(s => s.Items).Concat(offered.Items.Select(i => i.Item)).Select(i => Js.ToJsString(i.Get("id"))).ToList();
            var unavailable = (stageIds ?? new List<string>()).Where(s => !availableStages.Contains(s)).Concat((itemIds ?? new List<string>()).Where(i => !availableItems.Contains(i))).ToList();
            if (unavailable.Count > 0) throw ToolFailure.Invalid("Not available to pull (already in the version, hidden in the template, or not in the template): " + string.Join(", ", unavailable) + ". Use get_pull_diff. Nothing was written.", Js.Obj(("unavailable", Js.StringArray(unavailable))));
            return await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                PullResult result = TemplatePull.Apply(session, tpl, new PullSelection(stageIds ?? new List<string>(), itemIds), ctx.Actor, ctx.Now());
                extras.Set("addedStages", Js.StringArray(result.AddedStages));
                extras.Set("addedFields", Js.StringArray(result.AddedItems));
                extras.Set("skipped", result.ToJs().Get("skipped"));
                if (result.AddedStages.Count + result.AddedItems.Count == 0) extras.Set("message", "Nothing was added: every chosen field was skipped (see skipped).");
            }).ConfigureAwait(false);
        }
    }
}
