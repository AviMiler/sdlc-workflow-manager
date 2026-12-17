// Result of parsing a dirty path (the object js/core/paths.js parsePath returns), with its JS-shaped form for parity checks.
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Paths
{
    /// <summary>A parsed dirty path. Kind names are the JS ones (meta, rules, stage, itemValue, team, ...).</summary>
    public sealed record ParsedPath
    {
        /// <summary>The path kind.</summary>
        public string Kind { get; init; } = "";
        /// <summary>True for add-as-a-whole paths (stage, item, user).</summary>
        public bool Whole { get; init; }
        /// <summary>meta field name.</summary>
        public string? Field { get; init; }
        /// <summary>list/scalar name.</summary>
        public string? Name { get; init; }
        /// <summary>stage id.</summary>
        public string? StageId { get; init; }
        /// <summary>item id.</summary>
        public string? ItemId { get; init; }
        /// <summary>linked screen id.</summary>
        public string? ScreenId { get; init; }
        /// <summary>component id (cmp: paths).</summary>
        public string? ComponentId { get; init; }
        /// <summary>component record id.</summary>
        public string? RecordId { get; init; }
        /// <summary>component field id.</summary>
        public string? FieldId { get; init; }
        /// <summary>side list id.</summary>
        public string? ListId { get; init; }
        /// <summary>document map of a map-element path.</summary>
        public string? Map { get; init; }
        /// <summary>entry/map key.</summary>
        public string? Key { get; init; }
        /// <summary>user id.</summary>
        public string? UserId { get; init; }

        /// <summary>The object JS parsePath returns (same keys, same order).</summary>
        public JsObject ToJs() => Js.Obj(
            ("kind", Kind), ("field", S(Field)), ("name", S(Name)), ("stageId", S(StageId)), ("itemId", S(ItemId)), ("screenId", S(ScreenId)),
            ("componentId", S(ComponentId)), ("recordId", S(RecordId)), ("fieldId", S(FieldId)), ("listId", S(ListId)), ("map", S(Map)), ("key", S(Key)),
            ("userId", S(UserId)), ("whole", Whole));

        private static JsValue? S(string? s) => s is null ? null : new JsString(s);
    }
}
