// get_settings (stage 1, extended in stage 7; docs/MCP_STAGE7_PLAN.md §2): systems with their owners and team leads, team positions, tags, the two parameters as stored and as in effect, and the rev of each list (the rev the rename / hide / delete tools of the settings take). Display only.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Settings;

namespace VersionTracker.Mcp.Tools.Settings
{
    /// <summary>The settings read tool.</summary>
    public static class SettingsReadTools
    {
        /// <summary>The tool's description.</summary>
        public const string Description = "The settings: systems (id, name, hidden, owners = active owner user ids, teamLeads = team lead user ids, display only), team positions (id, name, hidden: field performers must name visible ones; these are not permission roles), tags, archiveAfterDays and refreshSeconds (as stored: null when missing, and `effective`), limits, and revs = the rev of the systems / tags / positions lists, which rename_*, set_*_hidden and delete_* tools of the settings need.";

        /// <summary>Runs get_settings.</summary>
        public static async Task<JsObject> GetAsync(ToolContext ctx)
        {
            JsObject s = await DataReader.ReadRequiredAsync(ctx.Api, ConfigDefaults.SettingsPath, "Settings").ConfigureAwait(false);
            var products = new JsArray();
            foreach (JsValue p in ListOf(s.Get("products")).Items)
            {
                string pid = Js.ToJsString(Js.Get(p, "id"));
                products.Add(Js.Obj(("id", Js.Get(p, "id")), ("name", Js.Get(p, "name")), ("hidden", Js.Truthy(Js.Get(p, "hidden"))), ("owners", Js.StringArray(Visible(s.Get("owners"), pid))), ("teamLeads", Js.StringArray(Visible(s.Get("leads"), pid)))));
            }
            JsValue? positionsEl = SettingsOps.PositionsOf(s);
            var positions = new JsArray(ListOf(positionsEl).Items.Select(p => (JsValue)Js.Obj(("id", Js.Get(p, "id")), ("name", Js.Get(p, "name")), ("hidden", Js.Truthy(Js.Get(p, "hidden"))))));
            var tags = new JsArray(ListOf(s.Get("tags")).Items.Select(t => (JsValue)Js.Obj(("id", Js.Get(t, "id")), ("name", Js.Get(t, "name")))));
            return Js.Obj(("status", "ok"), ("systems", products), ("positions", positions), ("tags", tags),
                ("archiveAfterDays", s.Get("archiveAfterDays") ?? JsNull.Instance), ("refreshSeconds", s.Get("refreshSeconds") ?? JsNull.Instance),
                ("effective", Js.Obj(("archiveAfterDays", new JsNumber(SettingsOps.GetArchiveAfterDays(s))), ("refreshSeconds", new JsNumber(SettingsOps.GetRefreshSeconds(s))))),
                ("limits", Js.Obj(("minArchiveAfterDays", 1), ("minRefreshSeconds", SettingsOps.MinRefreshSeconds))),
                ("revs", Js.Obj(("systems", RevOf(s.Get("products"))), ("tags", RevOf(s.Get("tags"))), ("positions", RevOf(positionsEl)))));
        }

        /// <summary>The user ids of the non-hidden "prd:usr" entries of a system in an owners / leads map.</summary>
        private static List<string> Visible(JsValue? map, string productId) =>
            map is JsObject people ? people.Keys.Where(k => k.StartsWith(productId + ":", StringComparison.Ordinal) && !Js.Truthy(Js.Get(people.Get(k), "hidden"))).Select(k => k.Substring(productId.Length + 1)).ToList() : new List<string>();

        /// <summary>The list of a list element; empty when the element or its list is missing (a file saved before tags existed has no tags element).</summary>
        private static JsArray ListOf(JsValue? element) => element is JsObject o && o.Get("list") is JsArray a ? a : new JsArray();

        /// <summary>The rev of a list element, null when the element was never written.</summary>
        private static JsValue RevOf(JsValue? element) => element is JsObject o ? o.Get("rev") ?? JsNull.Instance : JsNull.Instance;
    }
}
