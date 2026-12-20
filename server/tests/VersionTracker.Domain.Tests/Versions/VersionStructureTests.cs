// Version structure rules (docs/MCP_STAGE4B_PLAN.md decisions 4-6): ConfigKeep (a saved option, checklist entry or table column is hidden, never lost; a saved column keeps its kind) and VersionStructureValidator (positions already on a saved field are exempt, new ones must exist and be visible, the difference between the problems before and after), over the lived-in version of the template parity fixture (docs.versionRich).
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Versions
{
    public sealed class VersionStructureTests
    {
        // versionRich: stg_00000001 (itm_00000004 text dev, itm_00000005 approval of all qa+dev, itm_00000006 heading), stg_00000002 (itm_00000007 list_table all, itm_00000008 hidden date dev,
        // itm_00000009 select qa, itm_00000010 task with damaged performers), stg_00000003 hidden and empty
        private static JsObject Rich() => Parity.Doc("templates", "versionRich");

        private static readonly Dictionary<string, bool> Positions = new Dictionary<string, bool> { ["qa"] = false, ["dev"] = false, ["ops"] = true };

        private static JsObject Opt(string id, string label, bool hidden = false)
        {
            JsObject o = Js.Obj(("id", id), ("label", label));
            if (hidden) o.Set("hidden", true);
            return o;
        }

        private static JsArray Arr(params JsValue[] items) => new JsArray(items);

        private static JsObject Col(string id, string label, string kind, JsArray? options = null)
        {
            JsObject c = Js.Obj(("id", id), ("label", label), ("kind", kind));
            if (options is not null) c.Set("options", options);
            return c;
        }

        private static string[] Ids(JsValue? list) => ((JsArray)list!).Items.Select(x => Js.AsString(Js.Get(x, "id"))!).ToArray();

        [Fact]
        public void RemovedSavedOptionComesBackHiddenAtItsPlace()
        {
            JsObject saved = Js.Obj(("options", Arr(Opt("opt_a", "A"), Opt("opt_b", "B"), Opt("opt_c", "C"))), ("doneOptions", new JsArray()));
            JsObject next = Js.Obj(("options", Arr(Opt("opt_a", "A"), Opt("opt_c", "C2"), Opt("opt_n", "New"))), ("doneOptions", new JsArray()));
            ConfigKeepResult r = ConfigKeep.Apply("select", saved, next);
            Assert.Equal(new[] { "opt_a", "opt_b", "opt_c", "opt_n" }, Ids(r.Config.Get("options")));
            JsValue restored = ((JsArray)r.Config.Get("options")!)[1];
            Assert.True(Js.Truthy(Js.Get(restored, "hidden")));
            Assert.Equal("B", Js.AsString(Js.Get(restored, "label")));
            Assert.Equal("C2", Js.AsString(Js.Get(((JsArray)r.Config.Get("options")!)[2], "label")));
            Assert.Equal(new KeptEntry("options", "opt_b", "B"), Assert.Single(r.Kept));
            Assert.Empty(r.Problems);
            Assert.Equal(3, ((JsArray)next.Get("options")!).Count); // the input is not changed
        }

        [Fact]
        public void NothingIsKeptWhenNothingSavedWasRemoved()
        {
            JsObject saved = Js.Obj(("options", Arr(Opt("opt_a", "A"))));
            ConfigKeepResult same = ConfigKeep.Apply("multiselect", saved, Js.Obj(("options", Arr(Opt("opt_a", "A"), Opt("opt_x", "X")))));
            Assert.Empty(same.Kept);
            Assert.Equal(new[] { "opt_a", "opt_x" }, Ids(same.Config.Get("options")));
            ConfigKeepResult hiddenByAgent = ConfigKeep.Apply("select", saved, Js.Obj(("options", Arr(Opt("opt_a", "A", true), Opt("opt_x", "X")))));
            Assert.Empty(hiddenByAgent.Kept);
            Assert.True(Js.Truthy(Js.Get(((JsArray)hiddenByAgent.Config.Get("options")!)[0], "hidden")));
            Assert.Empty(ConfigKeep.Apply("text", Js.Obj(("pattern", "")), Js.Obj(("pattern", "^a"))).Kept);
            Assert.Empty(ConfigKeep.Apply("task", null, new JsObject()).Kept);
            Assert.Empty(ConfigKeep.Apply("nope", saved, new JsObject()).Kept);
        }

        [Fact]
        public void AnEntryTheCleanerDroppedOrAMissingListAlsoComesBack()
        {
            JsObject saved = Js.Obj(("entries", Arr(Opt("ent_a", "A"), Opt("ent_b", "B", true))));
            ConfigKeepResult r = ConfigKeep.Apply("checklist", saved, Js.Obj(("entries", Arr(Opt("ent_n", "N")))));
            Assert.Equal(new[] { "ent_a", "ent_b", "ent_n" }, Ids(r.Config.Get("entries")));
            Assert.All(((JsArray)r.Config.Get("entries")!).Items.Take(2), x => Assert.True(Js.Truthy(Js.Get(x, "hidden"))));
            ConfigKeepResult none = ConfigKeep.Apply("checklist", saved, new JsObject());
            Assert.Equal(new[] { "ent_a", "ent_b" }, Ids(none.Config.Get("entries")));
            Assert.Equal(new KeptEntry("entries", "ent_a", "A"), Assert.Single(none.Kept)); // ent_b was hidden already
        }

        [Fact]
        public void TableColumnsAndTheirOptionsAreKeptAndTheKindIsLocked()
        {
            JsObject saved = Js.Obj(("minRows", 1), ("columns", Arr(Col("col_a", "שם", "text"), Col("col_s", "שלב", "select", Arr(Opt("opt_1", "א"), Opt("opt_2", "ב"))), Col("col_n", "כמות", "number"))));
            JsObject next = Js.Obj(("minRows", 1), ("columns", Arr(Col("col_s", "שלב", "select", Arr(Opt("opt_1", "א"))), Col("col_n", "כמות", "number"))));
            ConfigKeepResult r = ConfigKeep.Apply("list_table", saved, next);
            Assert.Equal(new[] { "col_a", "col_s", "col_n" }, Ids(r.Config.Get("columns")));
            JsArray cols = (JsArray)r.Config.Get("columns")!;
            Assert.True(Js.Truthy(Js.Get(cols[0], "hidden")));
            Assert.Equal(new[] { "opt_1", "opt_2" }, Ids(Js.Get(cols[1], "options")));
            Assert.True(Js.Truthy(Js.Get(((JsArray)Js.Get(cols[1], "options")!)[1], "hidden")));
            Assert.Contains(new KeptEntry("columns", "col_a", "שם"), r.Kept);
            Assert.Contains(new KeptEntry("columns.col_s.options", "opt_2", "ב"), r.Kept);
            Assert.Empty(r.Problems);

            JsObject kindChanged = Js.Obj(("minRows", 1), ("columns", Arr(Col("col_a", "שם", "number"), Col("col_s", "שלב", "select", Arr(Opt("opt_1", "א"), Opt("opt_2", "ב"))), Col("col_n", "כמות", "number"))));
            string problem = Assert.Single(ConfigKeep.Apply("list_table", saved, kindChanged).Problems);
            Assert.Contains("col_a", problem);
            Assert.Contains("cannot change", problem);
        }

        [Fact]
        public void KeptConfigPassesTheFieldConfigValidation()
        {
            JsObject saved = Js.Obj(("options", Arr(Opt("opt_a", "A"), Opt("opt_b", "B"))), ("doneOptions", new JsArray()));
            JsObject cleaned = FieldConfigRules.Clean("select", Js.Obj(("options", Arr(Opt("opt_b", "B"))), ("doneOptions", new JsArray())));
            ConfigKeepResult r = ConfigKeep.Apply("select", saved, cleaned);
            Assert.Empty(FieldConfigRules.Validate("select", r.Config));
            JsObject blanked = FieldConfigRules.Clean("select", Js.Obj(("options", Arr(Opt("opt_a", "  "), Opt("opt_b", "B"))), ("doneOptions", new JsArray())));
            Assert.Equal(new[] { "opt_a", "opt_b" }, Ids(ConfigKeep.Apply("select", saved, blanked).Config.Get("options")));
        }

        private static List<string> Run(JsObject doc, JsObject saved) =>
            VersionStructureValidator.Validate(doc, VersionStructureValidator.SavedPositions(saved), Positions).Select(p => p.Element + " " + p.Code).OrderBy(x => x, System.StringComparer.Ordinal).ToList();

        private static void SetPerformers(JsObject doc, string id, JsValue performers) =>
            ((JsObject)Js.Get(DocumentPaths.FindItem(doc, id)!.Item, "access")!).Set("performers", performers);

        [Fact]
        public void TheLivedInVersionOnlyFlagsItsDamagedPerformers()
        {
            JsObject doc = Rich();
            Assert.Equal(new[] { "item:itm_00000010.access performers" }, Run(doc, doc));
        }

        [Fact]
        public void NewPositionsMustExistAndBeVisibleButSavedOnesAreExempt()
        {
            JsObject saved = Rich();
            SetPerformers(saved, "itm_00000004", Js.StringArray(new[] { "ops", "gone" })); // already on the field: a hidden position and one that no longer exists
            JsObject doc = (JsObject)Js.DeepClone(saved)!;
            Assert.Equal(new[] { "item:itm_00000010.access performers" }, Run(doc, saved));
            SetPerformers(doc, "itm_00000004", Js.StringArray(new[] { "ops", "gone", "qa" })); // adding a visible one keeps the old exempt
            Assert.Equal(new[] { "item:itm_00000010.access performers" }, Run(doc, saved));
            SetPerformers(doc, "itm_00000004", Js.StringArray(new[] { "ops", "fresh" }));
            Assert.Equal(new[] { "item:itm_00000004.access unknown-position", "item:itm_00000010.access performers" }, Run(doc, saved));
            // against a saved field that lists dev only, both ops (hidden) and fresh (unknown) are new
            Assert.Equal(new[] { "item:itm_00000004.access hidden-position", "item:itm_00000004.access unknown-position", "item:itm_00000010.access performers" }, Run(doc, Rich()).ToArray());
        }

        [Fact]
        public void ACopyKeepsItsSourcesPositionsThroughTheExemptFunction()
        {
            JsObject saved = Rich();
            SetPerformers(saved, "itm_00000004", Js.StringArray(new[] { "ops" }));
            JsObject doc = (JsObject)Js.DeepClone(saved)!;
            JsObject copy = (JsObject)Js.DeepClone(DocumentPaths.FindItem(doc, "itm_00000004")!.Item)!;
            copy.Set("id", "itm_copy0001");
            ((JsArray)Js.Get(DocumentPaths.FindStage(doc, new JsString("stg_00000001")), "items")!).Add(copy);
            var bare = VersionStructureValidator.SavedPositions(saved);
            Assert.Contains("item:itm_copy0001.access hidden-position", VersionStructureValidator.Validate(doc, bare, Positions).Select(p => p.Element + " " + p.Code));
            ISet<string>? source = bare("itm_00000004");
            Assert.DoesNotContain("item:itm_copy0001.access hidden-position", VersionStructureValidator.Validate(doc, id => bare(id) ?? (id == "itm_copy0001" ? source : null), Positions).Select(p => p.Element + " " + p.Code));
        }

        [Fact]
        public void NewProblemsAreTheOnesNotThereBefore()
        {
            JsObject before = Rich();
            JsObject after = (JsObject)Js.DeepClone(before)!;
            ((JsObject)Js.Get(DocumentPaths.FindItem(after, "itm_00000004")!.Item, "def")!).Set("label", "");
            ((JsObject)Js.Get(DocumentPaths.FindItem(after, "itm_00000009")!.Item, "def")!).Set("dependsOn", Arr(Js.Obj(("itemId", "itm_00000008"), ("mode", "warn")))); // the hidden date
            List<TemplateProblem> b = VersionStructureValidator.Validate(before, VersionStructureValidator.SavedPositions(before), Positions);
            List<TemplateProblem> a = VersionStructureValidator.Validate(after, VersionStructureValidator.SavedPositions(before), Positions);
            List<string> added = VersionStructureValidator.NewProblems(b, a).Select(p => p.Element + " " + p.Code).ToList();
            Assert.Contains("item:itm_00000004.def field", added);
            Assert.Contains("item:itm_00000009.def dependency", added);
            Assert.DoesNotContain(added, x => x.StartsWith("item:itm_00000010"));
            Assert.Empty(VersionStructureValidator.NewProblems(b, b));
        }
    }
}
