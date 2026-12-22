// Guard against a structure edit that introduces a dependency deadlock (port of js/model/dependencyCycles.js): the real runtime wait graph and the fields a change newly deadlocks, as ids or as validation problems.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Templates
{
    /// <summary>Same behaviour as js/model/dependencyCycles.js (newDeadlock, fieldNames).</summary>
    public static class DependencyCycles
    {
        /// <summary>The problem code of an edit that would deadlock a field.</summary>
        public const string Deadlock = "dependency-deadlock";

        private sealed class WaitGraph
        {
            public Dictionary<string, List<string>> Edges { get; } = new Dictionary<string, List<string>>(StringComparer.Ordinal);

            /// <summary>The visible value fields of visible stages, in order.</summary>
            public List<(string Id, string Name)> Fields { get; } = new List<(string, string)>();
        }

        private sealed record Analysis(Dictionary<string, HashSet<string>> Reach, HashSet<string> Cyclic, HashSet<string> Stuck);

        private static bool Hidden(JsValue node) => Js.Truthy(Js.Get(Js.Get(node, "def"), "hidden"));

        private static string Id(JsValue node) => Js.ToJsString(Js.Get(node, "id"));

        private static IEnumerable<string> DependencyIds(JsValue node, string key) =>
            Js.ArrayOrEmpty(Js.Get(Js.Get(node, "def"), "dependsOn"), "dependsOn").Items.Select(d => Js.ToJsString(Js.Get(d, key)));

        private static List<JsValue> ActiveItems(JsValue stage) =>
            StructureOps.ItemsOf(stage).Where(i => !Hidden(i) && !FieldTypeCatalog.IsDisplayOnly(Js.Get(Js.Get(i, "def"), "type"))).ToList();

        /// <summary>A field waits for its field dependencies and its stage's stage dependencies; a stage for its counted fields. Hidden and missing targets are met.</summary>
        private static WaitGraph GraphOf(JsValue doc)
        {
            List<JsValue> stages = StructureOps.StagesOf(doc).Where(s => !Hidden(s)).ToList();
            var stageIds = new HashSet<string>(stages.Select(Id), StringComparer.Ordinal);
            var itemIds = new HashSet<string>(stages.SelectMany(ActiveItems).Select(Id), StringComparer.Ordinal);
            var graph = new WaitGraph();
            foreach (JsValue s in stages)
            {
                List<string> stageDeps = DependencyIds(s, "stageId").Where(stageIds.Contains).ToList();
                graph.Edges[Id(s)] = ActiveItems(s).Where(Compute.FieldState.IsCounted).Select(Id).ToList();
                foreach (JsValue i in ActiveItems(s))
                {
                    graph.Edges[Id(i)] = DependencyIds(i, "itemId").Where(itemIds.Contains).Concat(stageDeps).ToList();
                    JsValue? label = Js.Get(Js.Get(i, "def"), "label");
                    graph.Fields.Add((Id(i), Js.ToJsString(Js.Get(Js.Get(s, "def"), "title")) + " › " + (Js.Truthy(label) ? Js.ToJsString(label) : Id(i))));
                }
            }
            return graph;
        }

        private static HashSet<string> Reachable(Dictionary<string, List<string>> edges, string from)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal);
            var todo = new Stack<string>(edges.TryGetValue(from, out List<string>? first) ? first : new List<string>());
            while (todo.Count > 0)
            {
                string id = todo.Pop();
                if (!seen.Add(id) || !edges.TryGetValue(id, out List<string>? next)) continue;
                foreach (string n in next) todo.Push(n);
            }
            return seen;
        }

        private static Analysis Analyse(WaitGraph w)
        {
            var reach = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            foreach ((string id, string _) in w.Fields) reach[id] = Reachable(w.Edges, id);
            var cyclic = new HashSet<string>(reach.Where(p => p.Value.Contains(p.Key)).Select(p => p.Key), StringComparer.Ordinal);
            var stuck = new HashSet<string>(reach.Where(p => cyclic.Contains(p.Key) || p.Value.Overlaps(cyclic)).Select(p => p.Key), StringComparer.Ordinal);
            return new Analysis(reach, cyclic, stuck);
        }

        /// <summary>newDeadlock: fields that were there and become uncompletable, or lie on a cycle none of whose fields was on one before; in document order. Empty = the change is fine.</summary>
        public static List<string> NewDeadlock(JsValue before, JsValue after)
        {
            WaitGraph wb = GraphOf(before);
            WaitGraph wa = GraphOf(after);
            Analysis a = Analyse(wa);
            if (a.Cyclic.Count == 0) return new List<string>();
            Analysis b = Analyse(wb);
            var was = new HashSet<string>(wb.Fields.Select(f => f.Id), StringComparer.Ordinal);
            bool KnotWasThere(string id) => a.Reach[id].Append(id).Any(other => b.Cyclic.Contains(other) && (other == id || (a.Reach.TryGetValue(other, out HashSet<string>? back) && back.Contains(id))));
            return wa.Fields.Select(f => f.Id).Where(id => (was.Contains(id) && a.Stuck.Contains(id) && !b.Stuck.Contains(id)) || (a.Cyclic.Contains(id) && !KnotWasThere(id))).ToList();
        }

        /// <summary>The newly deadlocked fields as problems, each naming its field ("stage › field").</summary>
        public static List<TemplateProblem> Problems(JsValue before, JsValue after)
        {
            List<string> ids = NewDeadlock(before, after);
            if (ids.Count == 0) return new List<TemplateProblem>();
            Dictionary<string, string> names = GraphOf(after).Fields.ToDictionary(f => f.Id, f => f.Name, StringComparer.Ordinal);
            return ids.Select(id => new TemplateProblem("item:" + id + ".def", Deadlock,
                "this change creates a dependency cycle: \"" + names[id] + "\" would wait forever. Change the dependencies first.")).ToList();
        }
    }
}
