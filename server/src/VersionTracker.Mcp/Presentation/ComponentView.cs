// The component library as the agent reads it (docs/MCP_STAGE6A_PLAN.md): one component the way its editor shows it (normalized, hidden parts marked, the rev of every element the write tools take), the kinds and the fixed base of a general-info component, and the environments. Display only; the server's authorizer decides every write.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;

namespace VersionTracker.Mcp.Presentation
{
    /// <summary>Shapes of the component library for the tools.</summary>
    public static class ComponentView
    {
        /// <summary>The kinds with their Hebrew name and what each is for (componentKinds.js).</summary>
        public static readonly (string Id, string Label, string Description)[] Kinds =
        {
            ("plan", "תוכנית עלייה", "Sections with numbered records in execution order, a responsible user and a status per environment."),
            ("form", "מידע כללי", "An information card for a version: a fixed base (purpose, dates and owners, links, notes and risks) plus extra fields.")
        };

        private static JsValue? Rev(JsValue? element) => Js.Get(element, "rev");

        /// <summary>One component: details, statuses (plan), sections (plan), extra fields (form), the fixed base (form), the revs, and the visible templates that list it.</summary>
        public static JsObject Definition(JsObject doc, JsObject def, JsArray usedBy)
        {
            string kind = Js.AsString(def.Get("kind"))!;
            JsObject sectionEls = doc.Get("sections") as JsObject ?? new JsObject();
            JsObject fieldEls = doc.Get("fields") as JsObject ?? new JsObject();
            var output = Js.Obj(("id", def.Get("id")), ("file", ComponentLibrary.PathOf(Js.AsString(def.Get("id"))!)), ("kind", kind), ("kindLabel", Kinds.First(k => k.Id == kind).Label),
                ("name", def.Get("name")), ("description", def.Get("description")), ("hidden", def.Get("hidden")), ("fileRev", doc.Get("rev")), ("defRev", Rev(doc.Get("def"))));
            if (kind == "plan")
            {
                JsArray statuses = (JsArray)def.Get("statuses")!;
                string? first = statuses.Items.FirstOrDefault(s => !Js.Truthy(Js.Get(s, "hidden"))) is JsValue f ? Js.AsString(Js.Get(f, "id")) : null;
                output.Set("statusesRev", Rev(doc.Get("statuses")));
                output.Set("statuses", new JsArray(statuses.Items.Select(s => (JsValue)Js.Obj(("id", Js.Get(s, "id")), ("label", Js.Get(s, "label")), ("done", Js.Get(s, "done")), ("hidden", Js.Get(s, "hidden")), ("isDefault", Js.IsString(Js.Get(s, "id"), first ?? ""))))));
                output.Set("sections", new JsArray(((JsArray)def.Get("sections")!).Items.Select(s => (JsValue)Js.Obj(("id", Js.Get(s, "id")), ("label", Js.Get(s, "label")), ("order", Js.Get(s, "order")), ("hidden", Js.Get(s, "hidden")),
                    ("rev", Rev(sectionEls.Get(Js.AsString(Js.Get(s, "id"))!))), ("columns", Js.Get(s, "columns"))))));
            }
            else
            {
                output.Set("fields", new JsArray(((JsArray)def.Get("fields")!).Items.Select(f => (JsValue)Js.Obj(("id", Js.Get(f, "id")), ("label", Js.Get(f, "label")), ("type", Js.Get(f, "type")), ("typeLabel", ComponentForm.TypeLabel(Js.AsString(Js.Get(f, "type")) ?? "")),
                    ("config", Js.Get(f, "config")), ("order", Js.Get(f, "order")), ("hidden", Js.Get(f, "hidden")), ("rev", Rev(fieldEls.Get(Js.AsString(Js.Get(f, "id"))!)))))));
                output.Set("base", Base());
            }
            output.Set("usedByTemplates", usedBy);
            return output;
        }

        /// <summary>The fixed base of a general-info component: four groups and the three fields a version edits (read-only parts come from the version's own details).</summary>
        public static JsObject Base() => Js.Obj(
            ("note", "The base is fixed and identical in every general-info component; it cannot be changed here. Dates, owners, the Jira link and the version notes are read from the version's own details."),
            ("groups", new JsArray(ComponentForm.Groups.Select(g => (JsValue)Js.Obj(("id", g.Id), ("label", g.Label))))),
            ("editableFields", new JsArray(ComponentForm.BaseIds.Select(b => (JsValue)Js.Obj(("id", b.Id), ("name", b.Name))))));

        /// <summary>get_component_kinds: kinds, extra field types of a form, table column kinds, the status rule and the limits.</summary>
        public static JsObject KindsView() => Js.Obj(
            ("kinds", new JsArray(Kinds.Select(k => (JsValue)Js.Obj(("id", k.Id), ("label", k.Label), ("description", k.Description), ("parts", k.Id == "plan" ? "statuses and sections (each section a table with columns)" : "extra fields after the fixed base"))))),
            ("kindIsFixed", "A component's kind is fixed when it is created (SPEC 5.13: the kind is code, the component is data); to change it, create a new component."),
            ("extraFieldTypes", new JsArray(ComponentCatalog.ExtraTypes.Select(t => (JsValue)Js.Obj(("id", t), ("label", ComponentForm.TypeLabel(t)), ("config", t == "select" ? "options: [{label, id?, hidden?}], at least one visible" : "none"))))),
            ("tableColumnKinds", Js.StringArray(FieldTypeCatalog.TableKinds)),
            ("formBase", Base()),
            ("statusRule", "A plan keeps at least one visible status; the first visible status is the default of every new record; a status marked done counts as done in the progress. A saved status or section or field is hidden, never deleted."),
            ("limits", Js.Obj(("statuses", ComponentParts.MaxStatuses), ("extraFields", ComponentParts.MaxFields), ("columnsPerSection", ComponentParts.MaxColumns), ("optionsPerSelect", ComponentParts.MaxOptions), ("descriptionLength", 2000))));
    }
}
