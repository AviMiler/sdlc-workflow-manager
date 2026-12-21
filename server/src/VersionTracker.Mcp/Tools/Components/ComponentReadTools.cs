// get_component_definition and get_component_block_types (docs/MCP_STAGE6A_PLAN.md §2, free-form builder round 2): the library read beyond get_component (which returns the stored file). The definition is what the component builder shows (blocks with their fields, columns and statuses), with hidden parts marked and the rev of every element the write tools take; the block types tool describes what a component can be built from. Read-only; display only.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Presentation;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The library read tools of stage 6a.</summary>
    public static class ComponentReadTools
    {
        /// <summary>The two tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("get_component_definition", "Component definition",
                "One library component as its builder shows it: name, description, hidden, counts, and its blocks in order: a field group (type fields: title, layout 1-3 columns, fields with id, label, type, wide, hidden, select options) or a table (type table: title, numbered, columns with id, label, kind, hidden, select options, and statuses with the default marked). Hidden parts are included and marked. Every element carries its rev (defRev for the name / description / hidden, rev on each block) and the file has fileRev: pass them to the component write tools. usedByTemplates lists the visible templates that list the component. Not for versions' own component data (get_version_component).",
                Schema.Object(new[] { ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) from list_components")) }, "componentId"), true, false, DefinitionAsync),
            new ToolSpec("get_component_block_types", "Component block types",
                "What a component is built from: the two block types (fields = a field group, table = a simple table), the field types of a field group with their Hebrew names and the value keys a version writes, the column kinds of a table, the layouts, the rules (types fixed once saved, nothing saved is deleted, statuses per environment) and the limits. Use before add_component_block and set_component_fields / set_component_columns / set_component_statuses.",
                Schema.Object(Array.Empty<(string, JsObject)>()), true, false, _ => Task.FromResult(BlockTypes()))
        };

        private static async Task<JsObject> DefinitionAsync(ToolContext ctx)
        {
            ComponentFile f = await LibraryAccess.ReadAsync(ctx, ctx.Args.Id("componentId", "cmp")).ConfigureAwait(false);
            JsArray usedBy = await LibraryAccess.UsedByAsync(ctx, f.Id).ConfigureAwait(false);
            JsObject output = Js.Obj(("status", "ok"));
            output.Set("component", ComponentView.Definition(f.Doc, f.Def, usedBy));
            return output;
        }

        private static JsObject BlockTypes()
        {
            JsObject output = Js.Obj(("status", "ok"));
            JsObject view = ComponentView.BlockTypesView();
            foreach (string k in view.Keys) output.Set(k, view.Get(k));
            return output;
        }
    }
}
