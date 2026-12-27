// What the version read tools need besides the version files, read through the API once per call: settings (system, tag and position names, system owners), users (names), the risk rule of every readable template (by template id, as the dashboard reads it live), the enforcement mode and the acting user; plus the screen's "my versions" rule and the dashboard row context.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Dashboard;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Users;

namespace VersionTracker.Mcp.Tools.Read
{
    /// <summary>The shared lookups of one version tool call.</summary>
    public sealed class VersionWorld
    {
        private readonly Dictionary<string, JsObject> riskRules;

        private VersionWorld(JsObject? settings, JsObject usersDoc, JsObject user, string enforcement, Dictionary<string, JsObject> riskRules, JsObject? permissions)
        {
            Permissions = permissions;
            Settings = settings;
            UsersDoc = usersDoc;
            User = user;
            Enforcement = enforcement;
            this.riskRules = riskRules;
        }

        /// <summary>The settings document (null when it cannot be read: names fall back to ids).</summary>
        public JsObject? Settings { get; }

        /// <summary>users.json as the identity gate read it.</summary>
        public JsObject UsersDoc { get; }

        /// <summary>The acting user's record.</summary>
        public JsObject User { get; }

        /// <summary>The acting user's id.</summary>
        public string UserId => Js.AsString(User.Get("id"))!;

        /// <summary>config/permissions.json when readable (else null).</summary>
        public JsObject? Permissions { get; }

        /// <summary>on / off / locked.</summary>
        public string Enforcement { get; }

        /// <summary>Settings, users and the enforcement mode only (no templates read: names and owners, not risk rules).</summary>
        public static async Task<VersionWorld> LoadBasicAsync(ToolContext ctx)
        {
            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            ReadDoc perms = await DataReader.ReadAsync(ctx.Api, DataReader.PermissionsPath).ConfigureAwait(false);
            return new VersionWorld(settings, ctx.Gate.UsersDoc!, ctx.Gate.User!, PermissionRules.EnforcementOf(perms.Doc, perms.State), new Dictionary<string, JsObject>(System.StringComparer.Ordinal), perms.Doc);
        }

        /// <summary>Reads settings, the templates' risk rules and the enforcement mode.</summary>
        public static async Task<VersionWorld> LoadAsync(ToolContext ctx)
        {
            JsObject? settings = await DataReader.SettingsAsync(ctx.Api).ConfigureAwait(false);
            ReadDoc perms = await DataReader.ReadAsync(ctx.Api, DataReader.PermissionsPath).ConfigureAwait(false);
            var rules = new Dictionary<string, JsObject>(System.StringComparer.Ordinal);
            foreach (DirEntry e in await DataReader.LoadDirAsync(ctx.Api, "templates").ConfigureAwait(false))
            {
                if (e.State == "ok" && e.Doc?.Get("id") is JsString id && e.File == id.Value + ".json") rules[id.Value] = RiskRules.OfTemplate(e.Doc);
            }
            return new VersionWorld(settings, ctx.Gate.UsersDoc!, ctx.Gate.User!, PermissionRules.EnforcementOf(perms.Doc, perms.State), rules, perms.Doc);
        }

        private static JsValue? NameIn(JsValue? listHolder, JsValue? id)
        {
            JsValue? list = Js.Truthy(listHolder) ? Js.Get(listHolder, "list") : null;
            return (list as JsArray)?.Items.FirstOrDefault(x => Js.StrictEquals(Js.Get(x, "id"), id)) is JsValue hit ? Js.Get(hit, "name") : null;
        }

        /// <summary>settings.productName: the system's name, else the id.</summary>
        public JsValue ProductName(JsValue? id) => (Settings is not null ? NameIn(Settings.Get("products"), id) : null) ?? id ?? JsNull.Instance;

        /// <summary>settings.tagName: the tag's name, '' for a deleted one.</summary>
        public JsValue TagName(JsValue? id) => (Settings is not null ? NameIn(Settings.Get("tags"), id) : null) ?? new JsString("");

        /// <summary>settings.roleName: the position's name, else the id.</summary>
        public JsValue PositionName(string id)
        {
            JsValue? holder = Settings is null ? null : Js.Or(Settings.Get("positions"), () => Settings.Get("roles"));
            return NameIn(holder, new JsString(id)) ?? new JsString(id);
        }

        /// <summary>The dashboard's userName: the user's name, else the id.</summary>
        public string UserName(JsValue? id)
        {
            JsValue? rec = UsersDoc.Get("users") is JsObject map ? JsProps.Get(map, id) : null;
            return Js.Truthy(rec) ? Js.ToJsString(Js.Get(rec, "name")) : Js.ToJsString(id);
        }

        /// <summary>{id, name} of a user.</summary>
        public JsObject UserRef(string id) => Js.Obj(("id", id), ("name", UserName(new JsString(id))));

        /// <summary>The risk rule of a template id (the default for an unknown, hidden or unreadable template).</summary>
        public JsObject RuleFor(string? templateId) => templateId is not null && riskRules.TryGetValue(templateId, out JsObject? r) ? r : RiskRules.OrDefault(null);

        /// <summary>access.mine for one version: enforcement off = every version; locked = none; on = a team member or manager of it, or an owner or team lead of its system.</summary>
        public bool IsMine(JsValue doc) => Enforcement == "off" || (Enforcement == "on" && VersionAccess.IsMine(User, doc, Settings));

        /// <summary>Who can act, for judging whether a position is staffed (UserRules.ActiveCheck over users.json).</summary>
        public System.Func<string, bool>? IsActiveUser => UserRules.ActiveCheck(UsersDoc);

        /// <summary>The team as staffing counts it (a position held only by hidden or inactive users is unstaffed).</summary>
        public TeamIndex StaffingIndex(JsValue doc) => TeamRules.ActiveIndex(TeamRules.TeamIndexOf(doc), IsActiveUser);

        /// <summary>The dashboard row context.</summary>
        public RowContext RowContext() => new RowContext(ProductName, UserName, TagName, id => RuleFor(id), IsMine, IsActiveUser);
    }
}
