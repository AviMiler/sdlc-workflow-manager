// The error a refused remove throws (JS: an Error named 'ForbiddenError' carrying .verdict).
using System;

namespace VersionTracker.Application.Authorization
{
    /// <summary>A refused remove (JS: Error named 'ForbiddenError' with .verdict).</summary>
    public sealed class ForbiddenException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public ForbiddenException(string message, Verdict verdict) : base(message) { Verdict = verdict; }

        /// <summary>The refusing verdict.</summary>
        public Verdict Verdict { get; }
    }
}
