// get_component_definition and get_component_kinds (docs/MCP_STAGE6A_PLAN.md §2): the library read beyond get_component (which returns the stored file). The definition is what the component editor shows, with hidden parts marked and the rev of every element the write tools take; the kinds tool describes what can be created. Read-only; display only.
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
                "One library component as its editor shows it: kind, name, description, hidden, and for a plan (תוכנית עלייה) its statuses (done mark, default) and sections with their table columns, for a general-info form (מידע כללי) its extra fields with type and options, plus the fixed base. Hidden parts are included and marked. Every element carries its rev (defRev, statusesRev, section rev, field rev) and the file has fileRev: pass them to the component write tools. usedByTemplates lists the visible templates that list the component. Not for versions' own component data.",
                Schema.Object(new[] { ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) from list_components")) }, "componentId"), true, false, DefinitionAsync),
            new ToolSpec("get_component_kinds", "Component kinds",
                "What the library can hold: the two kinds (plan, form) and that a kind is fixed once created, the extra field types of a form with their Hebrew names, the column kinds of a plan's section tables, the fixed base of a form, the status rule and the limits. Use before create_component and the field / column tools.",
                Schema.Object(Array.Empty<(string, JsObject)>()), true, false, _ => Task.FromResult(KindsAsync()))
        };

        private static async Task<JsObject> DefinitionAsync(ToolContext ctx)
        {
            ComponentFile f = await LibraryAccess.ReadAsync(ctx, ctx.Args.Id("componentId", "cmp")).ConfigureAwait(false);
            JsArray usedBy = await LibraryAccess.UsedByAsync(ctx, f.Id).ConfigureAwait(false);
            JsObject output = Js.Obj(("status", "ok"));
            output.Set("component", ComponentView.Definition(f.Doc, f.Def, usedBy));
            return output;
        }

        private static JsObject KindsAsync()
        {
            JsObject output = Js.Obj(("status", "ok"));
            JsObject view = ComponentView.KindsView();
            foreach (string k in view.Keys) output.Set(k, view.Get(k));
            return output;
        }
    }
}
