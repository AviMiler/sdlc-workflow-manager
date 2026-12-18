// The release gate (port of releaseGate / checkStatusChange in js/model/rules.js with compute.visibleStages and isCounted): on a move to "released", visible block/warn fields that are not complete block (enforce + block) or warn.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Rules
{
    /// <summary>One gate entry: {stageId, stageTitle, itemId, label, requirement} (values as stored).</summary>
    public sealed record GateEntry(JsValue? StageId, JsValue? StageTitle, JsValue? ItemId, JsValue? Label, JsValue? Requirement)
    {
        /// <summary>The JS object (undefined parts omitted).</summary>
        public JsObject ToJs() => Js.Obj(("stageId", StageId), ("stageTitle", StageTitle), ("itemId", ItemId), ("label", Label), ("requirement", Requirement));
    }

    /// <summary>The gate result: mode, allowed, needsConfirm, blockers, warnings.</summary>
    public sealed record GateResult(JsValue Mode, bool Allowed, bool NeedsConfirm, IReadOnlyList<GateEntry> Blockers, IReadOnlyList<GateEntry> Warnings)
    {
        /// <summary>{mode, allowed, needsConfirm, blockers, warnings}.</summary>
        public JsObject ToJs() => Js.Obj(("mode", Mode), ("allowed", Allowed), ("needsConfirm", NeedsConfirm),
            ("blockers", new JsArray(Blockers.Select(b => (JsValue)b.ToJs()))), ("warnings", new JsArray(Warnings.Select(w => (JsValue)w.ToJs()))));
    }

    /// <summary>Release gate rules.</summary>
    public static class ReleaseGate
    {
        /// <summary>checkStatusChange: only the move to "released" goes through the gate.</summary>
        public static GateResult CheckStatusChange(JsValue? doc, JsValue? newStatus)
        {
            if (!Js.IsString(newStatus, "released")) return new GateResult(new JsString("n/a"), true, false, new GateEntry[0], new GateEntry[0]);
            return Gate(doc);
        }

        /// <summary>releaseGate: enforce = block-level incomplete fields block, warn-level ones warn; warn = everything warns; off = nothing.</summary>
        public static GateResult Gate(JsValue? doc)
        {
            JsValue? rules = Js.Get(doc, "rules");
            JsValue mode = Js.Or(Js.And(rules, () => Js.Get(rules, "releaseGate")), new JsString("warn"))!;
            var blockers = new List<GateEntry>();
            var warnings = new List<GateEntry>();
            if (Js.IsString(mode, "off")) return new GateResult(mode, true, false, blockers, warnings);
            foreach (JsValue stage in VisibleStages(doc))
            {
                List<JsValue> counted = Js.ArrayOrEmpty(Js.Get(stage, "items"), "stage.items").Items.Where(IsCounted).ToList();
                foreach (JsValue item in counted)
                {
                    if (ItemCompletion.IsItemComplete(item)) continue;
                    JsValue? def = Js.Get(item, "def");
                    var entry = new GateEntry(Js.Get(stage, "id"), Js.Get(Js.Get(stage, "def"), "title"), Js.Get(item, "id"), Js.Get(def, "label"), Js.Get(def, "requirement"));
                    if (Js.IsString(mode, "enforce") && Js.IsString(Js.Get(def, "requirement"), "block")) blockers.Add(entry);
                    else warnings.Add(entry);
                }
            }
            bool allowed = blockers.Count == 0;
            return new GateResult(mode, allowed, allowed && warnings.Count > 0, blockers, warnings);
        }

        /// <summary>compute.isCounted: visible, has a value, and is block/warn.</summary>
        public static bool IsCounted(JsValue item)
        {
            JsValue? def = Js.Get(item, "def");
            if (Js.Truthy(Js.Get(def, "hidden")) || ItemCompletion.IsDisplayOnly(Js.Get(def, "type"))) return false;
            JsValue? requirement = Js.Get(def, "requirement");
            return Js.IsString(requirement, "block") || Js.IsString(requirement, "warn");
        }

        /// <summary>compute.visibleStages: non-hidden stages sorted by def.order (stable; a missing or non-finite order sorts last).</summary>
        public static List<JsValue> VisibleStages(JsValue? doc)
        {
            List<JsValue> visible = Js.ArrayOrEmpty(Js.Get(doc, "stages"), "doc.stages").Items.Where(s => !Js.Truthy(Js.Get(Js.Get(s, "def"), "hidden"))).ToList();
            double Ord(JsValue s) => Js.Get(Js.Get(s, "def"), "order") is JsNumber n && !double.IsNaN(n.Value) && !double.IsInfinity(n.Value) ? n.Value : double.PositiveInfinity;
            return visible.Select((s, i) => (s, i)).OrderBy(x => Ord(x.s)).ThenBy(x => x.i).Select(x => x.s).ToList();
        }
    }
}
