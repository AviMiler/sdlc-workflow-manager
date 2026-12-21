// set_version_component_value (docs/MCP_STAGE6B_PLAN.md, free-form builder round 2): the value of a field of a field group of a version's component, written as the tab's field editor writes it through the field engine: `componentData.<cmp>.fields.<fld>` = {data, kind} (path cmp:<cmp>.field:<fld>; kind = the field's current type), the sent keys merged into the data (into nothing when the stored value was entered under an older type). A checkbox is the engine's task type ({done}). Permission and the released / cancelled lock are the authorizer's.
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using VersionTracker.Domain.Components;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Versions;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Versions;

namespace VersionTracker.Mcp.Tools.VersionComponentTools
{
    /// <summary>The field value write tool.</summary>
    public static class ComponentValueTools
    {
        private static readonly (string, JsObject) FileArg = StructureReadTools.FileArg;
        private static readonly (string, JsObject) ComponentArg = VersionComponentAccess.ComponentArg;
        private static readonly (string, JsObject) FieldArg = ("fieldId", Schema.Str("The field id (fld_xxxxxxxx) from get_version_component (a visible field of a visible field group)"));

        private const string ValueHelp = "value = the data keys of the field type (a key sent as null or \"\" is cleared): text and textarea {text} · number {number} · date {date: YYYY-MM-DD} · person {userId: a registered, active user} · select {selected: option id from get_version_component} · link {url, label} · checkbox {done: true|false}.";

        /// <summary>The one tool.</summary>
        public static IEnumerable<ToolSpec> All() => new[]
        {
            new ToolSpec("set_version_component_value", "Set a component field value",
                "Fill a field of a field group of a component of a live version, as its tab does. The keys you send replace those keys of the value, the others stay; a value entered under an older type of the field (fields[].value.frozen) is replaced whole under the current type. " + ValueHelp + " rev = the field's value rev from get_version_component (fields[].value.rev, null while nothing was written). A hidden field or a field of a hidden block cannot be written. The server refuses everything in a released or cancelled version.",
                Schema.Object(Schema.Props(new[] { FileArg, ComponentArg, FieldArg, ("rev", FieldSchema.ValueRev), ("value", Schema.AnyObject("The data keys to write (see the tool description)")) }, Schema.WriteCommon()), "file", "componentId", "fieldId", "rev", "value"), false, false, SetValueAsync)
        };

        private static async Task<JsObject> SetValueAsync(ToolContext ctx)
        {
            string file = VersionTools.VersionFile(ctx);
            string cmpId = ctx.Args.Id("componentId", "cmp");
            string fieldId = ctx.Args.Id("fieldId", "fld");
            int? rev = ctx.Args.Rev();
            JsObject value = ctx.Args.OptionalObject("value") ?? throw ToolFailure.Invalid("'value' is required (an object of the field type's data keys)");
            var users = new UserDirectory(ctx.Gate.UsersDoc);
            string path = ComponentData.FieldPath(cmpId, fieldId);
            return await VersionComponentWriter.EditAsync(ctx, file, cmpId, (session, extras, e) =>
            {
                (JsObject block, JsObject field) = VersionComponentAccess.VisibleField(e.Comp.Def, fieldId);
                FieldAccess.CheckRev(session.Base, path, rev, "The field's value", "get_version_component");
                JsObject item = ComponentData.FieldItem(session.Base, cmpId, field);
                JsValue? def = item.Get("def");
                string type = Js.AsString(Js.Get(def, "type"))!;
                string? frozen = ComponentData.FrozenFieldKind(session.Base, cmpId, field);
                JsObject current = (JsObject)Js.Get(item.Get("value"), "data")!; // empty when the stored value is frozen under an older type: the write replaces it
                PayloadResult p = ValuePayload.PartialFor(type, Js.Get(def, "config"), current, value, users);
                if (p.Partial is null)
                    throw ToolFailure.Invalid("The value is not valid for a " + Js.AsString(field.Get("type")) + " field; nothing was written.", Js.Obj(("problems", new JsArray(p.Problems.Select(x => (JsValue)x.ToJs())))));
                JsObject merged = FieldValues.MergeData(current, p.Partial);
                session.Set(path, Js.Obj(("data", merged), ("kind", field.Get("type"))), ctx.Args.Note);
                var warnings = new JsArray();
                if (frozen is not null) warnings.Add("The stored value was entered when the field was a " + frozen + " field; it was replaced, not merged, under the current type.");
                if (type == "link" && Js.Get(merged, "url") is JsString url && url.Value.Trim().Length > 0 && !UrlRules.IsWebUrl(url.Value))
                    warnings.Add("The url is not an http/https web address: the page shows it as plain text, not as a link.");
                extras.Set("path", path);
                extras.Set("blockId", block.Get("id"));
                extras.Set("field", Js.Obj(("id", fieldId), ("label", field.Get("label")), ("type", field.Get("type"))));
                extras.Set("data", merged);
                extras.Set("warnings", warnings);
            }).ConfigureAwait(false);
        }
    }
}
