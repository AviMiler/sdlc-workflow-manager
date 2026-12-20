// Unit tests of the library part rules that have no model function in JS (the editors hold them): the status list edit (a saved status is hidden, never dropped; at least one visible; names), the section column checks, and the order changes of a move.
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
        private static JsObject S(string? id, string label, bool? done = null, bool? hidden = null)
        {
            JsObject o = Js.Obj(("label", label));
            if (id is not null) o.Set("id", id);
            if (done is not null) o.Set("done", done.Value);
            if (hidden is not null) o.Set("hidden", hidden.Value);
            return o;
        }

        private static JsArray Saved() => new JsArray(new JsValue[]
        {
            Js.Obj(("id", "sts_aaaa0001"), ("label", "לא בוצע"), ("done", false), ("hidden", false)),
            Js.Obj(("id", "sts_aaaa0002"), ("label", "בוצע"), ("done", true), ("hidden", false)),
            Js.Obj(("id", "sts_aaaa0003"), ("label", "ישן"), ("done", true), ("hidden", true))
        });

        private static string[] Ids(StatusesResult r) => r.List.Items.Select(x => Js.AsString(Js.Get(x, "id"))!).ToArray();

        [Fact]
        public void ASavedStatusLeftOutStaysHiddenAtItsPlace()
        {
            StatusesResult r = ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0002", "בוצע"), S("sts_aaaa0001", "לא בוצע") });
            Assert.Empty(r.Problems);
            Assert.Equal(new[] { "sts_aaaa0002", "sts_aaaa0001", "sts_aaaa0003" }, Ids(r));
            Assert.Empty(r.Kept); // the one left out was already hidden: kept silently
            r = ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "לא בוצע") });
            Assert.Equal(new[] { "sts_aaaa0001", "sts_aaaa0002", "sts_aaaa0003" }, Ids(r));
            Assert.Equal("sts_aaaa0002", r.Kept.Single().Id);
            Assert.True(Js.Truthy(Js.Get(r.List[1], "hidden")));
            Assert.True(Js.Truthy(Js.Get(r.List[1], "done"))); // still done, only hidden
        }

        [Fact]
        public void OmittedDoneAndHiddenKeepTheSavedValueAndNewStatusesGetIds()
        {
            var seq = new Queue<double>(Enumerable.Repeat(0.1, 8));
            StatusesResult r = ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0002", " בוצע! "), S(null, "  חדש ", done: true) }, seq.Dequeue);
            Assert.Empty(r.Problems);
            JsValue Of(string label) => r.List.Items.Single(x => Js.IsString(Js.Get(x, "label"), label));
            Assert.True(Js.Truthy(Js.Get(Of("בוצע!"), "done"))); // done kept from the saved status
            Assert.False(Js.Truthy(Js.Get(Of("בוצע!"), "hidden")));
            Assert.StartsWith("sts_", Js.AsString(Js.Get(Of("חדש"), "id")));
            Assert.True(Js.Truthy(Js.Get(Of("חדש"), "done")));
            Assert.False(Js.Truthy(Js.Get(Of("חדש"), "hidden")));
            Assert.True(Js.Truthy(Js.Get(Of("לא בוצע"), "hidden"))); // left out: kept, hidden
        }

        [Fact]
        public void TheEditorsProblemsAreReported()
        {
            Assert.Contains("חייב להישאר לפחות סטטוס אחד גלוי", ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "א", hidden: true), S("sts_aaaa0002", "ב", hidden: true) }).Problems);
            Assert.Contains("לכל סטטוס חייב להיות שם", ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "  ") }).Problems);
            Assert.Contains(ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_aaaa0001", "א"), S("sts_aaaa0001", "ב") }).Problems, p => p.Contains("twice"));
            Assert.Contains(ComponentParts.ApplyStatuses(Saved(), new[] { S("sts_zzzz0009", "א") }).Problems, p => p.Contains("does not exist"));
            Assert.Contains(ComponentParts.ApplyStatuses(Saved(), new[] { S(null, new string('x', 201)) }).Problems, p => p.Contains("at most 200"));
            JsObject[] many = Enumerable.Range(0, 51).Select(i => S(null, "s" + i)).ToArray();
            Assert.Contains(ComponentParts.ApplyStatuses(new JsArray(), many, new Random(1).NextDouble).Problems, p => p.Contains("at most 50"));
            Assert.NotEmpty(ComponentParts.ApplyStatuses(null, Array.Empty<JsObject>()).Problems);
        }

        private static JsValue Col(string id, string label, string kind, bool hidden = false, JsArray? options = null)
        {
            JsObject c = Js.Obj(("id", id), ("label", label), ("kind", kind));
            if (hidden) c.Set("hidden", true);
            if (options is not null) c.Set("options", options);
            return c;
        }

        [Fact]
        public void SectionColumnsMayBeEmptyButVisibleOnesNeedNamesAndKinds()
        {
            Assert.Empty(ComponentParts.ColumnProblems(null));
            Assert.Empty(ComponentParts.ColumnProblems(new JsArray()));
            Assert.Empty(ComponentParts.ColumnProblems(new JsArray(new[] { Col("col_aaaa0001", "ישן", "text", hidden: true) })));
            Assert.Empty(ComponentParts.ColumnProblems(new JsArray(new[] { Col("col_aaaa0001", "שם", "text") })));
            Assert.Contains("לכל עמודה חייב להיות שם", ComponentParts.ColumnProblems(new JsArray(new[] { Col("col_aaaa0001", " ", "text") })));
            Assert.Contains("סוג עמודה לא מוכר", ComponentParts.ColumnProblems(new JsArray(new[] { Col("col_aaaa0001", "x", "nope") })));
            Assert.Contains("בעמודת בחירה יש להגדיר לפחות אפשרות אחת", ComponentParts.ColumnProblems(new JsArray(new[] { Col("col_aaaa0001", "x", "select", options: new JsArray()) })));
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
