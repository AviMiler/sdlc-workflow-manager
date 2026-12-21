// What the permanent delete tools share: their ToolSpec (destructive, confirm: true unless dry_run, the readable 'still in use' answer), the stamp of a deletion that takes content with it, and the removal of one option / entry / column / field from a config.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Shared parts of the delete tools.</summary>
    internal static class DeleteSupport
    {
        internal static readonly (string, JsObject) ConfirmArg = ("confirm", Schema.Bool("Must be true to delete (permanent, cannot be restored); ask the user first. Not needed with dry_run"));

        internal static readonly (string, JsObject) StampArg = ("stamp", Schema.Str("The 'stamp' a dry_run of this same call returned; it covers everything that would be deleted, so a change since the dry_run returns 'conflict'. Required unless dry_run"));

        /// <summary>A destructive tool: confirm is checked before anything is read, and a refusal because the item is in use says so.</summary>
        internal static ToolSpec Tool(string name, string title, string description, IEnumerable<(string, JsObject)> props, string[] required, Func<ToolContext, Task<JsObject>> run) =>
            new ToolSpec(name, title, description + " Permanent: needs confirm=true (not with dry_run).",
                Schema.Object(Schema.Props(props.Append(ConfirmArg), Schema.WriteCommon()), required), false, true,
                async c =>
                {
                    TemplateWriter.RequireConfirm(c);
                    return Explain(await run(c).ConfigureAwait(false));
                });

        private static JsObject Explain(JsObject result)
        {
            if (result.Get("verdict") is JsObject verdict && Js.IsString(verdict.Get("reason"), "in-use"))
                result.Set("message", "Still in use, so nothing was deleted. Remove it from the places in verdict.denied first (tell the user which), then delete it.");
            return result;
        }

        /// <summary>
        /// For a deletion that takes content with it in a file that has no file rev: puts the stamp of every deletion entry into the result and, unless dry_run, requires the agent to send it back unchanged.
        /// </summary>
        internal static void CheckStamp(ToolContext c, JsObject dirty, JsObject extras)
        {
            var parts = dirty.Keys.Where(k => dirty.Get(k) is JsObject e && e.Has("stamp")).Select(k => k + "=" + Js.ToJsString(Js.Get(dirty.Get(k), "stamp"))).OrderBy(x => x, StringComparer.Ordinal);
            using SHA256 sha = SHA256.Create();
            string stamp = Convert.ToHexString(sha.ComputeHash(Encoding.UTF8.GetBytes(string.Join(";", parts)))).Substring(0, 16).ToLowerInvariant();
            extras.Set("stamp", stamp);
            if (c.Args.DryRun) return;
            string given = c.Args.OptionalString("stamp") ?? throw ToolFailure.Invalid("'stamp' is required: run this call with dry_run first, show the user what will be deleted, then send the returned stamp");
            if (given != stamp) throw new ToolFailure("conflict", "What would be deleted changed since the dry_run; nothing was deleted. Read it again, ask the user and dry_run again.", Js.Obj(("stamp", stamp)));
        }

        /// <summary>
        /// Takes the part with this id out of a config (entries, options, columns, fields and their nested options) together with the id lists that name it (doneOptions). Changes config in place; false when no part has the id.
        /// </summary>
        internal static bool RemovePart(JsValue? config, string partId)
        {
            if (config is not JsObject o) return false;
            bool found = false;
            foreach (string key in o.Keys.ToList())
            {
                if (o.Get(key) is not JsArray list) continue;
                List<JsValue> kept = list.Items.Where(x => !Js.IsString(x, partId) && !(x is JsObject && Js.IsString(Js.Get(x, "id"), partId))).ToList();
                if (kept.Count != list.Count)
                {
                    found |= list.Items.Any(x => x is JsObject && Js.IsString(Js.Get(x, "id"), partId));
                    o.Set(key, new JsArray(kept));
                }
                foreach (JsValue x in kept) found |= RemovePart(x, partId);
            }
            return found;
        }
    }
}
