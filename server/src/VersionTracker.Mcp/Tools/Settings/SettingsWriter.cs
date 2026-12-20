// The write path of the settings tools (docs/MCP_STAGE7_PLAN.md §2): fresh read of config/settings.json, the change built in an EditSession from the page's settings model, then save or, with dry_run, checkSave; the server's answer mapped to the tool statuses. Resolutions are never sent: a conflict is returned, never overwritten. Only config/settings.json is ever written (permissions, users and the data folder are not reachable from here).
using System;
using System.Threading.Tasks;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Settings;
using VersionTracker.Domain.Templates;
using VersionTracker.Mcp.Tools.Templates;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Settings
{
    /// <summary>Settings edit pipeline.</summary>
    public static class SettingsWriter
    {
        /// <summary>
        /// Runs one settings edit: build(session, extras) applies the change to the session and puts the result details into extras ('message' for the nothing-to-change case, 'path' of the written element so its new rev is returned).
        /// Nothing to change = status 'unchanged' without a request. A damaged list in the file is 'failed' and the file is not touched.
        /// </summary>
        public static async Task<JsObject> EditAsync(ToolContext ctx, Action<EditSession, JsObject> build)
        {
            JsObject doc = await DataReader.ReadRequiredAsync(ctx.Api, ConfigDefaults.SettingsPath, "Settings").ConfigureAwait(false);
            var session = new EditSession(doc, ctx.Actor, ctx.Now);
            var extras = new JsObject();
            try
            {
                build(session, extras);
            }
            catch (JsTypeError e)
            {
                throw new ToolFailure("failed", "The settings file is damaged (" + e.Message + "); it is not changed. Ask the user to repair config/settings.json.", Js.Obj(("path", ConfigDefaults.SettingsPath)));
            }
            catch (Exception e) when (e is not ToolFailure)
            {
                throw ToolFailure.Invalid(e.Message);
            }
            if (session.Dirty.Count == 0)
            {
                JsObject same = Js.Obj(("status", "unchanged"), ("message", extras.Get("message") ?? new JsString("Nothing to change.")));
                foreach (string k in extras.Keys) if (k != "message" && k != "path") same.Set(k, extras.Get(k));
                return same;
            }
            JsValue saved = await ctx.Api.CallAsync(ctx.Args.DryRun ? "checkSave" : "save", Js.Obj(("path", ConfigDefaults.SettingsPath), ("dirty", session.Dirty))).ConfigureAwait(false);
            JsObject output = MapSave(saved, session.Dirty);
            foreach (string k in extras.Keys) output.Set(k, extras.Get(k));
            if (output.Get("status") is JsString { Value: "saved" } && extras.Get("path") is JsString p && FieldAccess.AppliedRev(output, p.Value) is JsValue rev) output.Set("rev", rev);
            return output;
        }

        /// <summary>Maps a save / checkSave result to the tool result.</summary>
        public static JsObject MapSave(JsValue saved, JsObject dirty)
        {
            string status = Js.AsString(Js.Get(saved, "status")) ?? "failed";
            switch (status)
            {
                case "saved":
                    return Js.Obj(("status", "saved"), ("applied", Js.Get(saved, "applied")));
                case "ok":
                    return Js.Obj(("status", "dry-run"), ("message", "Nothing was written. The server would accept this change."), ("dirty", dirty), ("applied", Js.Get(saved, "applied")));
                case "conflicts":
                case "edit":
                    return Js.Obj(("status", "conflict"), ("message", "Someone changed these settings meanwhile; nothing was written. Read get_settings again and ask the user."), ("conflicts", TemplateWriter.Conflicts(Js.Get(saved, "conflicts"))));
                case "needs-note":
                    return Js.Obj(("status", "needs-note"), ("message", "The server needs a note for overriding another user's value: ask the user for one and call again with note."), ("paths", Js.Get(saved, "paths")));
                case "forbidden":
                    return Js.Obj(("status", "forbidden"), ("message", Js.Get(saved, "error") ?? new JsString("Permission denied")), ("verdict", Js.Obj(("reason", Js.Get(saved, "reason")), ("denied", Js.Get(saved, "denied")))));
                case "missing":
                    return Js.Obj(("status", "not-found"), ("message", Js.Get(saved, "error") ?? new JsString("The settings file no longer exists")));
                default:
                    return Js.Obj(("status", "failed"), ("message", Js.Get(saved, "error") ?? new JsString("Save failed (" + status + ")")), ("serverStatus", status));
            }
        }

        /// <summary>The failure for a page error code of the settings model ('name', 'duplicate', 'unknown', 'id', 'in_use'); what names the thing in the text.</summary>
        public static ToolFailure Problem(SettingsChange change, string what, string? detail = null)
        {
            JsObject code = Js.Obj(("code", change.Error ?? ""));
            return change.Error switch
            {
                "name" => ToolFailure.Invalid("'name' cannot be blank", code),
                "duplicate" => ToolFailure.Invalid("A " + what + " " + (detail is null ? "like this" : "'" + detail + "'") + " already exists", code),
                "unknown" => ToolFailure.NotFound("No such " + what + (detail is null ? "" : " '" + detail + "'") + " (get_settings lists them)"),
                "id" => ToolFailure.Invalid("'" + (detail ?? "id") + "' must be lower-case Latin letters, digits and underscore, starting with a letter (like team_lead)", code),
                "in_use" => ToolFailure.Invalid("The " + what + " is still in use; hide it instead", code),
                _ => ToolFailure.Invalid("The change is not valid (" + change.Error + ")", code)
            };
        }

        /// <summary>The element of a list by id (C# null when absent).</summary>
        public static JsValue? Find(JsArray list, string id)
        {
            foreach (JsValue x in list.Items) if (Js.IsString(Js.Get(x, "id"), id)) return x;
            return null;
        }
    }
}
