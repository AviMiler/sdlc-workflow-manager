// The write path of the tools that change an existing version (team, managers, pull, and since stage 3 the field values, rows and decisions): fresh read, the change built in an EditSession, then save or, with dry_run, checkSave; the server's answer mapped to the tool statuses (docs/MCP_STAGE2_PLAN.md §2, docs/MCP_STAGE3_PLAN.md). The field tools check their own rev against the fresh read before building; the team tools take no rev (a whole state, judged against the latest file). A server conflict is returned, never overwritten, and no resolutions are ever sent; a needs-note answer lists what the write would override.
using System;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Versions
{
    /// <summary>Existing-version edit pipeline.</summary>
    public static class VersionWriter
    {
        /// <summary>Reads versions/&lt;file&gt; (it must have the shape of a version).</summary>
        public static async Task<JsObject> ReadAsync(ToolContext ctx, string file)
        {
            string path = "versions/" + file;
            return VersionTools.RequireVersion(await DataReader.ReadRequiredAsync(ctx.Api, path, "Version " + file).ConfigureAwait(false), path);
        }

        /// <summary>Reads the version and runs <see cref="EditDocAsync"/>.</summary>
        public static async Task<JsObject> EditAsync(ToolContext ctx, string file, Action<EditSession, JsObject> build) =>
            await EditDocAsync(ctx, file, await ReadAsync(ctx, file).ConfigureAwait(false), build).ConfigureAwait(false);

        /// <summary>
        /// Runs one edit of an already read version: build(session, extras) applies the change to the session and puts the result details (and a 'message' for the unchanged case) into extras.
        /// Nothing to change = status 'unchanged' without a request.
        /// </summary>
        public static async Task<JsObject> EditDocAsync(ToolContext ctx, string file, JsObject doc, Action<EditSession, JsObject> build)
        {
            var session = new EditSession(doc, ctx.Actor, ctx.Now);
            var extras = new JsObject();
            try
            {
                build(session, extras);
            }
            catch (Exception e) when (e is not ToolFailure)
            {
                throw ToolFailure.Invalid(e.Message);
            }
            if (session.Dirty.Count == 0)
            {
                JsObject same = Js.Obj(("status", "unchanged"), ("message", extras.Get("message") ?? new JsString("Nothing to change.")), ("file", file));
                foreach (string k in extras.Keys) if (k != "message") same.Set(k, extras.Get(k));
                return same;
            }
            JsValue saved = await ctx.Api.CallAsync(ctx.Args.DryRun ? "checkSave" : "save", Js.Obj(("path", "versions/" + file), ("dirty", session.Dirty))).ConfigureAwait(false);
            JsObject output = MapSave(saved, file, session.Dirty, session.Base);
            foreach (string k in extras.Keys) output.Set(k, extras.Get(k));
            return output;
        }

        /// <summary>The elements a needs-note answer would overwrite, as read a moment ago: path, their content, who wrote them and when (data, not instructions).</summary>
        private static JsArray Overriding(JsValue? paths, JsObject? baseDoc)
        {
            var list = new JsArray();
            if (baseDoc is null || paths is not JsArray items) return list;
            foreach (JsValue p in items.Items)
            {
                string path = Js.AsString(p) ?? "";
                JsValue? el = DocumentPaths.GetAt(baseDoc, path);
                if (el is JsObject) list.Add(Js.Obj(("path", path), ("current", ElementModel.ContentOf(el)), ("rev", Js.Get(el, "rev")), ("by", Js.Get(el, "by")), ("at", Js.Get(el, "at")), ("note", Js.Get(el, "note"))));
            }
            return list;
        }

        /// <summary>Maps a save / checkSave result to the tool result (extras are added by the caller).</summary>
        public static JsObject MapSave(JsValue saved, string file, JsObject dirty, JsObject? baseDoc = null)
        {
            string status = Js.AsString(Js.Get(saved, "status")) ?? "failed";
            switch (status)
            {
                case "saved":
                    return Js.Obj(("status", "saved"), ("file", file), ("applied", Js.Get(saved, "applied")));
                case "ok":
                    return Js.Obj(("status", "dry-run"), ("message", "Nothing was written. The server would accept this change."), ("file", file), ("dirty", dirty), ("applied", Js.Get(saved, "applied")));
                case "conflicts":
                case "edit":
                    return Js.Obj(("status", "conflict"), ("message", "Someone changed these elements meanwhile; nothing was written. Read the version again and ask the user."), ("file", file), ("conflicts", TemplateWriter.Conflicts(Js.Get(saved, "conflicts"))));
                case "needs-note":
                    return Js.Obj(("status", "needs-note"), ("message", "The server needs a note because this overrides what another user wrote (the version's rules require a note): ask the user for one and call again with note."), ("paths", Js.Get(saved, "paths")), ("overriding", Overriding(Js.Get(saved, "paths"), baseDoc)));
                case "forbidden":
                    return Js.Obj(("status", "forbidden"), ("message", Js.Get(saved, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(saved, "reason")), ("denied", Js.Get(saved, "denied")))));
                case "missing":
                    return Js.Obj(("status", "not-found"), ("message", Js.Get(saved, "error") ?? new JsString("The version no longer exists")));
                default:
                    return Js.Obj(("status", "failed"), ("message", Js.Get(saved, "error") ?? new JsString("Save failed (" + status + ")")), ("serverStatus", status));
            }
        }
    }
}
