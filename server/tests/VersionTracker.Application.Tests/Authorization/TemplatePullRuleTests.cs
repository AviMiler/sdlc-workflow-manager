// The pull-only right (SPEC 5.2ב, 5.4): a manager of the version or an owner of its system may add exactly what the template gained, and nothing else, without version.structure.edit.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Schema;
using VersionTracker.Domain.Versions;
using Xunit;

namespace VersionTracker.Application.Tests.Authorization
{
    public sealed class TemplatePullRuleTests
    {
        private static readonly Actor Manager = new Actor("usr_mgr00001", "מנהל");
        private static readonly Actor Owner = new Actor("usr_own00001", "אחראי");
        private static readonly Actor Member = new Actor("usr_mem00001", "חבר");
        private const string Now = "2026-12-01T10:00:00.000Z";

        private sealed class FixedIo : IAuthorizerIo
        {
            public Dictionary<string, JsObject> Docs { get; } = new Dictionary<string, JsObject>();

            public Task<ReadOutcome> ReadJsonAsync(string path) => Task.FromResult(Docs.TryGetValue(path, out JsObject? d) ? new ReadOutcome("ok", d) : new ReadOutcome("missing"));

            public Task<IReadOnlyList<DirectoryEntry>> ListAsync(string dir) => Task.FromResult<IReadOnlyList<DirectoryEntry>>(Array.Empty<DirectoryEntry>());
        }

        private static JsObject Json(string text) => (JsObject)JsonReader.Parse(text.Replace('\'', '"'))!;

        private static JsObject TemplateField(string id, bool hidden = false) => Json(
            "{'id':'" + id + "','def':{'rev':3,'by':{'id':'x','name':'x'},'at':'t','note':'','history':[],'type':'text','label':'שדה','requirement':'warn','hidden':" + (hidden ? "true" : "false") + "}," +
            "'access':{'rev':1,'by':{'id':'x','name':'x'},'at':'t','note':'','history':[],'performers':['dev']}}");

        private static readonly JsObject OldStage = Json("{'id':'stg_old00001','def':{'rev':1,'title':'ישן','order':10,'hidden':false},'items':[]}");

        private static JsObject NewStage() => Json("{'id':'stg_new00001','def':{'rev':1,'title':'חדש','order':20,'hidden':false},'items':[]}");

        private static (FixedIo Io, JsObject Version) World()
        {
            var io = new FixedIo();
            io.Docs["config/permissions.json"] = Json("{'schemaVersion':1,'enforcement':'on','roles':{'rev':1,'by':{'id':'s'},'at':'x','note':'','history':[],'list':[]},'positionRoles':{},'memberships':{}}");
            io.Docs["config/users.json"] = Json("{'schemaVersion':1,'users':{'usr_mgr00001':{'name':'מ','status':'active'},'usr_own00001':{'name':'א','status':'active'},'usr_mem00001':{'name':'ח','status':'active'}}}");
            io.Docs["config/settings.json"] = Json("{'schemaVersion':2,'owners':{'prd_a0000001:usr_own00001':{'hidden':false}}}");
            var stage = (JsObject)Js.DeepClone(OldStage)!;
            stage.Set("items", new JsArray(new JsValue[] { TemplateField("itm_new00001") }));
            JsObject added = NewStage();
            added.Set("items", new JsArray(new JsValue[] { TemplateField("itm_new00002") }));
            var hidden = TemplateField("itm_hid00001", true);
            ((JsArray)stage.Get("items")!).Add(hidden);
            var template = Json("{'schemaVersion':3,'id':'tpl_a0000001','rev':5}");
            template.Set("stages", new JsArray(new JsValue[] { stage, added }));
            io.Docs["templates/tpl_a0000001.json"] = template;
            JsObject version = Json(
                "{'schemaVersion':3,'id':'ver_a0000001','origin':{'templateId':'tpl_a0000001'},'meta':{'productId':{'value':'prd_a0000001'},'status':{'value':'development'}}," +
                "'team':{},'managers':{'usr_mgr00001':{'hidden':false}},'stages':[{'id':'stg_old00001','origin':{'templateStageId':'stg_old00001'},'def':{'title':'ישן'},'items':[]}]}");
            return (io, version);
        }

        private static JsObject Add(JsObject content, string? parent = null)
        {
            var entry = Js.Obj(("baseRev", JsNull.Instance), ("newContent", content), ("note", ""));
            if (parent is not null) entry.Set("parent", new JsString(parent));
            return entry;
        }

        private static JsObject Field(string id, Actor actor)
        {
            JsObject source = TemplateField(id);
            return VersionFactory.ItemFromTemplate(source, actor, Now, VersionFactory.PerformersOf(source));
        }

        /// <summary>A whole pull: a new field in the old stage, and the new stage with its field.</summary>
        private static JsObject Pull(Actor actor) => Js.Obj(
            ("item:itm_new00001", Add(Field("itm_new00001", actor), "stg_old00001")),
            ("stage:stg_new00001", Add(VersionFactory.StageFromTemplate(NewStage(), actor, Now))),
            ("item:itm_new00002", Add(Field("itm_new00002", actor), "stg_new00001")));

        private static Task<Verdict> Save(Actor actor, JsObject dirty, FixedIo io, JsObject version) =>
            new PermissionAuthorizer().CheckAsync(new AuthorizationRequest("save", "versions/a.json", actor, dirty, version, null, io));

        [Fact]
        public async Task ManagerAndSystemOwnerMayPull()
        {
            foreach (Actor actor in new[] { Manager, Owner })
            {
                (FixedIo io, JsObject version) = World();
                Verdict v = await Save(actor, Pull(actor), io, version);
                Assert.True(v.Ok, v.Error);
            }
        }

        [Fact]
        public async Task OthersMayNot()
        {
            (FixedIo io, JsObject version) = World();
            Verdict v = await Save(Member, Pull(Member), io, version);
            Assert.False(v.Ok);
            Assert.Equal(3, v.Denied!.Count);
        }

        [Theory]
        [InlineData("def")]
        [InlineData("access")]
        [InlineData("value")]
        [InlineData("extra")]
        [InlineData("parent")]
        public async Task AFieldThatDiffersFromTheTemplateIsRefused(string tamper)
        {
            (FixedIo io, JsObject version) = World();
            JsObject item = Field("itm_new00001", Manager);
            if (tamper == "def") ((JsObject)item.Get("def")!).Set("label", new JsString("אחר"));
            if (tamper == "access") ((JsObject)item.Get("access")!).Set("performers", new JsString("all"));
            if (tamper == "value") ((JsObject)item.Get("value")!).Set("data", Json("{'text':'x'}"));
            if (tamper == "extra") ((JsObject)item.Get("def")!).Set("entries", new JsObject());
            string parent = tamper == "parent" ? "stg_new00001" : "stg_old00001";
            JsObject dirty = Js.Obj(("item:itm_new00001", Add(item, parent)));
            Assert.False((await Save(Manager, dirty, io, version)).Ok);
        }

        [Theory]
        [InlineData("itm_hid00001")]
        [InlineData("itm_zzz00001")]
        public async Task AHiddenOrUnknownTemplateFieldIsRefused(string id)
        {
            (FixedIo io, JsObject version) = World();
            Assert.False((await Save(Manager, Js.Obj(("item:" + id, Add(Field(id, Manager), "stg_old00001"))), io, version)).Ok);
        }

        [Fact]
        public async Task OtherStructureEditsStayRefused()
        {
            (FixedIo io, JsObject version) = World();
            JsObject dirty = Js.Obj(("stageDef:x", Js.Obj(("baseRev", 1), ("newContent", Json("{'title':'x'}")))));
            Assert.False((await Save(Manager, dirty, io, version)).Ok);
            dirty = Js.Obj(("stage:stg_old00001.def", Js.Obj(("baseRev", 1), ("newContent", Json("{'title':'x'}")))));
            Assert.False((await Save(Manager, dirty, io, version)).Ok);
            dirty = Js.Obj(("stage:stg_old00001", Js.Obj(("baseRev", 1), ("deleted", true))));
            Assert.False((await Save(Manager, dirty, io, version)).Ok);
        }

        [Fact]
        public async Task AnUnreadableTemplateWidensNothing()
        {
            (FixedIo io, JsObject version) = World();
            io.Docs.Remove("templates/tpl_a0000001.json");
            Assert.False((await Save(Manager, Pull(Manager), io, version)).Ok);
        }
    }
}
