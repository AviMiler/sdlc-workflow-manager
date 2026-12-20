// The component library index as a version reads it (port of fromEntries, definitions, entryOf, visibleSections, visibleStatuses, defaultStatus and visibleEnvironments in js/model/componentLibrary.js): every component file of a components/ listing as ok (with its normalized definition), damaged, newer or unknown-kind, and the environments.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Components
{
    /// <summary>One component of the library: State 'ok' (Def = the normalized definition), 'damaged', 'newer' or 'unknown-kind' (Name = the name when readable).</summary>
    public sealed record LibraryEntry(string State, JsObject? Def, string Name);

    /// <summary>A file of a components/ listing: its name, read state and document.</summary>
    public sealed record LibraryFile(string File, string State, JsObject? Doc);

    /// <summary>The library: components by id and every environment (hidden ones too), sorted.</summary>
    public sealed class ComponentIndex
    {
        /// <summary>Creates the index.</summary>
        public ComponentIndex(Dictionary<string, LibraryEntry> components, JsArray environments)
        {
            Components = components;
            Environments = environments;
        }

        /// <summary>Components by id.</summary>
        public Dictionary<string, LibraryEntry> Components { get; }

        /// <summary>Every environment as {id, label, order, hidden}.</summary>
        public JsArray Environments { get; }
    }

    /// <summary>Same behaviour as the index half of js/model/componentLibrary.js.</summary>
    public static class LibraryIndex
    {
        private static bool IsComponentFile(string file) => file.EndsWith(".json", StringComparison.Ordinal) && IdFactory.IsId(file.Substring(0, file.Length - 5), "cmp");

        /// <summary>fromEntries: the library index from a components/ listing; a file that does not read is listed (never dropped), so a version shows a notice.</summary>
        public static ComponentIndex FromEntries(IEnumerable<LibraryFile> files)
        {
            var components = new Dictionary<string, LibraryEntry>(StringComparer.Ordinal);
            JsArray environments = new JsArray();
            foreach (LibraryFile e in files)
            {
                if (e.File == ComponentLibrary.EnvFile)
                {
                    if (e.State == "ok") environments = ComponentLibrary.EnvironmentsOf(e.Doc);
                    continue;
                }
                if (!IsComponentFile(e.File)) continue;
                string id = e.File.Substring(0, e.File.Length - 5);
                if (e.State == "newer")
                {
                    components[id] = new LibraryEntry("newer", null, e.Doc?.Get("def") is JsObject newerDef ? Js.ToJsString(Js.Or(newerDef.Get("name"), new JsString(""))) : "");
                    continue;
                }
                JsObject? def = e.State == "ok" && e.Doc is not null && Js.StrictEquals(e.Doc.Get("id"), new JsString(id)) ? ComponentLibrary.Normalize(e.Doc) : null;
                if (def is null) components[id] = new LibraryEntry("damaged", null, "");
                else components[id] = ComponentCatalog.IsKnownKind(def.Get("kind")) ? new LibraryEntry("ok", def, Js.AsString(def.Get("name")) ?? "") : new LibraryEntry("unknown-kind", null, Js.AsString(def.Get("name")) ?? "");
            }
            return new ComponentIndex(components, environments);
        }

        /// <summary>entryOf: the entry of a component id, or null.</summary>
        public static LibraryEntry? EntryOf(ComponentIndex lib, string id) => lib.Components.TryGetValue(id, out LibraryEntry? e) ? e : null;

        private static int CompareHebrew(string a, string b)
        {
            try
            {
                return CultureInfo.GetCultureInfo("he").CompareInfo.Compare(a, b);
            }
            catch (CultureNotFoundException)
            {
                return string.CompareOrdinal(a, b);
            }
        }

        /// <summary>definitions: the readable components' definitions by name (hidden ones only on request).</summary>
        public static List<JsObject> Definitions(ComponentIndex lib, bool includeHidden = false) =>
            lib.Components.Values.Where(x => x.State == "ok").Select(x => x.Def!).Where(d => includeHidden || !Js.Truthy(d.Get("hidden")))
                .OrderBy(d => Js.AsString(d.Get("name")) ?? "", Comparer<string>.Create(CompareHebrew)).ThenBy(d => Js.AsString(d.Get("id")) ?? "", StringComparer.Ordinal).ToList();

        /// <summary>visibleSections: a definition's visible sections in order.</summary>
        public static List<JsObject> VisibleSections(JsObject def) => ((JsArray)def.Get("sections")!).Items.OfType<JsObject>().Where(s => !Js.Truthy(s.Get("hidden"))).ToList();

        /// <summary>visibleStatuses: a definition's visible statuses in order.</summary>
        public static List<JsObject> VisibleStatuses(JsObject def) => ((JsArray)def.Get("statuses")!).Items.OfType<JsObject>().Where(s => !Js.Truthy(s.Get("hidden"))).ToList();

        /// <summary>defaultStatus: the first visible status id (the default of a new record), null when there is none.</summary>
        public static string? DefaultStatus(JsObject def) => VisibleStatuses(def).Select(s => Js.AsString(s.Get("id"))).FirstOrDefault();

        /// <summary>visibleEnvironments: the visible environments in order.</summary>
        public static List<JsObject> VisibleEnvironments(JsArray? environments) => (environments?.Items ?? Enumerable.Empty<JsValue>()).OfType<JsObject>().Where(e => !Js.Truthy(e.Get("hidden"))).ToList();
    }
}
