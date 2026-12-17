// Merge inputs and outputs (the Applied / Conflict / result objects of js/core/merge.js) with their JS-shaped forms.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Merge
{
    /// <summary>Merge context: who, when, whether an override needs a note, and the user's conflict resolutions (path -> {choice, rev, note}).</summary>
    public sealed record MergeContext(Actor Actor, string Now, bool RequireNoteOnOverride, JsObject? Resolutions);

    /// <summary>One applied change: {path, rev?, whole?, scalar?, value?, deleted?, already?}.</summary>
    public sealed class Applied
    {
        /// <summary>The dirty path.</summary>
        public string Path { get; init; } = "";
        /// <summary>The element rev written (undefined for whole/scalar/deletion).</summary>
        public JsValue? Rev { get; init; }
        /// <summary>A whole stage/item/user add.</summary>
        public bool Whole { get; init; }
        /// <summary>A scalar write.</summary>
        public bool Scalar { get; init; }
        /// <summary>The scalar value written.</summary>
        public JsValue? Value { get; init; }
        /// <summary>A template stage/field deletion.</summary>
        public bool Deleted { get; init; }
        /// <summary>Already on disk (nothing written for it).</summary>
        public bool Already { get; init; }

        /// <summary>The JS object (key order matches every shape merge.js builds).</summary>
        public JsObject ToJs() => Js.Obj(("path", Path), ("rev", Rev), ("whole", Whole ? JsBoolean.True : null), ("scalar", Scalar ? JsBoolean.True : null),
            ("value", Scalar ? Value : null), ("deleted", Deleted ? JsBoolean.True : null), ("already", Already ? JsBoolean.True : null));
    }

    /// <summary>A conflict: {path, mine, baseRev, orphan, theirs, theirRev, by, at, note}.</summary>
    public sealed class Conflict
    {
        /// <summary>The dirty path.</summary>
        public string Path { get; init; } = "";
        /// <summary>My new content.</summary>
        public JsValue? Mine { get; init; }
        /// <summary>The rev my edit was based on.</summary>
        public JsValue? BaseRev { get; init; }
        /// <summary>The container (stage/item/list) no longer exists.</summary>
        public bool Orphan { get; init; }
        /// <summary>Their current content.</summary>
        public JsValue? Theirs { get; init; }
        /// <summary>Their current rev (0 when absent).</summary>
        public JsValue? TheirRev { get; init; }
        /// <summary>Who wrote theirs.</summary>
        public JsValue? By { get; init; }
        /// <summary>When theirs was written.</summary>
        public JsValue? At { get; init; }
        /// <summary>Their note.</summary>
        public JsValue? Note { get; init; }

        /// <summary>The JS object.</summary>
        public JsObject ToJs() => Js.Obj(("path", Path), ("mine", Mine), ("baseRev", BaseRev), ("orphan", Orphan), ("theirs", Theirs), ("theirRev", TheirRev),
            ("by", By), ("at", At), ("note", Note));
    }

    /// <summary>What mergeDirty returns.</summary>
    public sealed class MergeOutcome
    {
        /// <summary>Creates the outcome around the merged copy.</summary>
        public MergeOutcome(JsObject merged) { Merged = merged; }

        /// <summary>The merged document (a copy of fresh).</summary>
        public JsObject Merged { get; }
        /// <summary>Applied changes.</summary>
        public List<Applied> Applied { get; } = new List<Applied>();
        /// <summary>Conflicts (nothing may be written).</summary>
        public List<Conflict> Conflicts { get; } = new List<Conflict>();
        /// <summary>Paths whose override needs a note.</summary>
        public List<string> NeedsNote { get; } = new List<string>();
        /// <summary>Paths already on disk.</summary>
        public List<string> AlreadyApplied { get; } = new List<string>();
        /// <summary>Paths the user resolved with "theirs".</summary>
        public List<string> Dropped { get; } = new List<string>();
        /// <summary>Paths the user resolved with "edit".</summary>
        public List<string> EditPaths { get; } = new List<string>();

        /// <summary>{merged, applied, conflicts, needsNote, alreadyApplied, dropped, editPaths}.</summary>
        public JsObject ToJs() => Js.Obj(("merged", Merged), ("applied", AppliedJs(Applied)), ("conflicts", ConflictsJs(Conflicts)),
            ("needsNote", Js.StringArray(NeedsNote)), ("alreadyApplied", Js.StringArray(AlreadyApplied)), ("dropped", Js.StringArray(Dropped)), ("editPaths", Js.StringArray(EditPaths)));

        /// <summary>The applied list as JS.</summary>
        public static JsArray AppliedJs(IEnumerable<Applied> applied) => new JsArray(applied.Select(a => (JsValue)a.ToJs()));

        /// <summary>The conflicts list as JS.</summary>
        public static JsArray ConflictsJs(IEnumerable<Conflict> conflicts) => new JsArray(conflicts.Select(c => (JsValue)c.ToJs()));
    }

    /// <summary>{ok, missing} of the read-after-write check.</summary>
    public sealed record VerifyOutcome(bool Ok, IReadOnlyList<string> Missing)
    {
        /// <summary>{ok, missing}.</summary>
        public JsObject ToJs() => Js.Obj(("ok", Ok), ("missing", Js.StringArray(Missing)));
    }
}
