// The component kinds the library knows (port of componentKinds.isKnown) and the field types an extra field of a general-info ("form") component may have (componentForm.EXTRA_TYPES).
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>Kinds and extra field types of the component library (SPEC 5.13).</summary>
    public static class ComponentCatalog
    {
        /// <summary>The kinds that can be created and shown, in picker order: "plan" (תוכנית עלייה) and "form" (מידע כללי).</summary>
        public static readonly string[] Kinds = { "plan", "form" };

        /// <summary>The types an extra field of a general-info component may have (no approvals, go/no-go or requirements).</summary>
        public static readonly string[] ExtraTypes = { "text", "textarea", "date", "person", "link", "select", "list_links", "list_risks" };

        /// <summary>isKnown: a string naming one of <see cref="Kinds"/>.</summary>
        public static bool IsKnownKind(JsValue? kind) => JsProps.Includes(Kinds, kind);
    }
}
