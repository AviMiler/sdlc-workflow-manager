// delete_template, delete_template_component and delete_template_field_part (stages and fields are deleted by delete_template_stage / delete_template_field in TemplateEditTools).
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Mcp.Tools.Read;
using VersionTracker.Mcp.Tools.Templates;

namespace VersionTracker.Mcp.Tools.Delete
{
    /// <summary>Template delete tools.</summary>
    internal static class TemplateDeleteTools
    {
        private static readonly (string, JsObject) TemplateIdArg = ("templateId", Schema.Str("Template id (tpl_xxxxxxxx)"));

        internal static IEnumerable<ToolSpec> All() => new[]
        {
            DeleteSupport.Tool("delete_template", "Delete template", "Permanently delete a whole template. Refused while an active version was opened from it (verdict.denied lists them; archived versions are not checked).",
                new[] { TemplateIdArg, ("templateRev", Schema.Int("The template file's templateRev from get_template; a different current value returns 'stale'", 1)) }, new[] { "templateId", "templateRev" }, TemplateAsync),
            DeleteSupport.Tool("delete_template_component", "Delete template component", "Permanently delete a component from the template's component list (the library component stays).",
                new[] { TemplateIdArg, ("componentId", Schema.Str("Component id (cmp_xxxxxxxx) of get_template components")), ("rev", Schema.Int("The list entry's rev from get_template (components[].rev)", 1)) }, new[] { "templateId", "componentId", "rev" }, ComponentAsync),
            DeleteSupport.Tool("delete_template_field_part", "Delete template field option", "Permanently delete one option, checklist entry or table column (or a column's option) from a field of the template.",
                new[] { TemplateIdArg, ("fieldId", Schema.Str("Field id")), ("partId", Schema.Str("Id of the option / entry / column (opt_ / ent_ / col_)")), ("defRev", Schema.Int("The field's defRev from get_template", 1)) }, new[] { "templateId", "fieldId", "partId", "defRev" }, FieldPartAsync)
        };

        private static Task<JsObject> TemplateAsync(ToolContext c)
        {
            string id = c.Args.Id("templateId", "tpl");
            return FileDeleter.DeleteAsync(c, DataReader.TemplatePath(id), "Template " + id, c.Args.Int("templateRev", 1));
        }

        private static Task<JsObject> ComponentAsync(ToolContext c)
        {
            string templateId = c.Args.Id("templateId", "tpl");
            string path = "component:" + c.Args.Id("componentId", "cmp");
            int rev = c.Args.Int("rev", 1);
            return TemplateWriter.EditAsync(c, templateId, null, (s, _) => { TemplateWriter.CheckRev(s, path, rev, "The component list entry"); s.Remove(path); });
        }

        private static Task<JsObject> FieldPartAsync(ToolContext c)
        {
            string templateId = c.Args.Id("templateId", "tpl");
            string fieldId = c.Args.Id("fieldId", "itm");
            string partId = c.Args.String("partId");
            int defRev = c.Args.Int("defRev", 1);
            string path = "item:" + fieldId + ".def";
            return TemplateWriter.EditAsync(c, templateId, null, (s, _) =>
            {
                TemplateWriter.CheckRev(s, path, defRev, "Field " + fieldId);
                var config = (JsObject)Js.DeepClone(Js.Or(ElementModel.ContentOf(s.Get(path)).Get("config"), new JsObject()))!;
                if (!DeleteSupport.RemovePart(config, partId)) throw ToolFailure.NotFound("Field " + fieldId + " has no option, entry or column " + partId);
                TemplateEditTools.Patch(s, path, Js.Obj(("config", config)), c.Args.Note);
            });
        }
    }
}
