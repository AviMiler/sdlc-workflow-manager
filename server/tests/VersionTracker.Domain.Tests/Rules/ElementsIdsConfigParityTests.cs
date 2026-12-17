// Parity: elements (newElement, applyChange, contentOf, contentEquals, isEmptyValueContent), ids (newId, rand4, isId) and the config defaults match the JS implementation case by case.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Config;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Ids;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using Xunit;

namespace VersionTracker.Domain.Tests.Rules
{
    public sealed class ElementsIdsConfigParityTests
    {
        public static IEnumerable<object[]> ElementCases => Parity.Rows("elements");
        public static IEnumerable<object[]> IdCases => Parity.Rows("ids");
        public static IEnumerable<object[]> ConfigCases => Parity.Rows("config");

        [Theory]
        [MemberData(nameof(ElementCases))]
        public void Elements(int index, string label)
        {
            JsObject c = Parity.Case("elements", index);
            JsValue? args = c.Get("args");
            JsValue? A(string k) => Js.Get(args, k);
            Parity.Check(c, () => Js.AsString(c.Get("fn")) switch
            {
                "newElement" => ElementModel.NewElement(A("content"), Parity.ActorOf(A("actor")), Js.AsString(A("now"))!, A("note")),
                "applyChange" => ElementModel.ApplyChange(A("el")!, A("content"), Parity.ActorOf(A("actor")), Js.AsString(A("now"))!, A("note")),
                "contentOf" => ElementModel.ContentOf(A("el")),
                "contentEquals" => ElementModel.ContentEquals(A("a"), A("b")),
                "isEmptyValueContent" => ElementModel.IsEmptyValueContent(A("content")),
                _ => throw new InvalidOperationException("unknown fn")
            }, label);
        }

        [Theory]
        [MemberData(nameof(IdCases))]
        public void Ids(int index, string label)
        {
            JsObject c = Parity.Case("ids", index);
            Func<double> Rng()
            {
                List<double> values = ((JsArray)c.Get("rng")!).Items.Select(v => ((JsNumber)v).Value).ToList();
                int i = 0;
                return () => values[i++ % values.Count];
            }
            Parity.Check(c, () => Js.AsString(c.Get("fn")) switch
            {
                "newId" => IdFactory.NewId(Js.AsString(c.Get("prefix"))!, Rng()),
                "rand4" => IdFactory.Rand4(Rng()),
                "isId" => IdFactory.IsId(c.Get("input") is JsString s ? s.Value : (object?)c.Get("input"), Js.AsString(c.Get("prefix"))),
                _ => throw new InvalidOperationException("unknown fn")
            }, label);
        }

        [Theory]
        [MemberData(nameof(ConfigCases))]
        public void ConfigDefaultsMatch(int index, string label)
        {
            JsObject c = Parity.Case("config", index);
            JsValue actual = Js.AsString(c.Get("fn")) switch
            {
                "defaultSettings" => ConfigDefaults.DefaultSettings(Parity.ActorOf(c.Get("actor")), Js.AsString(c.Get("now"))!),
                "emptyUsers" => ConfigDefaults.EmptyUsers(),
                "folders" => Js.StringArray(ConfigDefaults.Folders),
                "files" => Js.Obj(("settings", ConfigDefaults.SettingsPath), ("users", ConfigDefaults.UsersPath)),
                "systemActor" => ConfigDefaults.SystemActor.ToBy(),
                _ => throw new InvalidOperationException("unknown fn")
            };
            Parity.Same(c.Get("value"), actual, label);
        }
    }
}
