// Parity: the settings model (add / rename / hide systems, tags and positions, delete tag and position with the usage guard, the id of a new position, position path, parameter readers and validation, the reference counts) matches js/model/settings.js case by case, damaged documents included (fixture: tools/parity/settingsCases.js).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Settings;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Sdk;

namespace VersionTracker.Domain.Tests.Settings
{
    public sealed class SettingsParityTests
    {
        private const string File = "settings";

        public static IEnumerable<object[]> Cases => Parity.Rows(File);

        private static JsObject Section(string section, string name) => (JsObject)Js.DeepClone(((JsObject)Parity.Load(File).Get(section)!).Get(name))!;

        /// <summary>The settings document a parameter case describes: a docName case reads the stored document, an input case wraps the one value (absent = the key is missing).</summary>
        private static JsValue? ParamSettings(JsObject c, string key)
        {
            if (c.Get("docName") is JsString n) return Parity.Doc(File, n.Value);
            var o = new JsObject();
            if (c.Has("input")) o.Set(key, c.Get("input"));
            return o;
        }

        [Theory]
        [MemberData(nameof(Cases))]
        public void MatchesJs(int index, string label)
        {
            JsObject c = Parity.Case(File, index);
            JsValue? A(string k) => c.Get(k);
            string fn = Js.AsString(A("fn"))!;
            var rand = new Queue<double>((A("rand") as JsArray)?.Items.Select(Js.ToNumber) ?? Enumerable.Empty<double>());
            JsObject? Doc() => A("docName") is JsString n ? Parity.Doc(File, n.Value) : null;
            string Id() => Js.AsString(A("id")) ?? "";
            bool Hidden() => Js.Truthy(A("hidden"));
            RoleUsage? Usage() => A("usage") is JsObject u ? new RoleUsage((int)Js.ToNumber(u.Get("users")), (int)Js.ToNumber(u.Get("templates")), (int)Js.ToNumber(u.Get("versions"))) : null;
            IEnumerable<JsObject> Names(string key) => ((JsArray)A(key)!).Items.Select(n => Section("refs", Js.AsString(n)!));
            Parity.Check(c, () => fn switch
            {
                "addProduct" => SettingsOps.AddProduct(Doc(), Js.AsString(A("name")), rand.Dequeue).ToJs(),
                "addTag" => SettingsOps.AddTag(Doc(), Js.AsString(A("name")), rand.Dequeue).ToJs(),
                "renameProduct" => SettingsOps.RenameProduct(Doc(), Id(), Js.AsString(A("name"))).ToJs(),
                "renameTag" => SettingsOps.RenameTag(Doc(), Id(), Js.AsString(A("name"))).ToJs(),
                "renameRole" => SettingsOps.RenameRole(Doc(), Id(), Js.AsString(A("name"))).ToJs(),
                "setProductHidden" => SettingsOps.SetProductHidden(Doc(), Id(), Hidden()).ToJs(),
                "setRoleHidden" => SettingsOps.SetRoleHidden(Doc(), Id(), Hidden()).ToJs(),
                "deleteTag" => SettingsOps.DeleteTag(Doc(), Id()).ToJs(),
                "deleteRole" => SettingsOps.DeleteRole(Doc(), Id(), Usage()).ToJs(),
                "addRole" => SettingsOps.AddRole(Doc(), Js.AsString(A("id")), Js.AsString(A("name"))).ToJs(),
                "newPositionId" => new JsString(SettingsOps.NewPositionId(Doc(), ((JsArray)A("alsoTaken")!).Items, rand.Dequeue)),
                "positionsOf" => SettingsOps.PositionsOf(Doc()),
                "positionsPath" => new JsString(SettingsOps.PositionsPath(Doc())),
                "tagsOf" => SettingsOps.TagsOf(Doc()),
                "getArchiveAfterDays" => new JsNumber(SettingsOps.GetArchiveAfterDays(ParamSettings(c, "archiveAfterDays"))),
                "getRefreshSeconds" => new JsNumber(SettingsOps.GetRefreshSeconds(ParamSettings(c, "refreshSeconds"))),
                "validateParams" => Js.StringArray(SettingsOps.ValidateParams(A("archiveAfterDays"), A("refreshSeconds"))),
                "ownerPath" => new JsString(SettingsOps.OwnerPath(Js.AsString(A("productId"))!, Js.AsString(A("userId"))!)),
                "ownerContent" => SettingsOps.OwnerContent(Hidden()),
                "docUsesRole" => new JsNumber(SettingsOps.UsageOf(Id(), null, new JsObject[0], new[] { Section("refs", Js.AsString(A("refName"))!) }).Versions),
                "roleUsage" => SettingsOps.UsageOf(Id(), A("usersName") is JsString u ? Section("users", u.Value) : null, Names("templates"), Names("versions")).ToJs(),
                _ => throw new XunitException("unknown fn " + fn)
            }, label);
            Assert.Empty(rand);
        }
    }
}
