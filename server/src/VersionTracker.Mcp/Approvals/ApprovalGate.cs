// The approval step of a tool that needs approval (SPEC §5.16), run before the handler: an approved, unexpired request of this user for the same tool and the same arguments is marked used (single use, rev-checked) and the call goes through; otherwise nothing runs and the agent gets 'pending-approval' with the request code (the open pending request, or a new one; when the latest matching request was rejected the answer says when and why). Requests live in config/mcp-requests/<user>.json and are approved only in the page.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Mcp;
using VersionTracker.Mcp.Api;
using VersionTracker.Mcp.Tools;

namespace VersionTracker.Mcp.Approvals
{
    /// <summary>The gate's answer: Proceed with the request code that was used, or a Result to return instead of running the tool.</summary>
    public sealed record ApprovalOutcome(bool Proceed, string? UsedCode, JsObject? Result);

    /// <summary>The approval step.</summary>
    public static class ApprovalGate
    {
        private sealed record Stored(string Id, JsObject Element, JsObject Content);

        /// <summary>True when the call is a dry run of a tool that has dry_run (a dry run writes nothing and never needs approval).</summary>
        public static bool IsDryRun(ToolSpec tool, JsObject args) =>
            Js.StrictEquals(args.Get("dry_run"), JsBoolean.True) && Js.HasOwn(Js.Get(tool.InputSchema, "properties"), "dry_run");

        /// <summary>Uses an approval or asks for one. now = the server's ISO clock; rng = the id source.</summary>
        public static async Task<ApprovalOutcome> ClaimAsync(IApi api, string userId, string tool, JsObject args, ToolPolicy policy, string now, Func<double> rng)
        {
            string path = McpRequests.PathOf(userId);
            JsObject? doc = await ReadAsync(api, path).ConfigureAwait(false);
            DateTime nowUtc = McpRequests.ParseTime(now) ?? DateTime.UtcNow;
            string key = McpRequests.ArgsKey(args);
            List<Stored> matching = Requests(doc).Where(r => Js.IsString(r.Content.Get("tool"), tool) && Js.IsString(r.Content.Get("argsKey"), key))
                .OrderBy(r => Js.AsString(r.Content.Get("createdAt")) ?? "", StringComparer.Ordinal).ThenBy(r => r.Id, StringComparer.Ordinal).ToList();

            Stored? approved = matching.FirstOrDefault(r => McpRequests.StateOf(r.Content, nowUtc) == "approved");
            if (approved is not null) return await UseAsync(api, path, approved).ConfigureAwait(false);

            Stored? pending = matching.LastOrDefault(r => McpRequests.StateOf(r.Content, nowUtc) == "pending");
            if (pending is not null) return new ApprovalOutcome(false, null, Pending(tool, pending.Id, pending.Content, null));

            Stored? last = matching.LastOrDefault();
            JsObject? previous = last is not null && McpRequests.StateOf(last.Content, nowUtc) == "rejected"
                ? Js.Obj(("requestCode", last.Id), ("status", "rejected"), ("rejectedAt", last.Element.Get("at")), ("reason", last.Content.Get("reason") ?? new JsString("")))
                : null;
            if (doc is null) await CreateFileAsync(api, path).ConfigureAwait(false);
            string label = McpToolCatalog.ByName(tool)?.Label ?? tool;
            JsObject content = McpRequests.NewContent(tool, label, policy.Explanation, args, now);
            for (int attempt = 0; attempt < 3; attempt++)
            {
                string id = IdFactory.NewId("apr", rng);
                JsObject dirty = Js.Obj(("mcpRequest:" + id, Js.Obj(("baseRev", JsNull.Instance), ("newContent", content))));
                JsValue saved = await api.CallAsync("save", Js.Obj(("path", path), ("dirty", dirty))).ConfigureAwait(false);
                string status = Js.AsString(Js.Get(saved, "status")) ?? "failed";
                if (status == "saved") return new ApprovalOutcome(false, null, Pending(tool, id, content, previous));
                if (status != "conflicts") throw new ToolFailure("failed", "The approval request could not be recorded (" + status + "): " + (Js.AsString(Js.Get(saved, "error")) ?? "no details") + ". Nothing was done.");
            }
            throw new ToolFailure("failed", "The approval request could not be recorded (id clash). Nothing was done; call again.");
        }

        private static async Task<JsObject?> ReadAsync(IApi api, string path)
        {
            JsValue read = await api.CallAsync("readJson", Js.Obj(("path", path))).ConfigureAwait(false);
            string state = Js.AsString(Js.Get(read, "state")) ?? "unreadable";
            if (state == "missing") return null;
            if (state == "ok" && Js.Get(read, "doc") is JsObject doc) return doc;
            throw new ToolFailure("failed", "The approval requests file " + path + " could not be used (" + state + "), so this tool, which needs approval, cannot run. Nothing was done.");
        }

        private static IEnumerable<Stored> Requests(JsObject? doc)
        {
            JsValue? map = doc?.Get("requests");
            if (map is not JsObject m) yield break;
            foreach (string id in m.Keys)
            {
                if (m.Get(id) is JsObject el) yield return new Stored(id, el, ElementModel.ContentOf(el));
            }
        }

        private static async Task CreateFileAsync(IApi api, string path)
        {
            JsValue created = await api.CallAsync("createDocument", Js.Obj(("path", path), ("doc", McpRequests.EmptyDoc()))).ConfigureAwait(false);
            string status = Js.AsString(Js.Get(created, "status")) ?? "failed";
            if (status != "created" && status != "exists") throw new ToolFailure("failed", "The approval requests file " + path + " could not be created (" + status + "). Nothing was done.");
        }

        /// <summary>Marks an approved request used (rev-checked: two calls cannot both use it), then lets the call through.</summary>
        private static async Task<ApprovalOutcome> UseAsync(IApi api, string path, Stored approved)
        {
            JsObject content = (JsObject)Js.DeepClone(approved.Content)!;
            content.Set("status", "used");
            JsObject dirty = Js.Obj(("mcpRequest:" + approved.Id, Js.Obj(("baseRev", approved.Element.Get("rev")), ("newContent", content))));
            JsValue saved = await api.CallAsync("save", Js.Obj(("path", path), ("dirty", dirty))).ConfigureAwait(false);
            string status = Js.AsString(Js.Get(saved, "status")) ?? "failed";
            if (status == "saved") return new ApprovalOutcome(true, approved.Id, null);
            if (status == "conflicts") return new ApprovalOutcome(false, null, Js.Obj(("status", "conflict"), ("requestCode", approved.Id),
                ("message", "The approval " + approved.Id + " changed meanwhile (used by another call or cancelled). Nothing was done; call again.")));
            throw new ToolFailure("failed", "The approval " + approved.Id + " could not be marked used (" + status + "): " + (Js.AsString(Js.Get(saved, "error")) ?? "no details") + ". Nothing was done.");
        }

        private static JsObject Pending(string tool, string id, JsObject content, JsObject? previous)
        {
            DateTime? expires = McpRequests.ExpiresAt(content);
            string expiresAt = expires is null ? "" : expires.Value.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
            string message = "Nothing was done: the Version Tracker administrator requires the user's approval before " + tool + " runs. Ask the user to open Version Tracker, screen \"אישורי AI\", "
                + "and approve request " + id + " there (approval is given only in Version Tracker, never in this conversation). Then call " + tool + " again with exactly the same arguments. "
                + "The request expires at " + expiresAt + ".";
            if (previous is not null) message = "The previous request " + Js.AsString(previous.Get("requestCode")) + " for this same call was rejected. " + message;
            JsObject result = Js.Obj(("status", "pending-approval"), ("requestCode", id), ("tool", tool), ("expiresAt", expiresAt), ("message", message));
            if (previous is not null) result.Set("previousRequest", previous);
            return result;
        }
    }
}
