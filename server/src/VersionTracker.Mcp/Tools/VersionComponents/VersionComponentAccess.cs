// What the version component tools (docs/MCP_STAGE6B_PLAN.md, free-form builder round 2) do before a change or a read: load the component library as the notebook does, resolve a component the way the notebook shows its tab (it must be on the version's list, not removed, readable and visible in the library), find the template ids behind the "+" menu and the suggestion, find a visible block, field and row as the tab shows them. Permission is the authorizer's; the released / cancelled lock is not checked here either (the authorizer refuses component paths of such a version, also with enforcement off).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>A component of a version as its tab shows it: the list entry and the library definition.</summary>
    public sealed record VersionComponent(string Id, JsObject Def, ListEntry Entry);

    /// <summary>Shared steps of the version component tools.</summary>
    public static class VersionComponentAccess
    {
        /// <summary>The component file argument.</summary>
        internal static readonly (string, JsObject) ComponentArg = ("componentId", Schema.Str("The component id (cmp_xxxxxxxx) from get_version_components"));

        /// <summary>The library as the notebook reads it (components/).</summary>
        public static async Task<ComponentIndex> LibraryAsync(ToolContext ctx) =>
            LibraryIndex.FromEntries((await DataReader.LoadDirAsync(ctx.Api, "components").ConfigureAwait(false)).Select(e => new LibraryFile(e.File, e.State, e.Doc)));

        /// <summary>The visible components of the version's template in its order ([] for an unknown, hidden or unreadable template).</summary>
        public static async Task<IReadOnlyList<string>> TemplateIdsAsync(ToolContext ctx, JsObject doc)
        {
            string? templateId = doc.Get("origin") is JsObject origin ? Js.AsString(origin.Get("templateId")) : null;
            if (string.IsNullOrEmpty(templateId)) return new List<string>();
            ReadDoc t = await DataReader.ReadAsync(ctx.Api, DataReader.TemplatePath(templateId)).ConfigureAwait(false);
            return t.State == "ok" && t.Doc is not null && !(t.Doc.Get("def") is JsObject def && Js.Truthy(def.Get("hidden"))) ? VersionComponentList.IdsOf(t.Doc) : new List<string>();
        }

        /// <summary>
        /// The component as its tab shows it: not-found when it is not on the version's list, invalid when it was removed from the version (its data is kept; add_version_component brings it back), has no readable definition
        /// or is hidden in the library (no tab).
        /// </summary>
        public static VersionComponent Find(JsObject doc, ComponentIndex lib, string cmpId)
        {
            ListEntry entry = VersionComponentList.Entries(doc, true).FirstOrDefault(x => x.Id == cmpId)
                ?? throw ToolFailure.NotFound("The component " + cmpId + " is not on this version's list (get_version_components lists it; add_version_component adds one)");
            if (entry.Hidden) throw ToolFailure.Invalid("The component " + cmpId + " was removed from this version (its data is kept); bring it back with add_version_component first.");
            LibraryEntry? e = LibraryIndex.EntryOf(lib, cmpId);
            if (e is null || e.State != "ok") throw ToolFailure.Invalid("The definition of component " + cmpId + " is not available (" + (e?.State ?? "missing") + "); the page shows 'definition not available' and nothing can be changed. The version's data is kept.");
            if (Js.Truthy(e.Def!.Get("hidden"))) throw ToolFailure.Invalid("The component " + cmpId + " is hidden in the library, so it has no tab in any version; nothing can be changed until it is restored (set_component_hidden).");
            return new VersionComponent(cmpId, e.Def, entry);
        }

        /// <summary>A block of the component as the tab shows it: visible and of the given type; not-found when the component does not define it, invalid when it is hidden or of another type.</summary>
        public static JsObject VisibleBlock(JsObject def, string blockId, string type)
        {
            JsObject block = ((JsArray)def.Get("blocks")!).Items.OfType<JsObject>().FirstOrDefault(b => Js.IsString(b.Get("id"), blockId))
                ?? throw ToolFailure.NotFound("The component has no block " + blockId + " (get_version_component lists the blocks)");
            if (Js.Truthy(block.Get("hidden"))) throw ToolFailure.Invalid("The block " + blockId + " is hidden in the component; the page does not show it, so its data cannot be changed.");
            if (!Js.IsString(block.Get("type"), type)) throw ToolFailure.Invalid("The block " + blockId + " is a " + Js.AsString(block.Get("type")) + " block, not a " + (type == "table" ? "table" : "field group") + ".");
            return block;
        }

        /// <summary>A field as the tab shows it: a visible field of a visible field group; not-found otherwise.</summary>
        public static (JsObject Block, JsObject Field) VisibleField(JsObject def, string fieldId)
        {
            foreach (JsObject b in LibraryIndex.VisibleBlocks(def).Where(b => Js.IsString(b.Get("type"), "fields")))
                if (ComponentBlocks.VisibleFields(b).FirstOrDefault(f => Js.IsString(f.Get("id"), fieldId)) is JsObject f) return (b, f);
            throw ToolFailure.NotFound("The component has no visible field " + fieldId + " (get_version_component lists the fields of the visible field groups; a hidden field is not shown)");
        }

        /// <summary>The row as stored (not damaged); not-found otherwise.</summary>
        public static ComponentRow Row(JsObject doc, string cmpId, string rowId) =>
            ComponentData.Row(doc, cmpId, rowId) ?? throw ToolFailure.NotFound("No row " + rowId + " in this component (get_version_component lists the rows, removed ones with includeHidden; a damaged row is not listed)");
    }
}
