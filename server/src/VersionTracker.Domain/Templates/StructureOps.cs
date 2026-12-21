// Structure edits over an EditSession (port of js/model/structure.js): stages and fields in order, add, edit a definition, hide/restore, delete from a template (dependencies on the deleted removed first), move a stage or field to a position (a field also to another stage), duplicate, and the dependency candidates (no self, no hidden, no cycle).
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Templates
{
    /// <summary>A dependency candidate {id, label}.</summary>
    public sealed record Candidate(string Id, string Label);

    /// <summary>Same behaviour as js/model/structure.js for the ported functions. rng feeds every new id (JS: Math.random).</summary>
    public static class StructureOps
    {
        /// <summary>structure.js DELETE_VERSION_FORBIDDEN.</summary>
        public const string DeleteVersionForbidden = "לא מוחקים מגירסה: אפשר רק להסתיר";

        private static List<JsValue> ByOrder(IEnumerable<JsValue> list)
        {
            var indexed = list.Select((x, i) => (x, i)).ToList();
            indexed.Sort((a, b) =>
            {
                double d = Js.ToNumber(Js.Get(Js.Get(a.x, "def"), "order")) - Js.ToNumber(Js.Get(Js.Get(b.x, "def"), "order"));
                return d < 0 ? -1 : d > 0 ? 1 : a.i.CompareTo(b.i);
            });
            return indexed.Select(p => p.x).ToList();
        }

        /// <summary>stagesOf: all stages (hidden included) by def.order.</summary>
        public static List<JsValue> StagesOf(JsValue doc) => ByOrder(Js.ArrayOrEmpty(Js.Get(doc, "stages"), "doc.stages").Items);

        /// <summary>itemsOf: all fields of a stage (hidden included) by def.order.</summary>
        public static List<JsValue> ItemsOf(JsValue stage) => ByOrder(Js.ArrayOrEmpty(Js.Get(stage, "items"), "stage.items").Items);

        /// <summary>isVersion: the document has meta.</summary>
        public static bool IsVersion(JsValue doc) => Js.Truthy(Js.Get(doc, "meta"));

        /// <summary>addStage: a new stage after the last one; returns its id.</summary>
        public static string AddStage(EditSession session, JsObject props, Actor actor, string now, Func<double>? rng = null)
        {
            double order = TemplateFactory.NextOrder(StagesOf(session.Working).Select(s => Js.Get(s, "def")!));
            var p = new JsObject();
            Js.AssignInto(p, props);
            p.Set("order", order);
            JsObject stage = TemplateFactory.NewStage(p, actor, now, rng);
            session.AddStage(stage);
            return Js.ToJsString(stage.Get("id"));
        }

        /// <summary>addField: a new field at the end of a stage (throws 'Unknown stage: x' / 'Unknown field type: x'); returns its id.</summary>
        public static string AddField(EditSession session, string stageId, string type, JsObject props, Actor actor, string now, Func<double>? rng = null)
        {
            JsValue? stage = DocumentPaths.FindStage(session.Working, new JsString(stageId));
            if (!Js.Truthy(stage)) throw new Exception("Unknown stage: " + stageId);
            double order = TemplateFactory.NextOrder(ItemsOf(stage!).Select(i => Js.Get(i, "def")!));
            var p = new JsObject();
            Js.AssignInto(p, props);
            p.Set("order", order);
            JsObject item = TemplateFactory.NewItem(type, p, actor, now, rng, null, IsVersion(session.Working));
            session.AddItem(Js.ToJsString(Js.Get(stage, "id")), item);
            return Js.ToJsString(item.Get("id"));
        }

        /// <summary>patchDef: edit part of a stage or field definition ("stage" | "item").</summary>
        public static void PatchDef(EditSession session, string kind, string id, JsObject partial, string? note = null) => session.Patch(kind + ":" + id + ".def", partial, note);

        /// <summary>setHidden: hide/restore (nothing is deleted).</summary>
        public static void SetHidden(EditSession session, string kind, string id, bool hidden) => PatchDef(session, kind, id, Js.Obj(("hidden", hidden)));

        private static JsArray DepsOf(JsValue def) => Js.ArrayOrEmpty(Js.Get(def, "dependsOn"), "dependsOn");

        /// <summary>dropDependencies: removes every dependency on the given stages / fields from the stages and fields that stay (a normal def edit).</summary>
        public static void DropDependencies(EditSession session, IReadOnlyCollection<string> stageIds, IReadOnlyCollection<string> itemIds)
        {
            bool Gone(JsValue d) => (Js.Get(d, "stageId") is JsString s && stageIds.Contains(s.Value)) || (Js.Get(d, "itemId") is JsString i && itemIds.Contains(i.Value));
            foreach (JsValue s in StagesOf(session.Working))
            {
                string sid = Js.ToJsString(Js.Get(s, "id"));
                JsValue sdef = Js.Get(s, "def")!;
                if (!stageIds.Contains(sid) && DepsOf(sdef).Items.Any(Gone)) PatchDef(session, "stage", sid, Js.Obj(("dependsOn", new JsArray(DepsOf(sdef).Items.Where(d => !Gone(d))))));
                if (stageIds.Contains(sid)) continue;
                foreach (JsValue i in ItemsOf(s))
                {
                    string iid = Js.ToJsString(Js.Get(i, "id"));
                    JsValue idef = Js.Get(i, "def")!;
                    if (!itemIds.Contains(iid) && DepsOf(idef).Items.Any(Gone)) PatchDef(session, "item", iid, Js.Obj(("dependsOn", new JsArray(DepsOf(idef).Items.Where(d => !Gone(d))))));
                }
            }
        }

        /// <summary>deleteField: permanently deletes a field of a TEMPLATE (dependencies on it removed first).</summary>
        public static void DeleteField(EditSession session, string itemId)
        {
            if (IsVersion(session.Working)) throw new Exception(DeleteVersionForbidden);
            if (DocumentPaths.FindItem(session.Working, itemId) is null) throw new Exception("Unknown field: " + itemId);
            DropDependencies(session, Array.Empty<string>(), new[] { itemId });
            session.Remove("item:" + itemId);
        }

        /// <summary>deleteStage: permanently deletes a stage and its fields of a TEMPLATE (dependencies on them removed first; fields before the stage).</summary>
        public static void DeleteStage(EditSession session, string stageId)
        {
            if (IsVersion(session.Working)) throw new Exception(DeleteVersionForbidden);
            JsValue? stage = DocumentPaths.FindStage(session.Working, new JsString(stageId));
            if (!Js.Truthy(stage)) throw new Exception("Unknown stage: " + stageId);
            List<string> itemIds = Js.ArrayOrEmpty(Js.Get(stage, "items"), "stage.items").Items.Select(i => Js.ToJsString(Js.Get(i, "id"))).ToList();
            DropDependencies(session, new[] { stageId }, itemIds);
            if (session.Working.Get("riskRule") is JsObject riskEl && ElementModel.ContentOf(riskEl).Get("soonRules") is JsArray soon && soon.Items.Any(r => Js.IsString(Js.Get(r, "stage"), stageId)))
                session.Patch("riskRule", Js.Obj(("soonRules", new JsArray(soon.Items.Where(r => !Js.IsString(Js.Get(r, "stage"), stageId))))));
            foreach (string id in itemIds) session.Remove("item:" + id);
            session.Remove("stage:" + stageId);
        }

        private static bool Renumber(EditSession session, string kind, List<JsValue> seq, string? extraId = null, JsObject? extraPartial = null)
        {
            bool changed = false;
            for (int k = 0; k < seq.Count; k++)
            {
                JsValue x = seq[k];
                var partial = new JsObject();
                double want = (k + 1) * 10;
                if (!Js.StrictEquals(Js.Get(Js.Get(x, "def"), "order"), new JsNumber(want))) partial.Set("order", want);
                string id = Js.ToJsString(Js.Get(x, "id"));
                if (extraId is not null && extraId == id) Js.AssignInto(partial, extraPartial);
                if (partial.Count > 0) { PatchDef(session, kind, id, partial); changed = true; }
            }
            return changed;
        }

        private static List<JsValue> InsertAt(List<JsValue> list, JsValue node, double index)
        {
            JsValue? nodeId = Js.Get(node, "id");
            List<JsValue> rest = list.Where(x => !Js.StrictEquals(Js.Get(x, "id"), nodeId)).ToList();
            int at = (int)Math.Max(0, Math.Min(index, rest.Count));
            rest.Insert(at, node);
            return rest;
        }

        /// <summary>moveFieldToStage: the field goes to position index of a stage (another stage = def.stageId set); the target's fields are renumbered. False when nothing changed.</summary>
        public static bool MoveFieldToStage(EditSession session, string itemId, string stageId, double index)
        {
            FoundItem? f = DocumentPaths.FindItem(session.Working, itemId);
            if (f is null) throw new Exception("Unknown field: " + itemId);
            JsValue? target = DocumentPaths.FindStage(session.Working, new JsString(stageId));
            if (!Js.Truthy(target)) throw new Exception("Unknown stage: " + stageId);
            bool cross = !Js.IsString(Js.Get(f.Stage, "id"), stageId);
            return Renumber(session, "item", InsertAt(ItemsOf(target!), f.Item, index), cross ? itemId : null, cross ? Js.Obj(("stageId", stageId)) : null);
        }

        /// <summary>moveStageTo: the stage goes to position index among all stages; renumbered. False when nothing changed.</summary>
        public static bool MoveStageTo(EditSession session, string stageId, double index)
        {
            JsValue? stage = DocumentPaths.FindStage(session.Working, new JsString(stageId));
            if (!Js.Truthy(stage)) throw new Exception("Unknown stage: " + stageId);
            return Renumber(session, "stage", InsertAt(StagesOf(session.Working), stage!, index));
        }

        private static JsObject CopyProps(JsValue def)
        {
            JsObject props = ElementModel.ContentOf(def);
            props.Remove("stageId");
            props.Set("hidden", false);
            JsValue? type = props.Get("type");
            if ((Js.IsString(type, "approval") || Js.IsString(type, "gonogo")) && Js.Truthy(props.Get("config")))
            {
                JsValue? cfg = Js.DeepClone(props.Get("config"));
                if (cfg is JsObject c) { c.Remove("role"); c.Remove("roles"); }
                props.Set("config", cfg);
            }
            return props;
        }

        private static bool CopiesAccess(JsValue item) =>
            Js.Truthy(Js.Get(item, "access")) && !TeamRules.PerformersSpecOf(item).Damaged && !FieldTypeCatalog.IsDisplayOnly(Js.Get(Js.Get(item, "def"), "type"));

        /// <summary>duplicateField: a copy right after the field (new id, label + " (עותק)", visible, same performers); returns the new id.</summary>
        public static string DuplicateField(EditSession session, string itemId, Actor actor, string now, Func<double>? rng = null)
        {
            FoundItem? f = DocumentPaths.FindItem(session.Working, itemId);
            if (f is null) throw new Exception("Unknown field: " + itemId);
            JsObject props = CopyProps(Js.Get(f.Item, "def")!);
            if (Js.Truthy(props.Get("label"))) props.Set("label", Js.ToJsString(props.Get("label")) + " (עותק)");
            if (CopiesAccess(f.Item)) props.Set("access", ElementModel.ContentOf(Js.Get(f.Item, "access")));
            JsObject item = TemplateFactory.NewItem(Js.ToJsString(props.Get("type")), props, actor, now, rng, null, IsVersion(session.Working));
            List<JsValue> seq = ItemsOf(f.Stage);
            string stageId = Js.ToJsString(Js.Get(f.Stage, "id"));
            session.AddItem(stageId, item);
            JsValue copy = DocumentPaths.FindItem(session.Working, Js.ToJsString(item.Get("id")))!.Item;
            seq.Insert(seq.IndexOf(f.Item) + 1, copy);
            Renumber(session, "item", seq);
            return Js.ToJsString(item.Get("id"));
        }

        /// <summary>duplicateStage: a copy right after the stage with its visible fields (new ids, inner dependencies remapped, title + " (עותק)"); returns the new id.</summary>
        public static string DuplicateStage(EditSession session, string stageId, Actor actor, string now, Func<double>? rng = null)
        {
            JsValue? src = DocumentPaths.FindStage(session.Working, new JsString(stageId));
            if (!Js.Truthy(src)) throw new Exception("Unknown stage: " + stageId);
            JsObject sprops = ElementModel.ContentOf(Js.Get(src, "def"));
            sprops.Set("title", Js.ToJsString(Js.Get(Js.Get(src, "def"), "title")) + " (עותק)");
            sprops.Set("hidden", false);
            JsObject stage = TemplateFactory.NewStage(sprops, actor, now, rng);
            List<JsValue> visible = ItemsOf(src!).Where(i => !Js.Truthy(Js.Get(Js.Get(i, "def"), "hidden"))).ToList();
            var map = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (JsValue i in visible) map[Js.ToJsString(Js.Get(i, "id"))] = IdFactory.NewId("itm", rng);
            var items = (JsArray)stage.Get("items")!;
            foreach (JsValue i in visible)
            {
                JsObject props = CopyProps(Js.Get(i, "def")!);
                var deps = new JsArray();
                foreach (JsValue d in Js.ArrayOrEmpty(props.Get("dependsOn"), "dependsOn").Items)
                {
                    var c = new JsObject();
                    Js.AssignInto(c, d);
                    string? old = Js.AsString(Js.Get(d, "itemId"));
                    c.Set("itemId", old is not null && map.TryGetValue(old, out string? m) ? new JsString(m) : Js.Get(d, "itemId"));
                    deps.Add(c);
                }
                props.Set("dependsOn", deps);
                if (CopiesAccess(i)) props.Set("access", ElementModel.ContentOf(Js.Get(i, "access")));
                items.Add(TemplateFactory.NewItem(Js.ToJsString(props.Get("type")), props, actor, now, rng, map[Js.ToJsString(Js.Get(i, "id"))], IsVersion(session.Working)));
            }
            List<JsValue> seq = StagesOf(session.Working);
            session.AddStage(stage);
            seq.Insert(seq.IndexOf(src!) + 1, DocumentPaths.FindStage(session.Working, stage.Get("id"))!);
            Renumber(session, "stage", seq);
            return Js.ToJsString(stage.Get("id"));
        }

        private static IEnumerable<string> DependencyIds(JsValue node, string key) => DepsOf(Js.Get(node, "def")!).Items.Select(d => Js.ToJsString(Js.Get(d, key)));

        /// <summary>
        /// waitGraph: what each stage and field (by id) waits for, in one graph so that a cycle through both kinds is seen: a stage waits for the stages it depends on and for its counted
        /// fields; a field waits for the fields it depends on and, inherited from its stage, for the stages that stage depends on. combined = false keeps stages to stages and fields to fields.
        /// </summary>
        private static Dictionary<string, List<string>> WaitGraph(JsValue doc, bool combined)
        {
            var graph = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            foreach (JsValue s in StagesOf(doc))
            {
                List<string> stageDeps = DependencyIds(s, "stageId").ToList();
                IEnumerable<string> counted = combined && !Js.Truthy(Js.Get(Js.Get(s, "def"), "hidden"))
                    ? ItemsOf(s).Where(Compute.FieldState.IsCounted).Select(i => Js.ToJsString(Js.Get(i, "id")))
                    : Enumerable.Empty<string>();
                graph[Js.ToJsString(Js.Get(s, "id"))] = stageDeps.Concat(counted).ToList();
                foreach (JsValue i in ItemsOf(s))
                    graph[Js.ToJsString(Js.Get(i, "id"))] = DependencyIds(i, "itemId").Concat(combined ? stageDeps : Enumerable.Empty<string>()).ToList();
            }
            return graph;
        }

        private static bool Reaches(Dictionary<string, List<string>> graph, string from, ICollection<string> targets, HashSet<string>? seen = null)
        {
            if (targets.Contains(from)) return true;
            HashSet<string> visited = seen ?? new HashSet<string>(StringComparer.Ordinal);
            if (!visited.Add(from)) return false;
            return graph.TryGetValue(from, out List<string>? next) && next.Any(d => Reaches(graph, d, targets, visited));
        }

        private static IEnumerable<JsValue> CompletableItems(JsValue stage) =>
            ItemsOf(stage).Where(i => !Js.Truthy(Js.Get(Js.Get(i, "def"), "hidden")) && !FieldTypeCatalog.IsDisplayOnly(Js.Get(Js.Get(i, "def"), "type")));

        /// <summary>stageCandidates: visible stages, not the stage itself, not (transitively, through stages and fields) waiting for it or one of its fields; in stage order. combined = false: stage-to-stage cycles only.</summary>
        public static List<Candidate> StageCandidates(JsValue doc, string stageId, bool combined = true)
        {
            Dictionary<string, List<string>> graph = WaitGraph(doc, combined);
            var targets = new HashSet<string>(StringComparer.Ordinal) { stageId };
            JsValue? own = DocumentPaths.FindStage(doc, new JsString(stageId));
            if (combined && Js.Truthy(own)) foreach (JsValue i in CompletableItems(own!)) targets.Add(Js.ToJsString(Js.Get(i, "id")));
            return StagesOf(doc).Where(s => !Js.Truthy(Js.Get(Js.Get(s, "def"), "hidden")) && !Js.IsString(Js.Get(s, "id"), stageId) && !Reaches(graph, Js.ToJsString(Js.Get(s, "id")), targets))
                .Select(s => new Candidate(Js.ToJsString(Js.Get(s, "id")), Js.ToJsString(Js.Get(Js.Get(s, "def"), "title")))).ToList();
        }

        /// <summary>
        /// itemCandidates: visible, completable fields of visible stages, not the field itself, not (transitively, through fields and stages) waiting for it; labelled "stage › field".
        /// newInStageId: for a field not added yet, the stage it is going into. combined = false: field-to-field cycles only.
        /// </summary>
        public static List<Candidate> ItemCandidates(JsValue doc, string itemId, string? newInStageId = null, bool combined = true)
        {
            Dictionary<string, List<string>> graph = WaitGraph(doc, combined);
            var targets = new HashSet<string>(StringComparer.Ordinal) { itemId };
            if (newInStageId is not null && DocumentPaths.FindItem(doc, itemId) is null) targets.Add(newInStageId);
            var output = new List<Candidate>();
            foreach (JsValue s in StagesOf(doc).Where(s => !Js.Truthy(Js.Get(Js.Get(s, "def"), "hidden"))))
            {
                foreach (JsValue i in CompletableItems(s))
                {
                    string id = Js.ToJsString(Js.Get(i, "id"));
                    if (id == itemId || Reaches(graph, id, targets)) continue;
                    output.Add(new Candidate(id, Js.ToJsString(Js.Get(Js.Get(s, "def"), "title")) + " › " + Js.ToJsString(Js.Get(Js.Get(i, "def"), "label"))));
                }
            }
            return output;
        }
    }
}
