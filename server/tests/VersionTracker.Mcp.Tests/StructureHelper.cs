// Helpers of the stage-4b tests (docs/MCP_STAGE4B_PLAN.md): tool arguments for a file, JSON paths, get_version_structure and its stage / field rows, and the permission file of a user holding only the given objects.
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;

namespace VersionTracker.Mcp.Tests
{
    internal static class StructureHelper
    {
        public static JsValue? At(JsValue? v, params string[] keys)
        {
            foreach (string k in keys) v = Js.Get(v, k);
            return v;
        }

        /// <summary>The stage-3 world with fresh ids for what the tools create (the world's own ids came from the same seed).</summary>
        public static async Task<Stage3World> WorldAsync(string actAs)
        {
            Stage3World w = await Stage3World.CreateAsync(actAs);
            w.H.Reseed(424242);
            return w;
        }

        public static JsObject Args(Stage3World w, params (string, JsValue?)[] more)
        {
            JsObject a = Js.Obj(("file", w.File));
            foreach ((string k, JsValue? v) in more) a.Set(k, v);
            return a;
        }

        public static async Task<JsObject> StructureAsync(Stage3World w, string? candidatesFor = null) =>
            await w.H.OkAsync("get_version_structure", candidatesFor is null ? Args(w) : Args(w, ("candidatesFor", candidatesFor)));

        public static JsObject Stage(JsObject structure, int index) => (JsObject)((JsArray)structure.Get("stages")!)[index];

        public static JsObject StageById(JsObject structure, string id) => (JsObject)((JsArray)structure.Get("stages")!).Items.First(s => Js.IsString(Js.Get(s, "id"), id));

        /// <summary>The single stage of the stage-3 world (its fields are all in it).</summary>
        public static JsObject MainStage(JsObject structure) => Stage(structure, 0);

        public static JsObject Field(JsObject structure, string fieldId) =>
            (JsObject)((JsArray)structure.Get("stages")!).Items.SelectMany(s => ((JsArray)Js.Get(s, "fields")!).Items).First(f => Js.IsString(Js.Get(f, "id"), fieldId));

        public static string[] FieldIds(JsValue? stage) => ((JsArray)Js.Get(stage, "fields")!).Items.Select(f => Js.AsString(Js.Get(f, "id"))!).ToArray();

        public static string[] Strings(JsValue? list) => ((JsArray)list!).Items.Select(x => Js.AsString(x)!).ToArray();

        /// <summary>The version's stage element as stored (by id).</summary>
        public static JsObject StoredStage(JsObject doc, string stageId) => (JsObject)((JsArray)doc.Get("stages")!).Items.First(s => Js.IsString(Js.Get(s, "id"), stageId));

        public static JsObject StoredDef(JsObject doc, string fieldId) => (JsObject)Stage3World.ItemOf(doc, fieldId).Get("def")!;

        /// <summary>Enforcement on; Dana holds one role with exactly these objects.</summary>
        public static void Grant(McpHost h, params string[] objects)
        {
            h.WriteFile("config/permissions.json", Js.Obj(("schemaVersion", 1), ("enforcement", "on"),
                ("roles", ElementModel.NewElement(Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "role_struct"), ("name", "מבנה"), ("objects", Js.StringArray(objects)), ("hidden", false)) }))), McpHost.Dana, McpHost.T0)),
                ("positionRoles", new JsObject()), ("memberships", new JsObject())));
            JsObject users = h.ReadFile("config/users.json");
            ((JsObject)((JsObject)users.Get("users")!).Get(Stage3World.Dana)!).Set("directRoles", Js.StringArray(new[] { "role_struct" }));
            h.WriteFile("config/users.json", users);
        }
    }
}
