// Shared test (linked into every test project): reports the .NET runtime the tests run on, and fails when test-runtimes.ps1 asked for a specific major version (VT_EXPECT_RUNTIME_MAJOR) and got another.
using System;
using System.Runtime.InteropServices;
using Xunit;
using Xunit.Abstractions;

namespace VersionTracker.Tests.Shared
{
    /// <summary>Proves which runtime executed the suite.</summary>
    public sealed class RuntimeInfoTests
    {
        private readonly ITestOutputHelper output;

        /// <summary>Creates the test.</summary>
        public RuntimeInfoTests(ITestOutputHelper output) { this.output = output; }

        /// <summary>Runtime major version matches the requested one (when one was requested).</summary>
        [Fact]
        public void RunsOnTheRequestedRuntime()
        {
            output.WriteLine("Runtime: " + RuntimeInformation.FrameworkDescription + " (" + Environment.Version + ")");
            string? expected = Environment.GetEnvironmentVariable("VT_EXPECT_RUNTIME_MAJOR");
            if (!string.IsNullOrEmpty(expected)) Assert.Equal(int.Parse(expected), Environment.Version.Major);
        }
    }
}
