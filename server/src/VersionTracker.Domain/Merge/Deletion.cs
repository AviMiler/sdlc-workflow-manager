// Permanent deletion of one element (port of js/core/deletion.js): which path kinds can be deleted, the rev and subtree stamp a deletion entry is checked against.
using System;
using System.Collections.Generic;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Merge
{
    /// <summary>Deletion rules, same behaviour as js/core/deletion.js.</summary>
    public static class Deletion
    {
        private static readonly HashSet<string> Kinds = new HashSet<string>(StringComparer.Ordinal)
        {
            "stage", "item", "entry", "sideEntry", "sideList", "screen", "team", "manager", "owner", "lead", "component", "block", "cmpRecord", "user"
        };

        /// <summary>True when an element of this path kind can be permanently deleted.</summary>
        public static bool Deletable(string kind) => Kinds.Contains(kind);

        /// <summary>The rev a deletion's baseRev names: the def rev of a stage or field, else the element's own rev.</summary>
        public static JsValue? HeadRev(ParsedPath p, JsValue node) =>
            p.Kind == "stage" || p.Kind == "item" ? Js.Get(Js.Get(node, "def"), "rev") : Js.Get(node, "rev");

        /// <summary>Every rev inside the element being deleted as a sorted "place=rev" list (a stage's fields excluded; a version component includes its data).</summary>
        public static string StampOf(JsObject doc, ParsedPath p, JsValue node)
        {
            var found = new List<string>();
            void Walk(JsValue? value, string place)
            {
                if (value is JsArray a)
                {
                    for (int i = 0; i < a.Count; i++) Walk(a[i], place + "/" + i);
                    return;
                }
                if (value is not JsObject o) return;
                if (o.Get("rev") is JsNumber rev) found.Add(place + "=" + Js.ToJsString(rev));
                foreach (string k in o.Keys)
                {
                    if (k != "by" && k != "history" && !(p.Kind == "stage" && place.Length == 0 && k == "items")) Walk(o.Get(k), place + "/" + k);
                }
            }
            Walk(node, "");
            if (p.Kind == "component" && doc.Get("componentData") is JsObject data && data.Has(p.Key!)) Walk(data.Get(p.Key!), "/data");
            found.Sort(StringComparer.Ordinal);
            return string.Join(",", found);
        }

        /// <summary>Every rev in a whole file: what a deletion of the file is checked against (versions have no file rev).</summary>
        public static string DocStamp(JsObject doc) => StampOf(doc, new ParsedPath { Kind = "doc" }, doc);

        /// <summary>Stamp of the element at a path as it is in doc, or null when it is not there.</summary>
        public static string? StampAt(JsObject doc, string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            JsValue? node = DocumentPaths.GetAt(doc, path);
            return Js.Truthy(node) ? StampOf(doc, p, node!) : null;
        }

        /// <summary>A deletion dirty entry {baseRev, deleted, newContent: null, note, stamp} for the element at a path of doc, or null when it is not there.</summary>
        public static JsObject? EntryFor(JsObject doc, string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            JsValue? node = DocumentPaths.GetAt(doc, path);
            return Js.Truthy(node)
                ? Js.Obj(("baseRev", HeadRev(p, node!)), ("deleted", JsBoolean.True), ("newContent", JsNull.Instance), ("note", new JsString("")), ("stamp", new JsString(StampOf(doc, p, node!))))
                : null;
        }
    }
}
