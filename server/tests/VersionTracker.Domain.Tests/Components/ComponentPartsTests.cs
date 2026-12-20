// Unit tests of the block list rules the MCP tools apply and that have no model function in JS (the builder's editors hold them): the status, field and column list edits of a block (a saved entry is hidden, never dropped; a saved type or kind is fixed; names and limits) and the order changes of a move.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Domain.Tests.Components
{
    public sealed class ComponentPartsTests
    {
        private static JsObject S(string? id, string label, bool? hidden = null)
        {
            JsObject o = Js.Obj(("label", label));
            if (id is not null) o.Set("id", id);
            if (hidden is not null) o.Set("hidden", hidden.Value);
            return o;
        }

        private static JsArray Saved() => new JsArray(new JsValue[]
        {
            Js.Obj(("id", "sts_aaaa0001"), ("label", "לא בוצע")),
            Js.Obj(("id", "sts_aaaa0002"), ("label", "בוצע")),
            Js.Obj(("id", "sts_aaaa0003"), ("label", "ישן"), ("hidden", true))
        });

        private static string[] Ids(ListEditResult r) => r.List.Items.Select(x => Js.AsString(Js.Get(x, "id"))!).ToArray();

        [Fact]
        public void ASavedStatusLeftOutStaysHiddenAtItsPlace()
        {
            ListEditResult r = ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0002", "בוצע"), S("sts_aaaa0001", "לא בוצע") });
            Assert.Empty(r.Problems);
            Assert.Equal(new[] { "sts_aaaa0002", "sts_aaaa0001", "sts_aaaa0003" }, Ids(r));
            Assert.Empty(r.Kept); // the one left out was already hidden: kept silently
            r = ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "לא בוצע") });
            Assert.Equal(new[] { "sts_aaaa0001", "sts_aaaa0002", "sts_aaaa0003" }, Ids(r));
            Assert.Equal("sts_aaaa0002", r.Kept.Single().Id);
            Assert.True(Js.Truthy(Js.Get(r.List[1], "hidden")));
        }

        [Fact]
        public void StatusesAreIdAndLabelAndAnEmptyListMeansNoStatusColumn()
        {
            var seq = new Queue<double>(Enumerable.Repeat(0.1, 8));
            ListEditResult r = ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0002", " בוצע! "), S(null, "  חדש ") }, seq.Dequeue);
            Assert.Empty(r.Problems);
            JsObject Of(string label) => (JsObject)r.List.Items.Single(x => Js.IsString(Js.Get(x, "label"), label));
            Assert.False(Of("בוצע!").Has("hidden"));
            Assert.StartsWith("sts_", Js.AsString(Of("חדש").Get("id")));
            Assert.Equal(new[] { "id", "label" }, Of("חדש").Keys.ToArray());
            Assert.True(Js.Truthy(Of("לא בוצע").Get("hidden"))); // left out: kept, hidden
            Assert.Empty(ComponentParts.ApplyStatuses(null, Array.Empty<JsObject>()).Problems);
            Assert.Empty(ComponentParts.ApplyStatuses(null, Array.Empty<JsObject>()).List.Items);
        }

        [Fact]
        public void TheStatusProblemsAreReported()
        {
            Assert.Contains("לכל סטטוס חייב להיות שם", ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "  ") }).Problems);
            Assert.Contains(ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "א"), S("sts_aaaa0001", "ב") }).Problems, p => p.Contains("twice"));
            Assert.Contains(ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_zzzz0009", "א") }).Problems, p => p.Contains("does not exist"));
            Assert.Contains(ComponentParts.ApplyStatuses(Saved(), new[] { S(null, new string('x', 201)) }).Problems, p => p.Contains("at most 200"));
            JsObject[] many = Enumerable.Range(0, 51).Select(i => S(null, "s" + i)).ToArray();
            Assert.Contains(ComponentParts.ApplyStatuses(new JsArray(), many, new Random(1).NextDouble).Problems, p => p.Contains("at most 50"));
        }

        private static JsObject F(string? id, string label, string? type = null, JsArray? options = null)
        {
            JsObject o = Js.Obj(("label", label));
            if (id is not null) o.Set("id", id);
            if (type is not null) o.Set("type", type);
            if (options is not null) o.Set("options", options);
            return o;
        }

        private static JsArray Opts(params string[] ids) => new JsArray(ids.Select(id => (JsValue)Js.Obj(("id", id), ("label", id))));

        private static JsArray SavedFields() => new JsArray(new JsValue[]
        {
            Js.Obj(("id", "fld_aaaa0001"), ("label", "הערות"), ("type", "textarea"), ("wide", true)),
            Js.Obj(("id", "fld_aaaa0002"), ("label", "שלב"), ("type", "select"), ("wide", false), ("options", Opts("opt_aaaa0001", "opt_aaaa0002")))
        });

        [Fact]
        public void FieldsKeepTheirTypeWideAndOptions()
        {
            var seq = new Queue<double>(Enumerable.Repeat(0.2, 8));
            ListEditResult r = ComponentParts.ApplyFields(SavedFields(), new[] { F("fld_aaaa0002", "שלב", options: Opts("opt_aaaa0001")), F(null, " חדש ", "textarea") }, seq.Dequeue);
            Assert.Empty(r.Problems);
            JsObject pick = (JsObject)r.List.Items.Single(x => Js.IsString(Js.Get(x, "id"), "fld_aaaa0002"));
            Assert.Equal(new[] { "fld_aaaa0001", "fld_aaaa0002" }, Ids(r).Take(2)); // the field left out keeps its old place
            Assert.Equal("select", Js.AsString(pick.Get("type")));
            Assert.True(Js.Truthy(Js.Get(((JsArray)pick.Get("options")!)[1], "hidden"))); // a saved option left out stays hidden
            Assert.Contains(r.Kept, k => k.Id == "opt_aaaa0002" && k.List == "fields.fld_aaaa0002.options");
            JsObject added = (JsObject)r.List.Items.Single(x => Js.IsString(Js.Get(x, "label"), "חדש"));
            Assert.True(Js.Truthy(added.Get("wide"))); // a new long text takes the full row
            Assert.True(Js.Truthy(Js.Get(r.List.Items.Single(x => Js.IsString(Js.Get(x, "id"), "fld_aaaa0001")), "hidden"))); // left out: hidden
            Assert.Contains(r.Kept, k => k.Id == "fld_aaaa0001" && k.List == "fields");
        }

        [Fact]
        public void TheFieldProblemsAreReported()
        {
            Assert.Contains(ComponentParts.ApplyFields(SavedFields(), new[] { F("fld_aaaa0001", "x", "text") }).Problems, p => p.Contains("cannot change"));
            Assert.Contains(ComponentParts.ApplyFields(null, new[] { F(null, "x", "approval") }).Problems, p => p.Contains("unknown type"));
            Assert.Contains(ComponentParts.ApplyFields(null, new[] { F(null, "x") }).Problems, p => p.Contains("unknown type"));
            Assert.Contains(ComponentParts.ApplyFields(null, new[] { F(null, "x", "text", Opts("opt_aaaa0001")) }).Problems, p => p.Contains("only a select"));
            Assert.Contains("לכל שדה חייב להיות שם", ComponentParts.ApplyFields(null, new[] { F(null, " ", "text") }).Problems);
            JsObject[] many = Enumerable.Range(0, 101).Select(i => F(null, "f" + i, "text")).ToArray();
            Assert.Contains(ComponentParts.ApplyFields(null, many, new Random(2).NextDouble).Problems, p => p.Contains("at most 100"));
        }

        private static JsValue Col(string id, string label, string kind) => Js.Obj(("id", id), ("label", label), ("kind", kind));

        [Fact]
        public void ColumnsKeepTheSavedOnesAndTheirKind()
        {
            var saved = new JsArray(new[] { Col("col_aaaa0001", "שם", "text"), Col("col_aaaa0002", "בוצע", "bool") });
            ListEditResult r = ComponentParts.ApplyColumns(saved, new JsArray(new[] { Col("col_aaaa0001", "שם חדש", "text") }));
            Assert.Empty(r.Problems);
            Assert.Equal(new[] { "col_aaaa0001", "col_aaaa0002" }, Ids(r));
            Assert.True(Js.Truthy(Js.Get(r.List[1], "hidden")));
            Assert.NotEmpty(ComponentParts.ApplyColumns(saved, new JsArray(new[] { Col("col_aaaa0002", "בוצע", "text") })).Problems);
            Assert.Contains(ComponentParts.ApplyColumns(null, new JsArray(new[] { Col("col_aaaa0009", "x", "url") })).Problems, p => p.Contains("unknown kind"));
            Assert.Empty(ComponentParts.ApplyColumns(null, new JsArray(new[] { Col("col_aaaa0009", "x", "bool") })).Problems);
        }

        [Fact]
        public void AMoveRenumbersTheVisiblePartsAndWritesOnlyTheChanged()
        {
            var visible = new List<(string, double)> { ("a", 10), ("b", 20), ("c", 30) };
            Assert.Empty(ComponentParts.Move(visible, "a", 0));
            Assert.Empty(ComponentParts.Move(new List<(string, double)> { ("a", 10), ("b", 15), ("c", 30) }, "b", 1)); // already there: nothing is renumbered
            Assert.Equal(new[] { ("b", 10.0), ("c", 20.0), ("a", 30.0) }, ComponentParts.Move(visible, "a", 2).Select(x => (x.Id, x.Order)));
            Assert.Equal(new[] { ("c", 10.0), ("a", 20.0), ("b", 30.0) }, ComponentParts.Move(visible, "c", 0).Select(x => (x.Id, x.Order)));
            Assert.Equal(new[] { ("b", 10.0), ("a", 20.0) }, ComponentParts.Move(visible, "b", 0).Select(x => (x.Id, x.Order)));
            Assert.Equal(new[] { ("b", 10.0), ("c", 20.0), ("a", 30.0) }, ComponentParts.Move(visible, "a", 99).Select(x => (x.Id, x.Order))); // clamped
            Assert.Equal(new[] { ("a", 20.0) }, ComponentParts.Move(new List<(string, double)> { ("a", 10), ("b", 10) }, "b", 0).Select(x => (x.Id, x.Order))); // a tie is pulled apart
            Assert.Throws<ArgumentException>(() => ComponentParts.Move(visible, "zzz", 0));
        }
    }
}
