// Element-level merge of a dirty map into a freshly read document (port of js/core/merge.js): apply, conflict detection, resolutions, override notes, permanent deletions, read-after-write verification, markDirty.
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Merge
{
    /// <summary>Thrown where merge.js throws a plain Error (e.g. a deletion on a version document).</summary>
    public sealed class MergeException : System.Exception
    {
        /// <summary>Creates the exception.</summary>
        public MergeException(string message) : base(message) { }
    }

    /// <summary>Merge rules, same behaviour as js/core/merge.js.</summary>
    public static class MergeRules
    {
        private static readonly Regex RankZero = new Regex(@"^(stage|user):[a-z0-9_]+\z", RegexOptions.CultureInvariant);
        private static readonly Regex RankOne = new Regex(@"^(item:[a-z0-9_]+|sidelist:lst_[a-z0-9]{8})\z", RegexOptions.CultureInvariant);

        /// <summary>Content of the value element created implicitly under a dynamic-list row.</summary>
        private static JsObject EmptyValue() => Js.Obj(("data", new JsObject()), ("na", JsNull.Instance));

        /// <summary>Processing order: stages/users first, then items and side lists, then the rest.</summary>
        private static int Rank(string path) => RankZero.IsMatch(path) ? 0 : RankOne.IsMatch(path) ? 1 : 2;

        /// <summary>Records an edit in the dirty map (mutated). The first baseRev is kept across edits; an edit that restores the base content removes the entry.</summary>
        public static void MarkDirty(JsObject dirty, JsObject @base, string path, JsValue? newContent, JsValue? note = null, JsValue? parent = null)
        {
            ParsedPath p = PathGrammar.Parse(path);
            JsValue? existing = DocumentPaths.GetAt(@base, path);
            if (p.Whole && !Js.Truthy(existing))
            {
                dirty.Set(path, Js.Obj(("baseRev", JsNull.Instance), ("newContent", Js.DeepClone(newContent)), ("note", Js.Or(note, "")), ("parent", parent)));
                return;
            }
            if (p.Kind == "scalar")
            {
                if (ElementModel.ContentEquals(existing, newContent)) dirty.Remove(path);
                else dirty.Set(path, Js.Obj(("baseRev", JsNull.Instance), ("newContent", newContent), ("note", Js.Or(note, ""))));
                return;
            }
            if (Js.Truthy(existing) && ElementModel.ContentEquals(ElementModel.ContentOf(existing), newContent))
            {
                dirty.Remove(path);
                return;
            }
            JsValue? prev = dirty.Get(path);
            JsValue? baseRev = Js.Truthy(prev) ? Js.Get(prev, "baseRev") : Js.Truthy(existing) ? Js.Get(existing, "rev") : JsNull.Instance;
            dirty.Set(path, Js.Obj(("baseRev", baseRev), ("newContent", Js.DeepClone(newContent)), ("note", Js.Or(note, ""))));
        }

        /// <summary>Merges the dirty map into fresh (never mutated). See js/core/merge.js mergeDirty.</summary>
        public static MergeOutcome MergeDirty(JsObject fresh, JsObject dirty, MergeContext ctx)
        {
            var merged = (JsObject)Js.DeepClone(fresh)!;
            JsObject resolutions = ctx.Resolutions ?? new JsObject();
            var output = new MergeOutcome(merged);

            int Order(string path)
            {
                JsValue? entry = dirty.Get(path);
                return Js.Truthy(entry) && Js.Truthy(Js.Get(entry, "deleted")) ? (path.StartsWith("item:", System.StringComparison.Ordinal) ? -2 : -1) : Rank(path);
            }
            List<string> paths = dirty.Keys.OrderBy(Order).ToList(); // OrderBy is stable, like Array.prototype.sort

            var edited = new List<(string Path, JsValue Before)>(); // cleaned up once every edit of this save is in

            Conflict ConflictFor(string path, JsValue entry, JsValue? existing, bool orphan, JsValue? theirRev = null) => new Conflict
            {
                Path = path,
                Mine = Js.Get(entry, "newContent"),
                BaseRev = Js.Get(entry, "baseRev"),
                Orphan = orphan,
                Theirs = Js.Truthy(existing) ? ElementModel.ContentOf(existing) : null,
                TheirRev = theirRev ?? (Js.Truthy(existing) ? Js.Get(existing, "rev") : new JsNumber(0)),
                By = Js.Truthy(existing) ? Js.Get(existing, "by") : JsNull.Instance,
                At = Js.Truthy(existing) ? Js.Get(existing, "at") : JsNull.Instance,
                Note = Js.Truthy(existing) ? Js.Get(existing, "note") : new JsString("")
            };

            void MergeDeletion(string path, ParsedPath p, JsValue entry)
            {
                if (!Deletion.Deletable(p.Kind) || Js.Get(entry, "baseRev") is not JsNumber)
                    throw new MergeException("This element cannot be deleted: " + path);
                JsValue? node = DocumentPaths.GetAt(merged, path);
                if (!Js.Truthy(node))
                {
                    output.AlreadyApplied.Add(path);
                    output.Applied.Add(new Applied { Path = path, Deleted = true, Already = true });
                    return;
                }
                bool DeletedHere(JsValue i)
                {
                    JsValue? d = dirty.Get("item:" + Js.ToJsString(Js.Get(i, "id")));
                    return Js.Truthy(d) && Js.Truthy(Js.Get(d, "deleted"));
                }
                JsArray nodeItems = Js.ArrayOrEmpty(p.Kind == "stage" ? Js.Get(node, "items") : null, "node.items");
                bool unseen = nodeItems.Items.Any(i => !DeletedHere(i));
                bool blocked = !unseen && nodeItems.Count > 0;
                if (blocked) return;
                JsValue? head = Deletion.HeadRev(p, node!);
                string? seen = Js.AsString(Js.Get(entry, "stamp"));
                string? stamp = seen is null ? null : Deletion.StampOf(merged, p, node!);
                JsValue? current = stamp is null ? head : new JsString(stamp);
                if (!Js.StrictEquals(head, Js.Get(entry, "baseRev")) || (stamp is not null && stamp != seen) || unseen)
                {
                    JsValue? res = resolutions.Get(path);
                    if (!Js.Truthy(res) || !Js.StrictEquals(Js.Get(res, "rev"), current))
                    {
                        output.Conflicts.Add(ConflictFor(path, entry, p.Kind == "stage" || p.Kind == "item" ? Js.Get(node, "def") : node, false, current));
                        return;
                    }
                    if (Js.IsString(Js.Get(res, "choice"), "theirs")) { output.Dropped.Add(path); return; }
                    if (Js.IsString(Js.Get(res, "choice"), "edit")) { output.EditPaths.Add(path); return; }
                }
                DocumentPaths.RemoveWhole(merged, path);
                output.Applied.Add(new Applied { Path = path, Deleted = true });
            }

            // true when the edit is of something that no longer exists, so writing it would bring a deleted element back
            bool GoneByDeletion(string path, ParsedPath p, JsValue entry)
            {
                if (!p.Whole && Js.Get(entry, "baseRev") is JsNumber && !Js.Truthy(DocumentPaths.GetAt(merged, path))) return true;
                return Js.Truthy(merged.Get("meta")) && (p.Kind == "cmpRecord" || p.Kind == "cmpField")
                    && !Js.Truthy(dirty.Get("component:" + p.ComponentId)) && !Js.Truthy(DocumentPaths.GetAt(merged, "component:" + p.ComponentId));
            }

            foreach (string path in paths)
            {
                JsValue? entry = dirty.Get(path);
                ParsedPath p = PathGrammar.Parse(path);

                if (Js.Truthy(Js.Get(entry, "deleted"))) { MergeDeletion(path, p, entry!); continue; }
                if (p.Kind != "scalar" && GoneByDeletion(path, p, entry!)) { output.Conflicts.Add(ConflictFor(path, entry!, null, true)); continue; }

                if (p.Kind == "scalar")
                {
                    JsValue? content = Js.Get(entry, "newContent");
                    merged.Set(p.Name!, content);
                    output.Applied.Add(new Applied { Path = path, Scalar = true, Value = content });
                    continue;
                }

                if (p.Whole && Js.Get(entry, "baseRev") is JsNull)
                {
                    if (Js.Truthy(DocumentPaths.GetAt(merged, path)))
                    {
                        output.AlreadyApplied.Add(path);
                        output.Applied.Add(new Applied { Path = path, Whole = true, Already = true });
                        continue;
                    }
                    if (DocumentPaths.AddWhole(merged, path, Js.DeepClone(Js.Get(entry, "newContent")), Js.Get(entry, "parent"))) output.Applied.Add(new Applied { Path = path, Whole = true });
                    else output.Conflicts.Add(ConflictFor(path, entry!, null, true));
                    continue;
                }

                JsValue? existing = DocumentPaths.GetAt(merged, path);
                if (!Js.Truthy(existing))
                {
                    JsObject el = ElementModel.NewElement(Js.Get(entry, "newContent"), ctx.Actor, ctx.Now, Js.Get(entry, "note"));
                    bool placed = DocumentPaths.SetAt(merged, path, el)
                        || (p.Kind == "entry" && DocumentPaths.EnsureItemValue(merged, p.ItemId!, ElementModel.NewElement(EmptyValue(), ctx.Actor, ctx.Now)) && DocumentPaths.SetAt(merged, path, el));
                    if (placed) output.Applied.Add(new Applied { Path = path, Rev = new JsNumber(1) });
                    else output.Conflicts.Add(ConflictFor(path, entry!, null, true));
                    continue;
                }

                JsValue? by = Js.Get(existing, "by");
                bool mine = Js.Truthy(by) && Js.IsString(Js.Get(by, "id"), ctx.Actor.Id);
                JsValue? newContent = Js.Get(entry, "newContent");
                bool sameContent = ElementModel.ContentEquals(ElementModel.ContentOf(existing), newContent);
                JsValue? baseRev = Js.Get(entry, "baseRev");
                if (mine && sameContent && (baseRev is JsNull || Js.StrictEquals(Js.Get(existing, "rev"), Js.PlusOne(baseRev))))
                {
                    output.AlreadyApplied.Add(path);
                    output.Applied.Add(new Applied { Path = path, Rev = Js.Get(existing, "rev"), Already = true });
                    continue;
                }

                JsValue? note = Js.Or(Js.Get(entry, "note"), "");
                bool @override;
                if (Js.StrictEquals(Js.Get(existing, "rev"), baseRev))
                {
                    bool isValue = p.Kind == "itemValue" || p.Kind == "entry" || p.Kind == "sideEntry" || p.Kind == "cmpField" || p.Kind == "cmpFieldEntry";
                    @override = !mine && Js.Truthy(Js.And(by, () => Js.Get(by, "id"))) && !(isValue && ElementModel.IsEmptyValueContent(ElementModel.ContentOf(existing)));
                }
                else
                {
                    JsValue? res = resolutions.Get(path);
                    if (!Js.Truthy(res) || !Js.StrictEquals(Js.Get(res, "rev"), Js.Get(existing, "rev"))) { output.Conflicts.Add(ConflictFor(path, entry!, existing, false)); continue; }
                    if (Js.IsString(Js.Get(res, "choice"), "theirs")) { output.Dropped.Add(path); continue; }
                    if (Js.IsString(Js.Get(res, "choice"), "edit")) { output.EditPaths.Add(path); continue; }
                    note = Js.Or(Js.Get(res, "note"), note);
                    @override = !mine;
                }

                if (@override && ctx.RequireNoteOnOverride && TrimIsEmpty(note)) { output.NeedsNote.Add(path); continue; }
                JsObject next = ElementModel.ApplyChange(existing!, newContent, ctx.Actor, ctx.Now, note);
                DocumentPaths.SetAt(merged, path, next);
                edited.Add((path, existing!));
                output.Applied.Add(new Applied { Path = path, Rev = next.Get("rev") });
            }

            // clean what pointed at dropped options / entries / columns, and re-read the revs of the elements this save wrote
            foreach ((string path, JsValue before) in edited) ConfigCleanup.AfterChange(merged, path, before, DocumentPaths.GetAt(merged, path)!, ctx.Actor, ctx.Now);
            foreach (Applied a in output.Applied)
            {
                if (a.Deleted || a.Rev is null) continue;
                JsValue? el = DocumentPaths.GetAt(merged, a.Path);
                if (Js.Truthy(el)) a.Rev = Js.Get(el, "rev");
                else { a.Rev = null; a.Deleted = true; }
            }

            if (merged.Get("rev") is JsNumber rootRev && output.Applied.Any(a => !a.Already)) merged.Set("rev", rootRev.Value + 1);
            return output;
        }

        /// <summary>!note.trim() (a non-string note throws like JS: note.trim is not a function).</summary>
        private static bool TrimIsEmpty(JsValue? note)
        {
            if (note is JsString s) return Js.Trim(s.Value).Length == 0;
            throw new JsTypeError("note.trim is not a function");
        }

        /// <summary>Read-after-write check: every applied element exists with my rev and by.id (scalars by value, deletions by absence).</summary>
        public static VerifyOutcome VerifyApplied(JsObject doc, IEnumerable<Applied> applied, string actorId)
        {
            var missing = new List<string>();
            foreach (Applied a in applied)
            {
                if (a.Scalar)
                {
                    if (!ElementModel.ContentEquals(doc.Get(PathGrammar.Parse(a.Path).Name!), a.Value)) missing.Add(a.Path);
                    continue;
                }
                JsValue? el = DocumentPaths.GetAt(doc, a.Path);
                if (a.Deleted) { if (Js.Truthy(el)) missing.Add(a.Path); continue; }
                if (!Js.Truthy(el)) { missing.Add(a.Path); continue; }
                if (a.Whole) continue;
                JsValue? by = Js.Get(el, "by");
                if (!Js.StrictEquals(Js.Get(el, "rev"), a.Rev) || !Js.Truthy(by) || !Js.IsString(Js.Get(by, "id"), actorId)) missing.Add(a.Path);
            }
            return new VerifyOutcome(missing.Count == 0, missing);
        }
    }
}
