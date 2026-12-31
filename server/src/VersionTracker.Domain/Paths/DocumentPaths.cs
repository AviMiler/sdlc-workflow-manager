// Element lookup and placement in documents by dirty path (port of getAt/setAt/addWhole/removeWhole/ensureItemValue/mapSlot/recordsOf/fieldsOf/findStage/findItem in js/core/paths.js).
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Paths
{
    /// <summary>A stage and one of its items.</summary>
    public sealed record FoundItem(JsValue Stage, JsValue Item);

    /// <summary>Where a map-element path lives: document key and element key.</summary>
    public sealed record MapSlot(string Map, string Key)
    {
        /// <summary>{map, key}.</summary>
        public JsObject ToJs() => Js.Obj(("map", Map), ("key", Key));
    }

    /// <summary>Document navigation, same behaviour as js/core/paths.js.</summary>
    public static class DocumentPaths
    {
        private static bool IsMapKind(string kind) =>
            kind == "screen" || kind == "sideList" || kind == "team" || kind == "manager" || kind == "owner" || kind == "lead" || kind == "membership"
            || kind == "positionRole" || kind == "component" || kind == "block" || kind == "mcpTool" || kind == "mcpRequest";

        private static MapSlot SlotOf(ParsedPath p)
        {
            if (p.Kind == "screen") return new MapSlot("linkedScreens", p.ScreenId!);
            if (p.Kind == "sideList") return new MapSlot("sideLists", p.ListId!);
            return new MapSlot(p.Map!, p.Key!);
        }

        /// <summary>Where a map-element path lives in the document; null for any other kind.</summary>
        public static MapSlot? MapSlotOf(string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            return p.Kind == "screen" || p.Kind == "sideList" || p.Map is not null ? SlotOf(p) : null;
        }

        /// <summary>The records map of one component in a version (componentData.&lt;cmp&gt;.records); create makes the missing containers. Null when absent and not created.</summary>
        public static JsValue? RecordsOf(JsObject doc, string componentId, bool create)
        {
            JsValue? c = Holder(doc, componentId, create);
            if (c is null) return null;
            if (!Js.IsPlain(Js.Get(c, "records"))) { if (!create) return null; Js.Set(c, "records", new JsObject()); }
            return Js.Get(c, "records");
        }

        /// <summary>The fields map of one component in a version (componentData.&lt;cmp&gt;.fields); create makes the missing containers. Null when absent and not created.</summary>
        public static JsValue? FieldsOf(JsObject doc, string componentId, bool create)
        {
            JsValue? c = Holder(doc, componentId, create);
            if (c is null) return null;
            if (!Js.IsPlain(Js.Get(c, "fields"))) { if (!create) return null; Js.Set(c, "fields", new JsObject()); }
            return Js.Get(c, "fields");
        }

        private static JsValue? Holder(JsObject doc, string componentId, bool create)
        {
            if (!Js.IsPlain(doc.Get("componentData"))) { if (!create) return null; doc.Set("componentData", new JsObject()); }
            JsValue cd = doc.Get("componentData")!;
            JsValue? holder = Js.HasOwn(cd, componentId) ? Js.Get(cd, componentId) : null;
            if (!Js.IsPlain(holder)) { if (!create) return null; Js.Set(cd, componentId, new JsObject()); }
            return Js.Get(cd, componentId);
        }

        /// <summary>The stage whose id === stageId, or null.</summary>
        public static JsValue? FindStage(JsValue doc, JsValue? stageId)
        {
            foreach (JsValue s in Js.ArrayOrEmpty(Js.Get(doc, "stages"), "doc.stages").Items)
            {
                if (Js.StrictEquals(Js.Get(s, "id"), stageId)) return s;
            }
            return null;
        }

        /// <summary>The stage and item for an item id, or null.</summary>
        public static FoundItem? FindItem(JsValue doc, string itemId)
        {
            foreach (JsValue stage in Js.ArrayOrEmpty(Js.Get(doc, "stages"), "doc.stages").Items)
            {
                foreach (JsValue item in Js.ArrayOrEmpty(Js.Get(stage, "items"), "stage.items").Items)
                {
                    if (Js.IsString(Js.Get(item, "id"), itemId)) return new FoundItem(stage, item);
                }
            }
            return null;
        }

        /// <summary>The element (or stage/item/scalar value for those kinds) at a path, or C# null (undefined).</summary>
        public static JsValue? GetAt(JsObject doc, string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            switch (p.Kind)
            {
                case "meta": { JsValue? meta = Js.Get(doc, "meta"); return Js.Truthy(meta) ? Js.Get(meta, p.Field!) : null; }
                case "rules": return Js.Get(doc, "rules");
                case "riskRule": return Js.Get(doc, "riskRule");
                case "templateDef": return Js.Get(doc, "def");
                case "list":
                case "scalar": return Js.Get(doc, p.Name!);
                case "stage": return FindStage(doc, new JsString(p.StageId!));
                case "stageDef": { JsValue? s = FindStage(doc, new JsString(p.StageId!)); return Js.Truthy(s) ? Js.Get(s, "def") : null; }
                case "stageAccess": { JsValue? s = FindStage(doc, new JsString(p.StageId!)); return Js.Truthy(s) ? Js.Get(s, "access") : null; }
                case "user": { JsValue? users = Js.Get(doc, "users"); return Js.Truthy(users) ? Js.Get(users, p.UserId!) : null; }
                case "cmpRecord":
                {
                    JsValue? records = RecordsOf(doc, p.ComponentId!, false);
                    return records is not null && Js.HasOwn(records, p.RecordId!) ? Js.Get(records, p.RecordId!) : null;
                }
                case "cmpField":
                case "cmpFieldEntry":
                {
                    JsValue? fields = FieldsOf(doc, p.ComponentId!, false);
                    JsValue? f = fields is not null && Js.HasOwn(fields, p.FieldId!) ? Js.Get(fields, p.FieldId!) : null;
                    if (p.Kind == "cmpField") return f;
                    return Js.IsPlain(f) && Js.IsPlain(Js.Get(f, "entries")) && Js.HasOwn(Js.Get(f, "entries"), p.Key!) ? Js.Get(Js.Get(f, "entries"), p.Key!) : null;
                }
                case "sideEntry":
                {
                    JsValue? list = GetAt(doc, "sidelist:" + p.ListId);
                    return Js.IsPlain(list) && Js.IsPlain(Js.Get(list, "entries")) && Js.HasOwn(Js.Get(list, "entries"), p.Key!) ? Js.Get(Js.Get(list, "entries"), p.Key!) : null;
                }
            }
            if (IsMapKind(p.Kind))
            {
                MapSlot slot = SlotOf(p);
                JsValue? map = Js.Get(doc, slot.Map);
                return Js.IsPlain(map) && Js.HasOwn(map, slot.Key) ? Js.Get(map, slot.Key) : null;
            }
            FoundItem? found = FindItem(doc, p.ItemId!);
            if (found is null) return null;
            if (p.Kind == "item") return found.Item;
            if (p.Kind == "itemDef") return Js.Get(found.Item, "def");
            if (p.Kind == "itemValue") return Js.Get(found.Item, "value");
            if (p.Kind == "itemAccess") return Js.Get(found.Item, "access");
            JsValue? value = Js.Get(found.Item, "value");
            return Js.Truthy(value) && Js.Truthy(Js.Get(value, "entries")) ? Js.Get(Js.Get(value, "entries"), p.Key!) : null;
        }

        /// <summary>def.stageId is the authoritative parent of an item: moves the item to that stage when it names another existing stage.</summary>
        private static void Relocate(JsValue doc, FoundItem found)
        {
            JsValue? def = Js.Get(found.Item, "def");
            JsValue? target = Js.And(def, () => Js.Get(def, "stageId"));
            if (!Js.Truthy(target) || Js.StrictEquals(target, Js.Get(found.Stage, "id"))) return;
            JsValue? dest = FindStage(doc, target);
            if (dest is null) return;
            JsArray items = (JsArray)Js.Get(found.Stage, "items")!;
            items.Items.RemoveAt(items.Items.IndexOf(found.Item));
            JsArray destItems = EnsureArray(dest, "items");
            destItems.Add(found.Item);
        }

        private static JsArray EnsureArray(JsValue holder, string key)
        {
            JsValue? cur = Js.Get(holder, key);
            if (!Js.Truthy(cur)) { cur = new JsArray(); Js.Set(holder, key, cur); }
            if (cur is JsArray a) return a;
            throw new JsTypeError(key + ".push is not a function");
        }

        private static JsValue EnsureObject(JsValue holder, string key)
        {
            JsValue? cur = Js.Get(holder, key);
            if (!Js.Truthy(cur)) { cur = new JsObject(); Js.Set(holder, key, cur); }
            return cur!;
        }

        /// <summary>Puts an element (or scalar) at a path, replacing the existing one. Returns false if the container (stage/item/side list) does not exist.</summary>
        public static bool SetAt(JsObject doc, string path, JsValue? el)
        {
            ParsedPath p = PathGrammar.Parse(path);
            switch (p.Kind)
            {
                case "meta": Js.Set(EnsureObject(doc, "meta"), p.Field!, el); return true;
                case "rules": doc.Set("rules", el); return true;
                case "riskRule": doc.Set("riskRule", el); return true;
                case "templateDef": doc.Set("def", el); return true;
                case "list":
                case "scalar": doc.Set(p.Name!, el); return true;
                case "user": Js.Set(EnsureObject(doc, "users"), p.UserId!, el); return true;
                case "cmpRecord": Js.Set(RecordsOf(doc, p.ComponentId!, true), p.RecordId!, el); return true;
                case "cmpField": Js.Set(FieldsOf(doc, p.ComponentId!, true), p.FieldId!, el); return true;
                case "cmpFieldEntry":
                {
                    JsValue fields = FieldsOf(doc, p.ComponentId!, true)!;
                    if (!Js.IsPlain(Js.Get(fields, p.FieldId!))) Js.Set(fields, p.FieldId!, new JsObject());
                    JsValue f = Js.Get(fields, p.FieldId!)!;
                    if (!Js.IsPlain(Js.Get(f, "entries"))) Js.Set(f, "entries", new JsObject());
                    Js.Set(Js.Get(f, "entries"), p.Key!, el);
                    return true;
                }
                case "sideEntry":
                {
                    JsValue? list = GetAt(doc, "sidelist:" + p.ListId);
                    if (!Js.IsPlain(list)) return false;
                    if (!Js.IsPlain(Js.Get(list, "entries"))) Js.Set(list, "entries", new JsObject());
                    Js.Set(Js.Get(list, "entries"), p.Key!, el);
                    return true;
                }
                case "stage":
                {
                    JsArray stages = Js.ArrayOrEmpty(doc.Get("stages"), "doc.stages");
                    for (int i = 0; i < stages.Count; i++)
                    {
                        if (Js.IsString(Js.Get(stages[i], "id"), p.StageId!)) { stages.Items[i] = el ?? JsNull.Instance; return true; }
                    }
                    return false;
                }
                case "stageDef": { JsValue? s = FindStage(doc, new JsString(p.StageId!)); if (s is null) return false; Js.Set(s, "def", el); return true; }
                case "stageAccess": { JsValue? s = FindStage(doc, new JsString(p.StageId!)); if (s is null) return false; Js.Set(s, "access", el); return true; }
            }
            if (IsMapKind(p.Kind))
            {
                MapSlot slot = SlotOf(p);
                if (!Js.IsPlain(doc.Get(slot.Map))) doc.Set(slot.Map, new JsObject());
                Js.Set(doc.Get(slot.Map), slot.Key, el);
                return true;
            }
            FoundItem? f2 = FindItem(doc, p.ItemId!);
            if (f2 is null) return false;
            if (p.Kind == "item")
            {
                JsArray items = (JsArray)Js.Get(f2.Stage, "items")!;
                items.Items[items.Items.IndexOf(f2.Item)] = el ?? JsNull.Instance;
                return true;
            }
            if (p.Kind == "itemDef") { Js.Set(f2.Item, "def", el); Relocate(doc, f2); return true; }
            if (p.Kind == "itemAccess") { Js.Set(f2.Item, "access", el); return true; }
            if (p.Kind == "itemValue")
            {
                JsValue? oldValue = Js.Get(f2.Item, "value");
                JsValue? entries = Js.And(oldValue, () => Js.Get(oldValue, "entries"));
                Js.Set(f2.Item, "value", el);
                if (entries is not null && Js.Get(el, "entries") is null) Js.Set(el, "entries", entries);
                return true;
            }
            JsValue? value = Js.Get(f2.Item, "value");
            if (!Js.Truthy(value)) return false;
            Js.Set(EnsureObject(value!, "entries"), p.Key!, el);
            return true;
        }

        /// <summary>Creates the value element of an item that exists but has none. Never replaces one. False if the item does not exist.</summary>
        public static bool EnsureItemValue(JsObject doc, string itemId, JsValue el)
        {
            FoundItem? f = FindItem(doc, itemId);
            if (f is null) return false;
            if (!Js.Truthy(Js.Get(f.Item, "value"))) Js.Set(f.Item, "value", el);
            return true;
        }

        /// <summary>Adds a whole stage, item or user. Items go to the stage named by their def.stageId when it exists, else to parentStageId. False if no such parent or not a whole path.</summary>
        public static bool AddWhole(JsObject doc, string path, JsValue? obj, JsValue? parentStageId)
        {
            ParsedPath p = PathGrammar.Parse(path);
            if (p.Kind == "stage") { EnsureArray(doc, "stages").Add(obj); return true; }
            if (p.Kind == "user") { Js.Set(EnsureObject(doc, "users"), p.UserId!, obj); return true; }
            if (p.Kind == "item")
            {
                JsValue? def = Js.And(obj, () => Js.Get(obj, "def"));
                JsValue? ownId = Js.And(def, () => Js.Get(def, "stageId"));
                JsValue? own = Js.Truthy(ownId) ? FindStage(doc, ownId) : null;
                JsValue? s = Js.Truthy(own) ? own : FindStage(doc, parentStageId);
                if (!Js.Truthy(s)) return false;
                EnsureArray(s!, "items").Add(obj);
                return true;
            }
            return false;
        }

        /// <summary>Removes one element (permanent deletion): a stage with its fields, a field, a list row, or a map element; a version component takes its data along. False when it is not there or not removable.</summary>
        public static bool RemoveWhole(JsObject doc, string path)
        {
            ParsedPath p = PathGrammar.Parse(path);
            if (!Js.Truthy(GetAt(doc, path))) return false;
            switch (p.Kind)
            {
                case "stage":
                {
                    JsArray stages = Js.ArrayOrEmpty(doc.Get("stages"), "doc.stages");
                    for (int i = 0; i < stages.Count; i++)
                    {
                        if (Js.IsString(Js.Get(stages[i], "id"), p.StageId!)) { stages.Items.RemoveAt(i); return true; }
                    }
                    return false;
                }
                case "item":
                {
                    FoundItem f = FindItem(doc, p.ItemId!)!;
                    JsArray items = (JsArray)Js.Get(f.Stage, "items")!;
                    items.Items.RemoveAt(items.Items.IndexOf(f.Item));
                    return true;
                }
                case "entry": return RemoveKey(Js.Get(Js.Get(FindItem(doc, p.ItemId!)!.Item, "value"), "entries"), p.Key!);
                case "sideEntry": return RemoveKey(Js.Get(GetAt(doc, "sidelist:" + p.ListId), "entries"), p.Key!);
                case "cmpRecord": return RemoveKey(RecordsOf(doc, p.ComponentId!, false), p.RecordId!);
                case "user": return RemoveKey(doc.Get("users"), p.UserId!);
                case "screen":
                case "sideList":
                case "team":
                case "manager":
                case "owner":
                case "lead":
                case "component":
                case "block":
                {
                    MapSlot slot = SlotOf(p);
                    RemoveKey(doc.Get(slot.Map), slot.Key);
                    if (p.Kind == "component") RemoveKey(doc.Get("componentData"), slot.Key);
                    return true;
                }
                default: return false;
            }
        }

        private static bool RemoveKey(JsValue? holder, string key) => holder is JsObject o && o.Remove(key);
    }
}
