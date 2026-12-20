// set_component_statuses, add_component_section, update_component_section, set_component_section_hidden, move_component_section (docs/MCP_STAGE6A_PLAN.md §2): the plan ("תוכנית עלייה") half of the component editor (js/ui/componentEditor.js): the status list and the sections with their table columns. A saved status, section or column is hidden, never deleted; a saved column keeps its kind. Who may write (components.manage) is the server's authorizer.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Templates;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.Components
{
    /// <summary>The plan-kind library write tools.</summary>
    public static class ComponentPlanTools
    {
        private static readonly (string, JsObject) IdArg = ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) of a plan"));
        private static readonly (string, JsObject) SectionArg = ("sectionId", Schema.Str("Section id (sec_xxxxxxxx) from get_component_definition"));
        private static readonly (string, JsObject) SectionRevArg = ("rev", Schema.Int("The section's rev from get_component_definition; a different current value returns 'conflict'", 1));
        private static readonly (string, JsObject) FileRevArg = ("fileRev", Schema.Int("The component file's rev (fileRev) from get_component_definition; any change since returns 'stale' without writing", 1));

        private static JsObject OptionSchema() => Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
            ("id", Schema.Str("Existing option id opt_xxxxxxxx; omit for a new option")), ("label", Schema.Str("Option text")), ("hidden", Schema.Bool("true = hidden option")))));

        private static JsObject ColumnsSchema() => Schema.Array("The columns of the section's table, in order. A column: {label, kind: text|number|date|select|person|link, id?, hidden?, options?} where a select column's options are [{label, id?, hidden?}]. Give the id of an existing column (from get_component_definition) to keep it; a column without an id is new. When updating, a saved column or option you leave out is kept, hidden (never deleted), and a saved column's kind cannot change. A section may have no visible column (the number, responsible and one status per environment are always there).",
            Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                ("id", Schema.Str("Existing column id col_xxxxxxxx; omit for a new column")), ("label", Schema.Str("Column name")),
                ("kind", Schema.Enum("Cell kind", "text", "number", "date", "select", "person", "link")), ("hidden", Schema.Bool("true = hidden column")),
                ("options", Schema.Array("Select columns only", OptionSchema()))))));

        /// <summary>The five tools.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_component_statuses", "Set plan statuses",
                "Set a plan's status list (the editor's \"סטטוסים\" card): the statuses a record can have in each environment, in order. statuses = the full list you want: {label, done?, hidden?, id?}: give a saved status's id (from get_component_definition) to keep it, none = a new status; done marks it as completed (counted in the progress); the first visible status is the default of every new record. A saved status you leave out stays, hidden, at its place (reported as keptHidden): statuses are never deleted. At least one status must stay visible, every status needs a name, at most 50.",
                Schema.Object(Schema.Props(new[] { IdArg, ("rev", Schema.Int("The statuses element's rev (statusesRev) from get_component_definition; a different current value returns 'conflict'", 1)),
                    ("statuses", Schema.Array("The full status list, in order", Js.Obj(("type", "object"), ("additionalProperties", false), ("properties", Js.Obj(
                        ("id", Schema.Str("Saved status id sts_xxxxxxxx; omit for a new status")), ("label", Schema.Str("Status name")), ("done", Schema.Bool("true = counts as done")), ("hidden", Schema.Bool("true = hidden")))))))
                }, Schema.WriteCommon()), "componentId", "rev", "statuses"), false, false, StatusesAsync),
            new ToolSpec("add_component_section", "Add plan section",
                "Add a section to a plan (\"חלק\") at the end: a table of records (numbered by execution order, the columns you define, a responsible user, a status per environment). columns is optional here (add or change them with update_component_section). Returns sectionId.",
                Schema.Object(Schema.Props(new[] { IdArg, ("label", Schema.Str("Section name, e.g. הכנות (up to 200 characters)")), ("columns", ColumnsSchema()) }, Schema.WriteCommon()), "componentId", "label"), false, false, AddSectionAsync),
            new ToolSpec("update_component_section", "Update plan section",
                "Rename a plan section and/or change its table columns. columns replaces the column list: a saved column or select option you leave out stays, hidden (reported as keptHidden), and a saved column's kind cannot change. Not for hiding the section (set_component_section_hidden) or ordering (move_component_section).",
                Schema.Object(Schema.Props(new[] { IdArg, SectionArg, SectionRevArg, ("label", Schema.Str("New section name")), ("columns", ColumnsSchema()) }, Schema.WriteCommon()), "componentId", "sectionId", "rev"), false, false, UpdateSectionAsync),
            new ToolSpec("set_component_section_hidden", "Hide or restore plan section",
                "Hide a plan section (\"הסתרה\": it and its records stay in the file and the versions) or restore it. Nothing is deleted.",
                Schema.Object(Schema.Props(new[] { IdArg, SectionArg, SectionRevArg, ("hidden", Schema.Bool("true = hide, false = restore")) }, Schema.WriteCommon()), "componentId", "sectionId", "rev", "hidden"), false, false, SectionHiddenAsync),
            new ToolSpec("move_component_section", "Move plan section",
                "Move a visible section to a position among the visible sections (0 = first). The visible sections are renumbered 10, 20, ... and only the ones whose order changes are written. Takes the file's rev (fileRev): any change to the file since you read it returns 'stale' without writing.",
                Schema.Object(Schema.Props(new[] { IdArg, FileRevArg, SectionArg, ("toIndex", Schema.Int("New position among the visible sections, 0 = first", 0)) }, Schema.WriteCommon()), "componentId", "fileRev", "sectionId", "toIndex"), false, false, MoveSectionAsync)
        };

        private static string SectionPath(string id) => "section:" + id;

        private static JsObject SectionSummary(string id, JsValue content) => Js.Obj(("id", id), ("label", Js.Get(content, "label")), ("order", Js.Get(content, "order")), ("hidden", Js.Get(content, "hidden")), ("columns", Js.Get(content, "columns")));

        private static async Task<JsObject> StatusesAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            int rev = c.Args.Int("rev", 1);
            List<JsObject> input = LibraryAccess.StatusInput(c.Args.Array("statuses"));
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "plan", "Statuses");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                LibraryWriter.CheckRev(session, "statuses", rev, "The status list");
                JsValue? saved = Js.Get(session.Base.Get("statuses"), "list");
                StatusesResult result = ComponentParts.ApplyStatuses(saved, input, c.Rng);
                LibraryAccess.RequireValid(result.Problems, "status list");
                var kept = new JsArray(result.Kept.Select(k => (JsValue)Js.Obj(("id", k.Id), ("label", k.Label))));
                var warnings = new JsArray();
                if (kept.Count > 0) warnings.Add(kept.Count + " saved status(es) you left out were kept, hidden (see keptHidden); a saved status is never deleted.");
                if (JsonWriter.Stringify(result.List) == JsonWriter.Stringify(saved)) extras.Set("message", "The plan already has this status list.");
                else session.Set("statuses", Js.Obj(("list", result.List)), c.Args.Note);
                extras.Set("path", "statuses");
                extras.Set("componentId", id);
                extras.Set("statuses", result.List);
                if (kept.Count > 0) extras.Set("keptHidden", kept);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        /// <summary>The cleaned columns of the agent's input (new ids assigned), checked with the editor's rules.</summary>
        private static JsArray CleanColumns(JsArray input, ToolContext c)
        {
            if (input.Count > ComponentParts.MaxColumns) throw ToolFailure.Invalid("a section has at most " + ComponentParts.MaxColumns + " columns");
            return (JsArray)SideListOps.ConfigFor("list_table", Js.Obj(("columns", NotebookAccess.Columns(input, c.Rng)))).Get("columns")!;
        }

        private static async Task<JsObject> AddSectionAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string label = LibraryAccess.Text(c.Args.String("label").Trim(), "label", 200);
            JsArray? columns = c.Args.OptionalArray("columns");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "plan", "Sections");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                NewPart part = ComponentLibrary.NewSection(session.Working, label, c.Rng);
                if (columns is not null)
                {
                    JsArray cleaned = CleanColumns(columns, c);
                    LibraryAccess.RequireValid(ComponentParts.ColumnProblems(cleaned), "section columns");
                    part.Content.Set("columns", cleaned);
                }
                string path = SectionPath(part.Id);
                session.Set(path, part.Content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("sectionId", part.Id);
                extras.Set("section", SectionSummary(part.Id, part.Content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> UpdateSectionAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string sectionId = c.Args.Id("sectionId", "sec");
            int rev = c.Args.Int("rev", 1);
            string? label = c.Args.OptionalString("label")?.Trim();
            JsArray? columns = c.Args.OptionalArray("columns");
            if (label is null && columns is null) throw ToolFailure.Invalid("give label and/or columns");
            if (label is not null) { if (label.Length == 0) throw ToolFailure.Invalid("'label' must not be empty"); LibraryAccess.Text(label, "label", 200); }
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "plan", "Sections");
            LibraryAccess.Section(f, sectionId);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = SectionPath(sectionId);
                LibraryWriter.CheckRev(session, path, rev, "The section");
                JsObject before = LibraryAccess.StoredContent(session, path);
                JsObject content = LibraryAccess.StoredContent(session, path);
                var warnings = new JsArray();
                var kept = new JsArray();
                if (columns is not null)
                {
                    JsArray cleaned = CleanColumns(columns, c);
                    ConfigKeepResult keep = ConfigKeep.Apply("list_table", Js.Obj(("columns", before.Get("columns"))), Js.Obj(("columns", cleaned)));
                    LibraryAccess.RequireValid(keep.Problems, "section columns");
                    JsValue? merged = keep.Config.Get("columns");
                    LibraryAccess.RequireValid(ComponentParts.ColumnProblems(merged), "section columns");
                    foreach (KeptEntry k in keep.Kept) kept.Add(Js.Obj(("list", k.List), ("id", k.Id), ("label", k.Label)));
                    if (kept.Count > 0) warnings.Add(kept.Count + " saved column(s) or option(s) you left out were kept, hidden (see keptHidden); a saved entry is never deleted.");
                    content.Set("columns", merged);
                }
                if (label is not null) content.Set("label", label);
                if (JsonWriter.Stringify(content) == JsonWriter.Stringify(before)) extras.Set("message", "The section already has this name and these columns.");
                else session.Set(path, content, c.Args.Note);
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("section", SectionSummary(sectionId, content));
                if (kept.Count > 0) extras.Set("keptHidden", kept);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> SectionHiddenAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string sectionId = c.Args.Id("sectionId", "sec");
            int rev = c.Args.Int("rev", 1);
            bool hidden = c.Args.Bool("hidden");
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "plan", "Sections");
            LibraryAccess.Section(f, sectionId);
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, null, (session, extras) =>
            {
                string path = SectionPath(sectionId);
                LibraryWriter.CheckRev(session, path, rev, "The section");
                JsObject content = LibraryAccess.StoredContent(session, path);
                if (Js.StrictEquals(content.Get("hidden"), JsBoolean.Of(hidden))) extras.Set("message", "The section is already " + (hidden ? "hidden" : "visible") + ".");
                else
                {
                    content.Set("hidden", hidden);
                    session.Set(path, content, c.Args.Note);
                }
                extras.Set("path", path);
                extras.Set("componentId", id);
                extras.Set("section", SectionSummary(sectionId, content));
                extras.Set("warnings", new JsArray());
            }).ConfigureAwait(false);
        }

        private static async Task<JsObject> MoveSectionAsync(ToolContext c)
        {
            string id = c.Args.Id("componentId", "cmp");
            string sectionId = c.Args.Id("sectionId", "sec");
            int fileRev = c.Args.Int("fileRev", 1);
            int toIndex = c.Args.Int("toIndex", 0);
            ComponentFile f = await LibraryAccess.ReadAsync(c, id).ConfigureAwait(false);
            LibraryAccess.RequireKind(f, "plan", "Sections");
            if (Js.Truthy(LibraryAccess.Section(f, sectionId).Get("hidden"))) throw ToolFailure.Invalid("The section " + sectionId + " is hidden; restore it first (set_component_section_hidden). Only visible sections are ordered.");
            return await LibraryWriter.EditAsync(c, f.Path, f.Doc, fileRev, (session, extras) =>
            {
                List<(string Id, double Order)> visible = LibraryAccess.Visible((JsArray)f.Def.Get("sections")!);
                if (toIndex >= visible.Count) throw ToolFailure.Invalid("'toIndex' must be 0.." + (visible.Count - 1) + " (there are " + visible.Count + " visible sections)");
                List<OrderChange> changes = ComponentParts.Move(visible, sectionId, toIndex);
                foreach (OrderChange ch in changes) session.Patch(SectionPath(ch.Id), Js.Obj(("order", ch.Order)), c.Args.Note);
                if (changes.Count == 0) extras.Set("message", "The section is already at this position.");
                extras.Set("componentId", id);
                extras.Set("moved", new JsArray(changes.Select(ch => (JsValue)Js.Obj(("sectionId", ch.Id), ("order", ch.Order)))));
            }).ConfigureAwait(false);
        }
    }
}
