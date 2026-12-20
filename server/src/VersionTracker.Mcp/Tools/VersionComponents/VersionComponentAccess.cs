// What the version component tools (docs/MCP_STAGE6B_PLAN.md) do before a change or a read: load the component library as the notebook does, resolve a component the way the notebook shows its tab (it must be on the version's list, not removed, readable and visible in the library, of the kind the tool is for), find the template ids behind the "+" menu and the suggestion, and turn the checks the page enforces by what it offers (a visible section, a visible environment, a status of the plan, a registered user) into 'invalid'. Permission is the authorizer's; the released / cancelled lock is not checked here either (the authorizer refuses component paths of such a version, also with enforcement off).
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>A component of a version as its tab shows it: the list entry, the library definition and its kind.</summary>
    public sealed record VersionComponent(string Id, string Kind, JsObject Def, ListEntry Entry);

    /// <summary>Shared steps of the version component tools.</summary>
    public static class VersionComponentAccess
    {
        /// <summary>The component file argument.</summary>
        internal static readonly (string, JsObject) ComponentArg = ("componentId", Schema.Str("The component id (cmp_xxxxxxxx) from get_version_components"));

        /// <summary>The library as the notebook reads it (components/ and the environments file).</summary>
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
        /// The component as its tab shows it: not-found when it is not on the version's list, invalid when it was removed from the version (its data is kept; add_version_component brings it back), has no readable definition,
        /// is hidden in the library (no tab) or is not of the kind the tool is for.
        /// </summary>
        public static VersionComponent Find(JsObject doc, ComponentIndex lib, string cmpId, string? kind)
        {
            ListEntry entry = VersionComponentList.Entries(doc, true).FirstOrDefault(x => x.Id == cmpId)
                ?? throw ToolFailure.NotFound("The component " + cmpId + " is not on this version's list (get_version_components lists it; add_version_component adds one)");
            if (entry.Hidden) throw ToolFailure.Invalid("The component " + cmpId + " was removed from this version (its data is kept); bring it back with add_version_component first.");
            LibraryEntry? e = LibraryIndex.EntryOf(lib, cmpId);
            if (e is null || e.State != "ok") throw ToolFailure.Invalid("The definition of component " + cmpId + " is not available (" + (e?.State ?? "missing") + "); the page shows 'definition not available' and nothing can be changed. The version's data is kept.");
            if (Js.Truthy(e.Def!.Get("hidden"))) throw ToolFailure.Invalid("The component " + cmpId + " is hidden in the library, so it has no tab in any version; nothing can be changed until it is restored (set_component_hidden).");
            string actual = Js.AsString(e.Def.Get("kind")) ?? "";
            if (kind is not null && actual != kind) throw ToolFailure.Invalid("The component " + cmpId + " is a '" + actual + "' component; this tool is for '" + kind + "' components.");
            return new VersionComponent(cmpId, actual, e.Def, entry);
        }

        /// <summary>The section of a plan as the page shows it: visible; invalid when it is hidden, not-found when the plan does not define it.</summary>
        public static JsObject VisibleSection(JsObject def, string sectionId)
        {
            JsObject section = ((JsArray)def.Get("sections")!).Items.OfType<JsObject>().FirstOrDefault(s => Js.IsString(s.Get("id"), sectionId))
                ?? throw ToolFailure.NotFound("The plan has no section " + sectionId + " (get_version_plan lists the sections)");
            if (Js.Truthy(section.Get("hidden"))) throw ToolFailure.Invalid("The section " + sectionId + " is hidden in the plan; the page does not show it, so its records cannot be changed.");
            return section;
        }

        /// <summary>The record as the page shows it for editing: it exists, is not damaged and (for a change) its section is visible.</summary>
        public static PlanRecord Record(JsObject doc, string cmpId, string recordId) =>
            PlanRecords.Records(doc, cmpId, true).FirstOrDefault(r => r.Id == recordId)
            ?? throw ToolFailure.NotFound("No record " + recordId + " in this plan (get_version_plan lists the records, removed ones with includeHidden; a damaged record is not listed)");

        /// <summary>The users a responsible-person picker offers: registered, active and not hidden (the record's current one stays valid).</summary>
        public static string? CheckResponsible(JsValue? value, string? current, UserDirectory users)
        {
            if (value is null or JsNull) return null;
            if (value is not JsString s || s.Value.Length == 0) throw ToolFailure.Invalid("'responsible' must be a user id, or null to clear it");
            UserFact? u = users.Find(s.Value);
            if (u is null) throw ToolFailure.Invalid("No such user '" + s.Value + "' (list_users)");
            if (s.Value != current && (u.Hidden || !u.Active)) throw ToolFailure.Invalid("The user '" + s.Value + "' is not an active user, so the page does not offer him or her as responsible.");
            return s.Value;
        }

        /// <summary>The 'status' argument {envId: statusId} checked as the page's selects offer it: a visible environment and a status of the plan (a hidden status only when the record already has it there). A null status resets that environment to the default.</summary>
        public static IReadOnlyList<(string EnvId, string? StatusId)> CheckStatuses(JsValue? value, JsObject def, JsArray environments, PlanRecord? current)
        {
            var output = new List<(string, string?)>();
            if (value is null or JsNull) return output;
            if (value is not JsObject map) throw ToolFailure.Invalid("'status' must be an object {environment id: status id} (a null status resets the environment to the default status)");
            List<string> envs = LibraryIndex.VisibleEnvironments(environments).Select(e => Js.AsString(e.Get("id"))!).ToList();
            foreach (string envId in map.Keys)
            {
                if (!envs.Contains(envId)) throw ToolFailure.Invalid("'" + envId + "' is not a visible environment (list_environments; visible: " + string.Join(", ", envs) + ")");
                JsValue v = map.Get(envId)!;
                if (v is JsNull) { output.Add((envId, null)); continue; }
                string? statusId = v is JsString s ? s.Value : null;
                JsObject? status = statusId is null ? null : ((JsArray)def.Get("statuses")!).Items.OfType<JsObject>().FirstOrDefault(x => Js.IsString(x.Get("id"), statusId));
                if (status is null) throw ToolFailure.Invalid("'" + envId + "': '" + (statusId ?? Js.ToJsString(v)) + "' is not a status of this plan (get_version_plan statuses)");
                if (Js.Truthy(status.Get("hidden")) && !(current is not null && PlanRecords.StatusOf(def, current, envId) == statusId))
                    throw ToolFailure.Invalid("'" + envId + "': the status '" + statusId + "' is hidden in the plan; the page does not offer it.");
                output.Add((envId, statusId));
            }
            return output;
        }
    }
}
