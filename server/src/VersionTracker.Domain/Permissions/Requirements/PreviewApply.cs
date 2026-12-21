// The document as a save would leave it (port of previewApply in the former js/model/permissionsRequired.js): the dirty edits applied on a copy of the fresh document, without conflict handling, for the release-gate check and the positions a team change may name.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Permissions.Requirements
{
    /// <summary>previewApply.</summary>
    public static class PreviewApply
    {
        private static readonly Regex RankZero = new Regex(@"^(stage|user):[a-z0-9_]+\z", RegexOptions.CultureInvariant);
        private static readonly Regex RankOne = new Regex(@"^(item:[a-z0-9_]+|sidelist:lst_[a-z0-9]{8})\z", RegexOptions.CultureInvariant);

        private static int Rank(string path) => RankZero.IsMatch(path) ? 0 : RankOne.IsMatch(path) ? 1 : 2;

        /// <summary>A copy of fresh with every dirty edit applied (stages and users first, then whole items and side lists, then the rest; an edit that cannot be applied is skipped).</summary>
        public static JsObject Apply(JsObject fresh, JsObject dirty, Actor? actor)
        {
            var doc = (JsObject)Js.DeepClone(fresh)!;
            Actor by = actor ?? new Actor("", "");
            foreach (string path in dirty.Keys.Select((k, i) => (k, i)).OrderBy(x => Rank(x.k)).ThenBy(x => x.i).Select(x => x.k).ToList())
            {
                try
                {
                    JsValue? entry = dirty.Get(path);
                    ParsedPath p = PathGrammar.Parse(path);
                    if (Js.Truthy(Js.Get(entry, "deleted"))) continue;
                    JsValue? content = Js.Get(entry, "newContent");
                    if (p.Kind == "scalar") { doc.Set(p.Name!, content); continue; }
                    if (p.Whole && Js.Get(entry, "baseRev") is JsNull) { DocumentPaths.AddWhole(doc, path, Js.DeepClone(content), Js.Get(entry, "parent")); continue; }
                    JsValue? existing = DocumentPaths.GetAt(doc, path);
                    if (!Js.Truthy(existing)) { DocumentPaths.SetAt(doc, path, ElementModel.NewElement(content, by, "")); continue; }
                    var next = new JsObject();
                    Js.AssignInto(next, existing);
                    foreach (string k in next.Keys.ToList()) if (!ElementModel.MetaKeys.Contains(k) && k != "entries") next.Remove(k);
                    Js.AssignInto(next, Js.DeepClone(content));
                    DocumentPaths.SetAt(doc, path, next);
                }
                catch (Exception)
                {
                    // like the JS: an edit that cannot be applied is skipped (an unparsable path is reported by the rules themselves)
                }
            }
            return doc;
        }
    }
}
