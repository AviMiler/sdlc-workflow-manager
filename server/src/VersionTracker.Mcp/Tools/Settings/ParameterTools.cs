// set_settings_parameters (docs/MCP_STAGE7_PLAN.md §2): the "פרמטרים" card of the settings page: archiveAfterDays (whole days >= 1: released / cancelled versions move to the archive after that many days) and refreshSeconds (>= 5: the page's auto-refresh). Plain numbers in settings.json with no rev: each call sets the given values (no rev; compared with what is in effect, the page's defaults 30 / 30 when a key is missing). Who may do it (settings.manage) is the authorizer's.
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Settings;

namespace VersionTracker.Mcp.Tools.Settings
{
    /// <summary>The parameters tool.</summary>
    public static class ParameterTools
    {
        private static readonly string[] Keys = { "archiveAfterDays", "refreshSeconds" };

        /// <summary>The one tool.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_settings_parameters", "Set settings parameters", "Set the general parameters, as the page's parameters card: archiveAfterDays (a whole number of days >= 1: released and cancelled versions are archived after that many days) and/or refreshSeconds (seconds >= 5: the page's automatic refresh). Send one or both; a value equal to the one in effect is unchanged. No rev needed. Needs settings.manage (the server decides). Applies to every user and every version.",
                Schema.Object(Schema.Props(new (string, JsObject)[]
                {
                    ("archiveAfterDays", Schema.Int("Days before released / cancelled versions are archived (>= 1)", 1)),
                    ("refreshSeconds", Js.Obj(("type", "number"), ("minimum", SettingsOps.MinRefreshSeconds), ("description", "Automatic refresh interval in seconds (>= 5)")))
                }, Schema.WriteCommon())), false, false, SetAsync)
        };

        private static string Problem(string key) => key == "archiveAfterDays" ? "'archiveAfterDays' must be a whole number of days, at least 1" : "'refreshSeconds' must be a number of seconds, at least " + SettingsOps.MinRefreshSeconds;

        private static Task<JsObject> SetAsync(ToolContext ctx)
        {
            foreach (string k in ctx.Args.Raw.Keys) if (k is not ("dry_run" or "note") && System.Array.IndexOf(Keys, k) < 0) throw ToolFailure.Invalid("Unknown argument '" + k + "'");
            var wanted = new List<string>();
            foreach (string k in Keys) if (ctx.Args.Has(k)) wanted.Add(k);
            if (wanted.Count == 0) throw ToolFailure.Invalid("Send archiveAfterDays and/or refreshSeconds");
            return SettingsWriter.EditAsync(ctx, (session, extras) =>
            {
                // each given value is judged as the page does; the one not given is replaced by a valid default so validateParams judges only what was sent
                JsValue archive = ctx.Args.Has("archiveAfterDays") ? ctx.Args.Get("archiveAfterDays")! : new JsNumber(ConfigDefaults.DefaultArchiveAfterDays);
                JsValue refresh = ctx.Args.Has("refreshSeconds") ? ctx.Args.Get("refreshSeconds")! : new JsNumber(ConfigDefaults.DefaultRefreshSeconds);
                foreach (string bad in SettingsOps.ValidateParams(archive, refresh)) throw ToolFailure.Invalid(Problem(bad), Js.Obj(("code", bad)));
                var changed = new JsObject();
                var same = new JsArray();
                foreach (string k in wanted)
                {
                    double next = ((JsNumber)(k == "archiveAfterDays" ? archive : refresh)).Value;
                    double current = k == "archiveAfterDays" ? SettingsOps.GetArchiveAfterDays(session.Base) : SettingsOps.GetRefreshSeconds(session.Base);
                    if (next == current) { same.Add(k); continue; }
                    session.Set(k, new JsNumber(next), ctx.Args.Note);
                    changed.Set(k, Js.Obj(("from", current), ("to", next)));
                }
                extras.Set("changed", changed);
                extras.Set("unchanged", same);
                extras.Set("archiveAfterDays", new JsNumber(SettingsOps.GetArchiveAfterDays(session.Working)));
                extras.Set("refreshSeconds", new JsNumber(SettingsOps.GetRefreshSeconds(session.Working)));
                if (changed.Count == 0) extras.Set("message", "Every value already matches; nothing to change.");
            });
        }
    }
}
