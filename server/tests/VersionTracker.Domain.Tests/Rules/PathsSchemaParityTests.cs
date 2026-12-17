// Parity: the path grammar and document navigation (parsePath, getAt, setAt, addWhole, removeWhole, ensureItemValue, mapSlot, recordsOf, fieldsOf) and the schema rules (maxVersionFor, classify, upgrade, validateShape) match the JS implementation, including the document state after each mutation.
using System;
using System.Collections.Generic;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Paths;
using VersionTracker.Domain.Schema;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Rules
{
    public sealed class PathsSchemaParityTests
    {
        public static IEnumerable<object[]> PathCases => Parity.Rows("paths");
        public static IEnumerable<object[]> SchemaCases => Parity.Rows("schema");

        private static JsValue Bool(bool b) => JsBoolean.Of(b);
        private static JsValue OrNull(JsValue? v) => v ?? JsNull.Instance;

        [Theory]
        [MemberData(nameof(PathCases))]
        public void Paths(int index, string label)
        {
            JsObject c = Parity.Case("paths", index);
            string op = Js.AsString(c.Get("op"))!;
            string path = Js.AsString(c.Get("path")) ?? "";
            JsObject doc = c.Get("docName") is JsString dn && op != "parsePath" && op != "mapSlot"
                ? (c.Get("doc") is JsObject inline ? (JsObject)Js.DeepClone(inline)! : Parity.Doc("paths", dn.Value))
                : new JsObject();
            Parity.Check(c, () => op switch
            {
                "parsePath" => PathGrammar.Parse(path).ToJs(),
                "getAt" => DocumentPaths.GetAt(doc, path),
                "mapSlot" => DocumentPaths.MapSlotOf(path)?.ToJs() ?? (JsValue)JsNull.Instance,
                "setAt" => Bool(DocumentPaths.SetAt(doc, path, Js.DeepClone(c.Get("el")))),
                "addWhole" => Bool(DocumentPaths.AddWhole(doc, path, Js.DeepClone(c.Get("obj")), c.Get("parent"))),
                "removeWhole" => Bool(DocumentPaths.RemoveWhole(doc, path)),
                "ensureItemValue" => Bool(DocumentPaths.EnsureItemValue(doc, Js.AsString(c.Get("itemId"))!, Js.DeepClone(c.Get("el"))!)),
                "recordsOf" => OrNull(DocumentPaths.RecordsOf(doc, Js.AsString(c.Get("componentId"))!, Js.Truthy(c.Get("create")))),
                "fieldsOf" => OrNull(DocumentPaths.FieldsOf(doc, Js.AsString(c.Get("componentId"))!, Js.Truthy(c.Get("create")))),
                _ => throw new InvalidOperationException("unknown op " + op)
            }, label);
            if (c.Get("after") is JsValue after) Parity.Same(after, doc, label + " (document after)");
        }

        [Theory]
        [MemberData(nameof(SchemaCases))]
        public void Schema(int index, string label)
        {
            JsObject c = Parity.Case("schema", index);
            Parity.Check(c, () =>
            {
                switch (Js.AsString(c.Get("fn")))
                {
                    case "maxVersionFor": return new JsNumber(SchemaRules.MaxVersionFor(Js.AsString(c.Get("path"))!));
                    case "classify":
                        int? max = c.Get("maxVersion") is JsNumber n ? (int)n.Value : null;
                        ReadOutcome r = SchemaRules.Classify(Js.AsString(c.Get("text"))!, max);
                        if (r.State == "corrupt" && r.Error!.StartsWith("JSON parse failed: ", StringComparison.Ordinal)) r = r with { Error = "JSON parse failed: <engine message>" };
                        return r.ToJs();
                    case "upgrade": return OrNull(SchemaRules.Upgrade(Js.AsString(c.Get("path"))!, c.Get("doc")));
                    case "validateShape": return SchemaRules.ValidateShape(Js.AsString(c.Get("kind"))!, c.Get("doc")).ToJs();
                    default: throw new InvalidOperationException("unknown fn");
                }
            }, label);
        }
    }
}
