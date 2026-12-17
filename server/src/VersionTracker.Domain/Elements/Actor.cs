// Who is editing: the {id, name} pair stamped into an element's `by` (port of the JS actor object).
namespace VersionTracker.Domain.Elements
{
    /// <summary>The author of a change. Name may be null (then `by` carries only the id, as JS drops an undefined name).</summary>
    public sealed record Actor(string Id, string? Name)
    {
        /// <summary>The `by` object: {id, name}.</summary>
        public Json.JsObject ToBy() => Json.Js.Obj(("id", Id), ("name", Name is null ? null : new Json.JsString(Name)));
    }
}
