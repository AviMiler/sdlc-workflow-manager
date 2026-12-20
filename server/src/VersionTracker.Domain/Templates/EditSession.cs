// Editing session over one document (port of the parts of js/core/session.js that structure edits use: get, set, patch, addStage, addItem, remove): a base copy, a working copy with the pending edits, and the dirty map a save sends.
using System;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Merge;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Templates
{
    /// <summary>Same behaviour as createSession in js/core/session.js for the ported members.</summary>
    public sealed class EditSession
    {
        private readonly Actor actor;
        private readonly Func<string> now;

        /// <summary>Creates a session over a deep copy of doc.</summary>
        public EditSession(JsObject doc, Actor actor, Func<string> now)
        {
            this.actor = actor;
            this.now = now;
            Base = (JsObject)Js.DeepClone(doc)!;
            Working = (JsObject)Js.DeepClone(doc)!;
        }

        /// <summary>The document as loaded (never edited).</summary>
        public JsObject Base { get; }

        /// <summary>The base with the pending edits applied.</summary>
        public JsObject Working { get; }

        /// <summary>path -> {baseRev, newContent, note, parent?} | {baseRev, deleted:true, newContent:null, note}.</summary>
        public JsObject Dirty { get; } = new JsObject();

        /// <summary>The element at path in the working copy (C# null when absent).</summary>
        public JsValue? Get(string path) => DocumentPaths.GetAt(Working, path);

        private void WriteLocal(string path, JsValue? content, JsValue? note)
        {
            JsValue? existing = DocumentPaths.GetAt(Working, path);
            if (Js.Truthy(existing))
            {
                var next = new JsObject();
                Js.AssignInto(next, existing);
                foreach (string k in next.Keys.ToList()) if (!ElementModel.MetaKeys.Contains(k) && k != "entries") next.Remove(k);
                Js.AssignInto(next, Js.DeepClone(content));
                DocumentPaths.SetAt(Working, path, next);
            }
            else
            {
                JsObject el = ElementModel.NewElement(content, actor, now(), note);
                if (!DocumentPaths.SetAt(Working, path, el))
                {
                    ParsedPath p = PathGrammar.Parse(path);
                    if (p.Kind == "entry" && DocumentPaths.EnsureItemValue(Working, p.ItemId!, ElementModel.NewElement(Js.Obj(("data", new JsObject()), ("na", JsNull.Instance)), actor, now()))) DocumentPaths.SetAt(Working, path, el);
                }
            }
        }

        private bool FoldIntoPendingAdd(string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            string? owner = null;
            if (p.Kind == "stageDef" || p.Kind == "stageAccess") owner = "stage:" + p.StageId;
            else if (p.Kind == "itemDef" || p.Kind == "itemAccess" || p.Kind == "itemValue" || p.Kind == "entry") owner = "item:" + p.ItemId;
            else if (p.Kind == "user") owner = path;
            JsValue? pending = owner is not null && Dirty.Get(owner) is JsObject d && Js.Get(d, "baseRev") is JsNull ? d : null;
            if (pending is null) return false;
            JsValue? whole = Js.DeepClone(DocumentPaths.GetAt(Working, owner!));
            if (owner!.StartsWith("stage:", StringComparison.Ordinal)) Js.Set(whole, "items", new JsArray());
            ((JsObject)pending).Set("newContent", whole);
            return true;
        }

        /// <summary>session.set: replace an element's content (throws for an existing whole stage/item path).</summary>
        public void Set(string path, JsValue? content, string? note = null)
        {
            ParsedPath p = PathGrammar.Parse(path);
            if ((p.Kind == "stage" || p.Kind == "item") && Js.Truthy(DocumentPaths.GetAt(Working, path)))
                throw new Exception("session.set cannot replace a whole " + p.Kind + " (" + path + "); edit its .def/.value elements or use addStage/addItem");
            JsValue? noteJs = string.IsNullOrEmpty(note) ? null : new JsString(note!);
            if (p.Kind == "scalar") Working.Set(p.Name!, content);
            else
            {
                WriteLocal(path, content, noteJs);
                if (FoldIntoPendingAdd(path)) return;
            }
            MergeRules.MarkDirty(Dirty, Base, path, content, new JsString(note ?? ""));
        }

        /// <summary>session.patch: merge partial into the current content.</summary>
        public void Patch(string path, JsObject partial, string? note = null)
        {
            JsValue? el = DocumentPaths.GetAt(Working, path);
            JsObject content = Js.Truthy(el) ? ElementModel.ContentOf(el) : new JsObject();
            Js.AssignInto(content, Js.DeepClone(partial));
            Set(path, content, note);
        }

        /// <summary>session.addStage: a whole new stage (pending add), then its items.</summary>
        public void AddStage(JsObject stage)
        {
            var bare = (JsObject)Js.DeepClone(stage)!;
            bare.Set("items", new JsArray());
            string id = Js.ToJsString(stage.Get("id"));
            DocumentPaths.AddWhole(Working, "stage:" + id, Js.DeepClone(bare), null);
            MergeRules.MarkDirty(Dirty, Base, "stage:" + id, bare, new JsString(""));
            foreach (JsValue i in Js.ArrayOrEmpty(stage.Get("items"), "stage.items").Items) AddItem(id, (JsObject)i);
        }

        /// <summary>session.addItem: a whole new item under a stage (throws 'Unknown stage: x').</summary>
        public void AddItem(string stageId, JsObject item)
        {
            string path = "item:" + Js.ToJsString(item.Get("id"));
            if (!DocumentPaths.AddWhole(Working, path, Js.DeepClone(item), new JsString(stageId))) throw new Exception("Unknown stage: " + stageId);
            MergeRules.MarkDirty(Dirty, Base, path, item, new JsString(""), new JsString(stageId));
        }

        /// <summary>session.remove: delete a whole stage or item of a template (a deletion entry checked against the def rev; a never-saved add just disappears).</summary>
        public void Remove(string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            if (p.Kind != "stage" && p.Kind != "item") throw new Exception("session.remove works on a whole stage or item: " + path);
            if (Js.Truthy(Base.Get("meta"))) throw new Exception("Nothing is deleted from a version: hide it instead");
            string prefix = path + ".";
            foreach (string k in Dirty.Keys.ToList()) if (k == path || k.StartsWith(prefix, StringComparison.Ordinal)) Dirty.Remove(k);
            JsValue? saved = DocumentPaths.GetAt(Base, path);
            if (Js.Truthy(saved)) Dirty.Set(path, Js.Obj(("baseRev", Js.Get(Js.Get(saved, "def"), "rev")), ("deleted", true), ("newContent", JsNull.Instance), ("note", "")));
            DocumentPaths.RemoveWhole(Working, path);
        }
    }
}
