// Parity: mergeDirty (applies, conflicts, needs-note, resolutions, whole adds, orphans, template deletions, ordering, root rev), verifyApplied and markDirty match the JS implementation case by case.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Merge;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Rules
{
    public sealed class MergeParityTests
    {
        public static IEnumerable<object[]> Cases => Parity.Rows("merge");

        /// <summary>An Applied from its JS object.</summary>
        public static Applied AppliedOf(JsValue a) => new Applied
        {
            Path = Js.AsString(Js.Get(a, "path"))!,
            Rev = Js.Get(a, "rev"),
            Whole = Js.Truthy(Js.Get(a, "whole")),
            Scalar = Js.Truthy(Js.Get(a, "scalar")),
            Value = Js.Get(a, "value"),
            Deleted = Js.Truthy(Js.Get(a, "deleted")),
            Already = Js.Truthy(Js.Get(a, "already"))
        };

        [Theory]
        [MemberData(nameof(Cases))]
        public void Merge(int index, string label)
        {
            JsObject c = Parity.Case("merge", index);
            Parity.Check(c, () =>
            {
                switch (Js.AsString(c.Get("fn")))
                {
                    case "mergeDirty":
                    {
                        var fresh = (JsObject)c.Get("fresh")!;
                        string before = Parity.Pretty(fresh);
                        JsValue? ctx = c.Get("ctx");
                        var mc = new MergeContext(Parity.ActorOf(Js.Get(ctx, "actor")), Js.AsString(Js.Get(ctx, "now"))!, Js.Truthy(Js.Get(ctx, "requireNoteOnOverride")), Js.Get(ctx, "resolutions") as JsObject);
                        try
                        {
                            return MergeRules.MergeDirty(fresh, (JsObject)c.Get("dirty")!, mc).ToJs();
                        }
                        finally
                        {
                            Assert.Equal(before, Parity.Pretty(fresh)); // fresh is never mutated
                        }
                    }
                    case "verifyApplied":
                        return MergeRules.VerifyApplied((JsObject)c.Get("doc")!, ((JsArray)c.Get("applied")!).Items.Select(AppliedOf), Js.AsString(Js.Get(c.Get("actor"), "id"))!).ToJs();
                    case "markDirty":
                    {
                        var dirty = new JsObject();
                        var @base = (JsObject)c.Get("base")!;
                        foreach (JsValue s in ((JsArray)c.Get("steps")!).Items)
                        {
                            MergeRules.MarkDirty(dirty, @base, Js.AsString(Js.Get(s, "path"))!, Js.Get(s, "newContent"), Js.Get(s, "note"), Js.Get(s, "parent"));
                        }
                        return dirty;
                    }
                    default: throw new InvalidOperationException("unknown fn");
                }
            }, label);
        }
    }
}
