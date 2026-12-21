// Parity: every storage scenario (save algorithm outcomes incl. retries and read-back verify, createDocument, writeVerified, remove, migrate, loadDir with a client cache, ensureConfig, authorizer hook placement) gives the same results, the same final file texts and the same authorizer views as the former js/core/storage.js over fakeFs recorded in storage.json (frozen reference data since the JS store was removed, 2026-12-21).
using System.Collections.Generic;
using System.Threading.Tasks;
using VersionTracker.Domain.Json;
using VersionTracker.Tests.Shared;
using VersionTracker.Tests.Shared.Storage;
using Xunit;

namespace VersionTracker.Application.Tests.Storage
{
    public sealed class StorageParityTests
    {
        public static IEnumerable<object[]> Scenarios => Parity.Rows("storage");

        [Theory]
        [MemberData(nameof(Scenarios))]
        public async Task ScenarioMatchesJs(int index, string label)
        {
            JsObject scenario = Parity.Case("storage", index);
            JsValue? expect = scenario.Get("expect");
            ScenarioOutcome outcome = await ScenarioRunner.RunAsync(scenario, new ParityDocumentStore());
            JsArray expectedResults = (JsArray)Js.Get(expect, "results")!;
            for (int i = 0; i < expectedResults.Count; i++) Parity.Same(expectedResults[i], Parity.NormalizeParseErrors(outcome.Results[i]), label + " / op " + i);
            Parity.Same(Js.Get(expect, "files"), outcome.Files, label + " / files");
            Parity.Same(Js.Get(expect, "seen"), outcome.Seen, label + " / authorizer saw");
        }
    }
}
