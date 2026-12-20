// Stage and field dependencies (port of stageMet / itemMet / stageDependencies / itemEditState in js/model/rules.js): a field is locked while a "block" dependency of it or of its stage is unmet; "warn" dependencies only warn.
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;

namespace VersionTracker.Domain.Compute
{
    /// <summary>Same behaviour as the rules.js dependency helpers.</summary>
    public static class Dependencies
    {
        /// <summary>stageMet: the stage is missing, hidden, done, or has no counted field.</summary>
        public static bool StageMet(JsValue doc, JsValue? stageId)
        {
            JsValue? s = DocumentPaths.FindStage(doc, stageId);
            if (s is null) return true;
            string state = VersionState.StageState(s);
            if (state == "hidden" || state == "done") return true;
            return VersionState.VisibleValueItems(s).FindAll(i => FieldState.IsCounted(i)).Count == 0;
        }

        /// <summary>itemMet: the field is missing, hidden (itself or its stage), or complete.</summary>
        public static bool ItemMet(JsValue doc, JsValue? itemId)
        {
            FoundItem? f = itemId is JsString id ? DocumentPaths.FindItem(doc, id.Value) : null;
            if (f is null || Js.Truthy(Js.Get(Js.Get(f.Item, "def"), "hidden")) || Js.Truthy(Js.Get(Js.Get(f.Stage, "def"), "hidden"))) return true;
            return FieldState.IsComplete(f.Item);
        }

        /// <summary>stageDependencies: {locked, blocks:[{stageId,title,mode}], warnings:[...]} of a stage's unmet stage dependencies.</summary>
        public static JsObject StageDependencies(JsValue doc, JsValue? stageId)
        {
            var blocks = new JsArray();
            var warnings = new JsArray();
            JsValue? stage = DocumentPaths.FindStage(doc, stageId);
            if (stage is not null)
            {
                foreach (JsValue d in Js.ArrayOrEmpty(Js.Get(Js.Get(stage, "def"), "dependsOn"), "def.dependsOn").Items)
                {
                    JsValue? depId = Js.Get(d, "stageId");
                    if (StageMet(doc, depId)) continue;
                    JsValue? dep = DocumentPaths.FindStage(doc, depId);
                    JsObject entry = Js.Obj(("stageId", depId), ("title", dep is not null ? Js.Get(Js.Get(dep, "def"), "title") : depId), ("mode", Js.Get(d, "mode")));
                    (Js.IsString(Js.Get(d, "mode"), "block") ? blocks : warnings).Add(entry);
                }
            }
            return Js.Obj(("locked", blocks.Count > 0), ("blocks", blocks), ("warnings", warnings));
        }

        /// <summary>itemEditState: {locked, blocks, warnings}: the field's own dependencies plus those of its stage.</summary>
        public static JsObject ItemEditState(JsValue doc, string itemId)
        {
            var blocks = new JsArray();
            var warnings = new JsArray();
            FoundItem? f = DocumentPaths.FindItem(doc, itemId);
            if (f is null) return Js.Obj(("locked", false), ("blocks", blocks), ("warnings", warnings));
            JsObject sd = StageDependencies(doc, Js.Get(f.Stage, "id"));
            foreach (JsValue b in ((JsArray)sd.Get("blocks")!).Items) blocks.Add(b);
            foreach (JsValue w in ((JsArray)sd.Get("warnings")!).Items) warnings.Add(w);
            foreach (JsValue d in Js.ArrayOrEmpty(Js.Get(Js.Get(f.Item, "def"), "dependsOn"), "def.dependsOn").Items)
            {
                JsValue? depId = Js.Get(d, "itemId");
                if (ItemMet(doc, depId)) continue;
                FoundItem? dep = depId is JsString s ? DocumentPaths.FindItem(doc, s.Value) : null;
                JsObject entry = Js.Obj(("itemId", depId), ("label", dep is not null ? Js.Get(Js.Get(dep.Item, "def"), "label") : depId), ("mode", Js.Get(d, "mode")));
                (Js.IsString(Js.Get(d, "mode"), "block") ? blocks : warnings).Add(entry);
            }
            return Js.Obj(("locked", blocks.Count > 0), ("blocks", blocks), ("warnings", warnings));
        }
    }
}
