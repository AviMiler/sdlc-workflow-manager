// Authorizer verdict {ok:true} | {ok:false, reason, denied:[{path, objects, reason}], error} and its JS shape.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Application.Authorization
{
    /// <summary>One refused path: {path, objects, reason}.</summary>
    public sealed record DeniedItem(string Path, IReadOnlyList<string> Objects, string Reason)
    {
        /// <summary>{path, objects, reason}.</summary>
        public JsObject ToJs() => Js.Obj(("path", Path), ("objects", Js.StringArray(Objects)), ("reason", Reason));
    }

    /// <summary>An authorizer verdict. Reason: 'forbidden' | 'lockout' | 'locked' | 'unknown-path'.</summary>
    public sealed record Verdict(bool Ok, string? Reason = null, IReadOnlyList<DeniedItem>? Denied = null, string? Error = null)
    {
        /// <summary>{ok:true}.</summary>
        public static readonly Verdict Allow = new Verdict(true);

        /// <summary>The denied list as JS (undefined when absent).</summary>
        public JsArray? DeniedJs() => Denied is null ? null : new JsArray(Denied.Select(d => (JsValue)d.ToJs()));

        /// <summary>{ok, reason, denied, error} (undefined parts omitted).</summary>
        public JsObject ToJs() => Js.Obj(("ok", Ok), ("reason", Str(Reason)), ("denied", DeniedJs()), ("error", Str(Error)));

        private static JsValue? Str(string? s) => s is null ? null : new JsString(s);
    }
}
