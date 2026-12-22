// The shared write path of the template tools (docs/MCP_PLAN.md §7-§8): fresh read, stale / element-rev checks, the change built in an EditSession, whole-template validation (problems on touched elements block, others come back as warnings; an edit that introduces a dependency deadlock is refused), then save or, with dry_run, checkSave; the server's answer mapped to the tool statuses. Resolutions are never sent: a conflict is returned, never overwritten.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Mcp.Tools.Templates
{
    /// <summary>Template edit pipeline.</summary>
    public static class TemplateWriter
    {
        /// <summary>The failure for a deletion called without confirm.</summary>
        public static void RequireConfirm(ToolContext ctx)
        {
            if (!ctx.Args.DryRun && ctx.Args.OptionalBool("confirm") != true) throw ToolFailure.Invalid("requires confirm: true (this deletes permanently; ask the user first, or run with dry_run)");
        }

        /// <summary>Throws 'conflict' unless the element at path exists in the read file with the given rev.</summary>
        public static void CheckRev(EditSession s, string path, int givenRev, string what)
        {
            JsValue? el = DocumentPaths.GetAt(s.Base, path);
            if (el is not JsObject) throw ToolFailure.NotFound(what + " not found (" + path + ")");
            JsValue? rev = Js.Get(el, "rev");
            if (rev is JsNumber n && n.Value == givenRev) return;
            throw new ToolFailure("conflict", what + " changed since you read it (your rev " + givenRev + ", now " + Js.ToJsString(rev) + "). Read the template again and ask the user; nothing was written.",
                Js.Obj(("conflicts", new JsArray(new JsValue[] { Js.Obj(("path", path), ("yourRev", givenRev), ("currentRev", rev), ("current", ElementModel.ContentOf(el)), ("by", Js.Get(el, "by")), ("at", Js.Get(el, "at")), ("note", Js.Get(el, "note"))) }))));
        }

        /// <summary>The validation scope of a dirty map: the elements a change touches (a field counts with both its def and access).</summary>
        public static HashSet<string> Touched(JsObject dirty)
        {
            var set = new HashSet<string>(StringComparer.Ordinal);
            foreach (string path in dirty.Keys)
            {
                if (Js.Truthy(Js.Get(dirty.Get(path), "deleted"))) continue;
                ParsedPath p = PathGrammar.Parse(path);
                if (p.Kind == "stage" || p.Kind == "stageDef") set.Add("stage:" + p.StageId + ".def");
                else if (p.Kind == "item" || p.Kind == "itemDef" || p.Kind == "itemAccess") { set.Add("item:" + p.ItemId + ".def"); set.Add("item:" + p.ItemId + ".access"); }
                else set.Add(path);
            }
            return set;
        }

        /// <summary>
        /// Runs one template edit: build(session, result) applies the change (and may add ids to result). templateRev, when given, must equal the file rev ('stale' otherwise).
        /// </summary>
        public static async Task<JsObject> EditAsync(ToolContext ctx, string templateId, int? templateRev, Action<EditSession, JsObject> build)
        {
            string path = DataReader.TemplatePath(templateId);
            JsObject doc = await DataReader.ReadRequiredAsync(ctx.Api, path, "Template " + templateId).ConfigureAwait(false);
            if (templateRev is not null && !(doc.Get("rev") is JsNumber r && r.Value == templateRev.Value))
                throw new ToolFailure("stale", "The template changed since you read it (templateRev " + templateRev + ", now " + Js.ToJsString(doc.Get("rev")) + "). Read it again and ask the user; nothing was written.", Js.Obj(("templateRev", doc.Get("rev"))));
            var session = new EditSession(doc, ctx.Actor, ctx.Now);
            var result = new JsObject();
            try
            {
                build(session, result);
            }
            catch (Exception e) when (e is not ToolFailure)
            {
                throw ToolFailure.Invalid(e.Message);
            }
            if (session.Dirty.Count == 0) return Js.Obj(("status", "unchanged"), ("message", "Nothing to change: the template already looks like that."), ("templateId", templateId), ("templateRev", doc.Get("rev")));

            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            Dictionary<string, ComponentInfo> library = await DataReader.LibraryAsync(ctx.Api).ConfigureAwait(false);
            List<TemplateProblem> problems = TemplateValidator.Validate(session.Working, TemplateValidator.PositionsOf(settings), library);
            HashSet<string> touched = Touched(session.Dirty);
            // a stage/field cycle the file already had never blocks an unrelated edit of its elements
            var oldCycles = new HashSet<TemplateProblem>(TemplateValidator.Validate(session.Base, TemplateValidator.PositionsOf(settings), library).Where(p => p.Code == TemplateValidator.MixedCycle));
            // the validator's cycle rule is the one for CHOOSING dependencies; any other edit is judged by the deadlock it would really cause, as in the page
            bool choosesDependencies = ctx.Args.Has("dependsOn");
            List<TemplateProblem> errors = problems.Where(p => touched.Contains(p.Element) && !oldCycles.Contains(p) && (p.Code != TemplateValidator.MixedCycle || choosesDependencies)).ToList();
            errors.AddRange(DependencyCycles.Problems(session.Base, session.Working));
            JsArray warnings = new JsArray(problems.Where(p => !errors.Contains(p)).Select(p => (JsValue)p.ToJs()));
            if (errors.Count > 0)
                return Js.Obj(("status", "invalid"), ("message", "The change would leave the template invalid; nothing was written."), ("problems", new JsArray(errors.Select(p => (JsValue)p.ToJs()))), ("warnings", warnings));

            JsObject body = Js.Obj(("path", path), ("dirty", session.Dirty));
            JsValue saved = await ctx.Api.CallAsync(ctx.Args.DryRun ? "checkSave" : "save", body).ConfigureAwait(false);
            JsObject output = MapSave(saved, templateId, session.Dirty, warnings);
            foreach (string k in result.Keys) output.Set(k, result.Get(k));
            return output;
        }

        /// <summary>Maps a save / checkSave result to the tool result.</summary>
        public static JsObject MapSave(JsValue saved, string templateId, JsObject dirty, JsArray warnings)
        {
            string status = Js.AsString(Js.Get(saved, "status")) ?? "failed";
            switch (status)
            {
                case "saved":
                    return Js.Obj(("status", "saved"), ("templateId", templateId), ("templateRev", Js.Get(Js.Get(saved, "doc"), "rev")), ("applied", Js.Get(saved, "applied")), ("warnings", warnings));
                case "ok":
                    return Js.Obj(("status", "dry-run"), ("message", "Nothing was written. The server would accept this change."), ("templateId", templateId), ("dirty", dirty), ("applied", Js.Get(saved, "applied")), ("warnings", warnings));
                case "conflicts":
                case "edit":
                    return Js.Obj(("status", "conflict"), ("message", "Someone changed these elements meanwhile; nothing was written. Read the template again and ask the user."), ("conflicts", Conflicts(Js.Get(saved, "conflicts"))));
                case "needs-note":
                    return Js.Obj(("status", "needs-note"), ("message", "The server needs a note for overriding another user's value: ask the user for one and call again with note."), ("paths", Js.Get(saved, "paths")));
                case "forbidden":
                    return Js.Obj(("status", "forbidden"), ("message", Js.Get(saved, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(saved, "reason")), ("denied", Js.Get(saved, "denied")))));
                case "missing":
                    return Js.Obj(("status", "not-found"), ("message", Js.Get(saved, "error") ?? new JsString("The template no longer exists")));
                default:
                    return Js.Obj(("status", "failed"), ("message", Js.Get(saved, "error") ?? new JsString("Save failed (" + status + ")")), ("serverStatus", status));
            }
        }

        /// <summary>The save result's conflicts in the tool shape (path, yours, current, by, at, note).</summary>
        internal static JsArray Conflicts(JsValue? list) => new JsArray((list as JsArray ?? new JsArray()).Items.Select(c => (JsValue)Js.Obj(
            ("path", Js.Get(c, "path")), ("yours", Js.Get(c, "mine")), ("yourRev", Js.Get(c, "baseRev")), ("current", Js.Get(c, "theirs")), ("currentRev", Js.Get(c, "theirRev")),
            ("by", Js.Get(c, "by")), ("at", Js.Get(c, "at")), ("note", Js.Get(c, "note")), ("containerGone", Js.Get(c, "orphan")))));
    }
}
