// A classified file read: state ok / newer / corrupt (from classify) or missing / unreadable (from storage readJson), with the JS-shaped result.
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Schema
{
    /// <summary>{state, doc?, error?} as JS classify/readJson return it.</summary>
    public sealed record ReadOutcome(string State, JsObject? Doc = null, string? Error = null)
    {
        /// <summary>The file is absent.</summary>
        public static ReadOutcome Missing() => new ReadOutcome("missing");

        /// <summary>The file could not be read.</summary>
        public static ReadOutcome Unreadable(string error) => new ReadOutcome("unreadable", null, error);

        /// <summary>True for state 'ok'.</summary>
        public bool IsOk => State == "ok";

        /// <summary>{state, doc, error} (undefined parts omitted).</summary>
        public JsObject ToJs() => Js.Obj(("state", State), ("doc", Doc), ("error", Error is null ? null : new JsString(Error)));
    }
}
