// The shared write path of the component library tools (docs/MCP_STAGE6A_PLAN.md): a fresh read of the component file or the environments file, the change built in an EditSession, then save / createDocument or, with dry_run, checkSave / checkCreate; the server's answer mapped to the tool statuses. Resolutions are never sent: a conflict is returned, never overwritten. Who may write (components.manage) is the server's authorizer; nothing here re-decides it.
using System;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>Library file edit and create pipelines.</summary>
    public static class LibraryWriter
    {
        /// <summary>
        /// Runs one edit of an already read library file: build(session, extras) applies the change and puts result details (and a 'message' for the unchanged case) into extras.
        /// Nothing to change = status 'unchanged' without a request. fileRev, when given, must equal the file's rev ('stale' otherwise: the tools that renumber several parts take it).
        /// </summary>
        public static async Task<JsObject> EditAsync(ToolContext ctx, string path, JsObject doc, int? fileRev, Action<EditSession, JsObject> build)
        {
            if (fileRev is not null && !(doc.Get("rev") is JsNumber r && r.Value == fileRev.Value))
                throw new ToolFailure("stale", "The file changed since you read it (fileRev " + fileRev + ", now " + Js.ToJsString(doc.Get("rev")) + "). Read it again and ask the user; nothing was written.", Js.Obj(("fileRev", doc.Get("rev"))));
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
                JsObject same = Js.Obj(("status", "unchanged"), ("message", extras.Get("message") ?? new JsString("Nothing to change.")), ("file", path), ("fileRev", doc.Get("rev")));
                foreach (string k in extras.Keys) if (k != "message") same.Set(k, extras.Get(k));
                return same;
            }
            JsValue saved = await ctx.Api.CallAsync(ctx.Args.DryRun ? "checkSave" : "save", Js.Obj(("path", path), ("dirty", session.Dirty))).ConfigureAwait(false);
            JsObject output = MapSave(saved, path, session.Dirty);
            foreach (string k in extras.Keys) output.Set(k, extras.Get(k));
            if (output.Get("status") is JsString { Value: "saved" } && extras.Get("path") is JsString p && AppliedRev(output, p.Value) is JsValue rev) output.Set("rev", rev);
            return output;
        }

        /// <summary>Reads the file (it must exist and be readable) and runs <see cref="EditAsync"/>.</summary>
        public static async Task<JsObject> EditFileAsync(ToolContext ctx, string path, string what, int? fileRev, Action<EditSession, JsObject> build) =>
            await EditAsync(ctx, path, await DataReader.ReadRequiredAsync(ctx.Api, path, what).ConfigureAwait(false), fileRev, build).ConfigureAwait(false);

        /// <summary>The new rev of a written path from the server's applied list; null when none.</summary>
        private static JsValue? AppliedRev(JsObject result, string path)
        {
            if (result.Get("applied") is not JsArray applied) return null;
            JsValue? hit = applied.Items.FirstOrDefault(a => Js.IsString(Js.Get(a, "path"), path));
            return hit is null ? null : Js.Get(hit, "rev");
        }

        /// <summary>Throws 'conflict' unless the element at path exists in the file as read, with the given rev (what = "The section" ...).</summary>
        public static void CheckRev(EditSession s, string path, int givenRev, string what)
        {
            JsValue? el = DocumentPaths.GetAt(s.Base, path);
            if (el is not JsObject) throw ToolFailure.NotFound(what + " not found (" + path + ")");
            JsValue? rev = Js.Get(el, "rev");
            if (rev is JsNumber n && n.Value == givenRev) return;
            throw new ToolFailure("conflict", what + " changed since you read it (your rev " + givenRev + ", now " + Js.ToJsString(rev) + "). Read the component again (get_component_definition / list_environments) and ask the user; nothing was written.",
                Js.Obj(("conflicts", new JsArray(new JsValue[] { Js.Obj(("path", path), ("yourRev", givenRev), ("currentRev", rev), ("current", ElementModel.ContentOf(el)), ("by", Js.Get(el, "by")), ("at", Js.Get(el, "at")), ("note", Js.Get(el, "note"))) }))));
        }

        /// <summary>Maps a save / checkSave result to the tool result (extras are added by the caller).</summary>
        public static JsObject MapSave(JsValue saved, string path, JsObject dirty)
        {
            string status = Js.AsString(Js.Get(saved, "status")) ?? "failed";
            switch (status)
            {
                case "saved":
                    return Js.Obj(("status", "saved"), ("file", path), ("fileRev", Js.Get(Js.Get(saved, "doc"), "rev")), ("applied", Js.Get(saved, "applied")));
                case "ok":
                    return Js.Obj(("status", "dry-run"), ("message", "Nothing was written. The server would accept this change."), ("file", path), ("dirty", dirty), ("applied", Js.Get(saved, "applied")));
                case "conflicts":
                case "edit":
                    return Js.Obj(("status", "conflict"), ("message", "Someone changed these elements meanwhile; nothing was written. Read the component again and ask the user."), ("file", path), ("conflicts", TemplateWriter.Conflicts(Js.Get(saved, "conflicts"))));
                case "needs-note":
                    return Js.Obj(("status", "needs-note"), ("message", "The server needs a note for overriding another user's value: ask the user for one and call again with note."), ("paths", Js.Get(saved, "paths")));
                case "forbidden":
                    return Forbidden(saved);
                case "missing":
                    return Js.Obj(("status", "not-found"), ("message", Js.Get(saved, "error") ?? new JsString("The file no longer exists")));
                default:
                    return Js.Obj(("status", "failed"), ("message", Js.Get(saved, "error") ?? new JsString("Save failed (" + status + ")")), ("serverStatus", status));
            }
        }

        private static JsObject Forbidden(JsValue answer) =>
            Js.Obj(("status", "forbidden"), ("message", Js.Get(answer, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(answer, "reason")), ("denied", Js.Get(answer, "denied")))));

        /// <summary>Creates a library file (or, with dry_run, asks checkCreate); extras are merged into a created / dry-run result.</summary>
        public static async Task<JsObject> CreateAsync(ToolContext ctx, string path, JsObject doc, JsObject extras)
        {
            JsValue r = await ctx.Api.CallAsync(ctx.Args.DryRun ? "checkCreate" : "createDocument", Js.Obj(("path", path), ("doc", doc))).ConfigureAwait(false);
            string status = Js.AsString(Js.Get(r, "status")) ?? "failed";
            JsObject output;
            switch (status)
            {
                case "created": output = Js.Obj(("status", "created"), ("file", path), ("fileRev", doc.Get("rev"))); break;
                case "ok": output = Js.Obj(("status", "dry-run"), ("message", "Nothing was created. The server would accept this file (the real call assigns new ids)."), ("file", path), ("document", doc)); break;
                case "forbidden": return Forbidden(r);
                case "exists": return Js.Obj(("status", "failed"), ("message", "A file with this name already exists (" + path + "); call again."));
                default: return Js.Obj(("status", "failed"), ("message", Js.Get(r, "error") ?? new JsString("Create failed (" + status + ")")));
            }
            foreach (string k in extras.Keys) output.Set(k, extras.Get(k));
            return output;
        }
    }
}
