// add_version_component and remove_version_component (docs/MCP_STAGE6B_PLAN.md §2): the notebook's "+" menu and "הסרת רכיב" as tools. Adding writes `components.<cmp>` = {order, hidden:false} (a component removed earlier keeps its order and its data comes back); removing writes hidden:true (nothing is deleted, the records stay). The same checks the page makes by what it offers: only a visible, readable component of the library that the version does not show, and not a second general-info component. Permission and the released / cancelled lock are the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Mcp.Presentation;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The two component list write tools.</summary>
    public static class VersionComponentListTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ComponentArg = VersionComponentAccess.ComponentArg;
        private static readonly (string, JsObject) EntryRev = ("rev", Schema.Rev("The rev of the component's list entry exactly as get_version_components returned it (components[].rev); null when the component was never on this version's list. A different rev in the file means someone changed the list entry meanwhile: you get 'conflict' and nothing is written."));

        /// <summary>The two tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("add_version_component", "Add a component to a version",
                "Add a component to the version's list, as the notebook's \"+\" menu (or the \"new in the template\" suggestion) does: one of get_version_components addable. The component gets the next tab position, or its old one when it was removed from this version earlier (its records and values come back). A version carries one general-info (form) component: a second one is refused. A component that is hidden in the library, cannot be read, or is already on the list (unchanged) is not added. rev = the list entry's rev (components[].rev, null when never listed). In a released or cancelled version the server refuses (forbidden), also with enforcement off.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, EntryRev }, Schema.WriteCommon()), "file", "componentId", "rev"), false, false, AddAsync),
            new ToolSpec("remove_version_component", "Remove a component from a version",
                "Remove a component from the version's list (\"הסרת רכיב\"): its tab goes away but nothing is deleted (hidden: true), and add_version_component brings it back with its records. Also for a component whose definition cannot be read. rev = the list entry's rev (components[].rev). Removing one already removed is 'unchanged'.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, EntryRev }, Schema.WriteCommon()), "file", "componentId", "rev"), false, false, RemoveAsync)
        };

        private static JsObject Summary(ListEntry x, ComponentIndex lib, JsObject doc)
        {
            JsObject o = VersionComponentView.Entry(x, lib, doc);
            o.Remove("rev");
            return o;
        }

        private static async Task<JsObject> AddAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            int? rev = ctx.Args.Rev();
            string path = VersionComponentList.Path(cmpId);
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            ComponentIndex lib = await VersionComponentAccess.LibraryAsync(ctx).ConfigureAwait(false);
            IReadOnlyList<string> templateIds = await VersionComponentAccess.TemplateIdsAsync(ctx, doc).ConfigureAwait(false);
            JsObject result = await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                extras.Set("componentId", cmpId);
                if (VersionComponentList.Entries(session.Base).Any(x => x.Id == cmpId))
                {
                    extras.Set("message", "The component is already on this version's list.");
                    return;
                }
                FieldAccess.CheckRev(session.Base, path, rev, "The component's list entry", "get_version_components");
                LibraryEntry? e = LibraryIndex.EntryOf(lib, cmpId);
                if (e is null) throw ToolFailure.NotFound("No component " + cmpId + " in the library (get_version_components addable lists what can be added; list_components lists the library)");
                if (e.State != "ok") throw ToolFailure.Invalid("The definition of component " + cmpId + " cannot be read (" + e.State + "), so the page does not offer it.");
                if (Js.Truthy(e.Def!.Get("hidden"))) throw ToolFailure.Invalid("The component " + cmpId + " is hidden in the library, so the page does not offer it (set_component_hidden restores it).");
                if (Js.IsString(e.Def.Get("kind"), "form") && VersionComponentList.HasForm(session.Base, lib))
                    throw ToolFailure.Invalid("The version already has a general-info component (a version carries one); the page does not offer a second.");
                JsValue? cur = DocumentPaths.GetAt(session.Base, path);
                double order = cur is JsObject c && c.Get("order") is JsNumber n ? n.Value : VersionComponentList.NextOrder(session.Base);
                session.Set(path, Js.Obj(("order", order), ("hidden", false)), ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("restored", cur is JsObject);
                extras.Set("component", Summary(VersionComponentList.Entries(session.Working).First(x => x.Id == cmpId), lib, session.Working));
                if (Js.IsString(e.Def.Get("kind"), "plan") && !templateIds.Contains(cmpId)) extras.Set("info", "This component is not in the version's template; that is allowed.");
            }).ConfigureAwait(false);
            if (result.Get("path") is JsString p && FieldAccess.AppliedRev(result, p.Value) is JsValue appliedRev) result.Set("rev", appliedRev);
            return result;
        }

        private static async Task<JsObject> RemoveAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            int? rev = ctx.Args.Rev();
            string path = VersionComponentList.Path(cmpId);
            JsObject doc = await VersionWriter.ReadAsync(ctx, file).ConfigureAwait(false);
            ComponentIndex lib = await VersionComponentAccess.LibraryAsync(ctx).ConfigureAwait(false);
            JsObject result = await VersionWriter.EditDocAsync(ctx, file, doc, (session, extras) =>
            {
                extras.Set("componentId", cmpId);
                ListEntry entry = VersionComponentList.Entries(session.Base, true).FirstOrDefault(x => x.Id == cmpId)
                    ?? throw ToolFailure.NotFound("The component " + cmpId + " is not on this version's list (get_version_components lists it)");
                if (entry.Hidden)
                {
                    extras.Set("message", "The component was already removed from this version.");
                    return;
                }
                FieldAccess.CheckRev(session.Base, path, rev, "The component's list entry", "get_version_components");
                session.Set(path, Js.Obj(("order", entry.Order), ("hidden", true)), ctx.Args.Note);
                extras.Set("path", path);
                extras.Set("component", Summary(VersionComponentList.Entries(session.Working, true).First(x => x.Id == cmpId), lib, session.Working));
                extras.Set("info", "Removed from the version's list; its records and values are kept (add_version_component brings the component back).");
            }).ConfigureAwait(false);
            if (result.Get("path") is JsString p && FieldAccess.AppliedRev(result, p.Value) is JsValue appliedRev) result.Set("rev", appliedRev);
            return result;
        }
    }
}
