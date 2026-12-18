// Test helper: turns the JSON arguments of the recorded JS permission calls (perm-model / perm-required fixtures) into the typed C# values (spec, team index, scope, alternatives, context, requirement result); an argument the typed C# cannot hold is reported as Unrepresentable and the case is skipped and counted.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Elements;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Team;

namespace VersionTracker.Domain.Tests.Permissions
{
    /// <summary>A recorded JS argument the typed C# API cannot represent (e.g. a non-string user id in a hand-built team index).</summary>
    public sealed class UnrepresentableException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public UnrepresentableException(string message) : base(message) { }
    }

    /// <summary>Decoders for recorded arguments.</summary>
    public static class PermissionDecoders
    {
        /// <summary>Argument i, with {$undef:true} (and a missing argument) as C# null (= JS undefined).</summary>
        public static JsValue? Arg(JsArray args, int i)
        {
            if (i >= args.Count) return null;
            JsValue v = args[i];
            return v is JsObject o && o.Count == 1 && Js.StrictEquals(o.Get("$undef"), JsBoolean.True) ? null : v;
        }

        /// <summary>A required string.</summary>
        public static string Str(JsValue? v, string what) => v is JsString s ? s.Value : throw new UnrepresentableException(what + " is not a string");

        /// <summary>An optional string (undefined = null).</summary>
        public static string? OptStr(JsValue? v, string what) => v is null ? null : Str(v, what);

        /// <summary>A string array (undefined = null).</summary>
        public static List<string>? Strings(JsValue? v, string what)
        {
            if (v is null) return null;
            if (v is not JsArray a) throw new UnrepresentableException(what + " is not an array");
            return a.Items.Select(x => Str(x, what + "[]")).ToList();
        }

        /// <summary>A performers spec {mode, positions, damaged}; undefined/null = null.</summary>
        public static PerformersSpec? Spec(JsValue? v)
        {
            if (v is null || v is JsNull) return null;
            if (v is not JsObject o) throw new UnrepresentableException("spec is not an object");
            return new PerformersSpec(Str(o.Get("mode"), "spec.mode"), Strings(o.Get("positions"), "spec.positions") ?? new List<string>(), Js.Truthy(o.Get("damaged")));
        }

        /// <summary>A team index {byPosition, members, damagedKeys, damagedMap}; byPosition values that are not arrays are skipped (JS usersAt gives [] for them).</summary>
        public static TeamIndex TeamOf(JsValue? v)
        {
            if (v is not JsObject o) throw new UnrepresentableException("team index is not an object");
            var by = new List<KeyValuePair<string, List<string>>>();
            if (o.Get("byPosition") is JsObject bp)
            {
                foreach (string k in bp.Keys) if (bp.Get(k) is JsArray) by.Add(new KeyValuePair<string, List<string>>(k, Strings(bp.Get(k), "byPosition")!));
            }
            else if (o.Get("byPosition") is not null) throw new UnrepresentableException("byPosition is not an object");
            return new TeamIndex(by, Strings(o.Get("members"), "members") ?? throw new UnrepresentableException("members missing"),
                Strings(o.Get("damagedKeys"), "damagedKeys") ?? new List<string>(), Js.Truthy(o.Get("damagedMap")));
        }

        /// <summary>An optional team index (undefined = null).</summary>
        public static TeamIndex? OptTeamOf(JsValue? v) => v is null ? null : TeamOf(v);

        /// <summary>A scope; undefined/null = null.</summary>
        public static PermissionScope? Scope(JsValue? v)
        {
            if (v is null || v is JsNull) return null;
            if (v is not JsObject o) throw new UnrepresentableException("scope is not an object");
            return new PermissionScope(o.Get("productId"), o.Get("versionId"), Strings(o.Get("memberIds"), "memberIds"), Strings(o.Get("managerIds"), "managerIds"), o.Get("ref"), o.Get("file"));
        }

        /// <summary>An alternative: {object, scope} or {tier, ...}.</summary>
        public static Alternative Alt(JsValue? v)
        {
            if (v is not JsObject o) throw new UnrepresentableException("alternative is not an object");
            if (o.Has("tier"))
            {
                return new TierAlternative(Str(o.Get("tier"), "tier"))
                {
                    Scope = Scope(o.Get("scope")),
                    ProductId = o.Get("productId"),
                    UserIds = Strings(o.Get("userIds"), "userIds"),
                    Positions = Strings(o.Get("positions"), "positions"),
                    Spec = Spec(o.Get("spec")),
                    Team = OptTeamOf(o.Get("team")),
                    Key = OptStr(o.Get("key"), "key")
                };
            }
            return new ObjectAlternative(Str(o.Get("object"), "object"), Scope(o.Get("scope")));
        }

        /// <summary>The access context {perms, enforcement, settings, usersDoc}.</summary>
        public static AccessContext Ctx(JsValue? v)
        {
            if (v is not JsObject o) throw new UnrepresentableException("ctx is not an object");
            JsValue? enforcement = o.Get("enforcement");
            if (enforcement is not null && enforcement is not JsString && Js.Truthy(enforcement)) throw new UnrepresentableException("enforcement is not a string");
            return new AccessContext(o.Get("perms"), enforcement is JsString s ? s.Value : null, o.Get("settings"), o.Get("usersDoc"));
        }

        /// <summary>A requirement result {requirements, exempt, invalid}.</summary>
        public static RequiredResult Required(JsValue? v)
        {
            if (v is not JsObject o) throw new UnrepresentableException("required is not an object");
            var res = new RequiredResult();
            foreach (JsValue r in ((JsArray?)o.Get("requirements"))?.Items ?? Enumerable.Empty<JsValue>())
            {
                res.Requirements.Add(new Requirement(Str(Js.Get(r, "path"), "path"), ((JsArray)Js.Get(r, "anyOf")!).Items.Select(Alt).ToList(), OptStr(Js.Get(r, "gate"), "gate")));
            }
            foreach (JsValue e in ((JsArray?)o.Get("exempt"))?.Items ?? Enumerable.Empty<JsValue>()) res.Exempt.Add(new PathReason(Str(Js.Get(e, "path"), "path"), Str(Js.Get(e, "reason"), "reason")));
            foreach (JsValue i in ((JsArray?)o.Get("invalid"))?.Items ?? Enumerable.Empty<JsValue>())
            {
                res.Invalid.Add(new PathReason(Str(Js.Get(i, "path"), "path"), Str(Js.Get(i, "reason"), "reason"), OptStr(Js.Get(i, "cause"), "cause")));
            }
            return res;
        }

        /// <summary>The facts of a requiredForDocument ctx (undefined/null = none): flags as true/false/other, archiveScope as a scope when truthy, the rest as JSON.</summary>
        public static DocumentFacts Facts(JsValue? v)
        {
            if (v is null || v is JsNull) return new DocumentFacts();
            if (v is not JsObject o) throw new UnrepresentableException("facts is not an object");
            return new DocumentFacts
            {
                ArchiveCopyEqual = DocumentFacts.Flag(o.Get("archiveCopyEqual")),
                LiveCopyMatchesArchive = DocumentFacts.Flag(o.Get("liveCopyMatchesArchive")),
                TemplateExists = DocumentFacts.Flag(o.Get("templateExists")),
                TemplatePerformers = o.Get("templatePerformers"),
                ArchiveNameTaken = DocumentFacts.Flag(o.Get("archiveNameTaken")),
                LiveCopyEqual = DocumentFacts.Flag(o.Get("liveCopyEqual")),
                ArchiveCopySameId = DocumentFacts.Flag(o.Get("archiveCopySameId")),
                ArchiveContentMatches = DocumentFacts.Flag(o.Get("archiveContentMatches")),
                LiveExists = DocumentFacts.Flag(o.Get("liveExists")),
                ArchiveScope = Js.Truthy(o.Get("archiveScope")) ? Scope(o.Get("archiveScope")) : null,
                ArchiveStatus = o.Get("archiveStatus")
            };
        }

        /// <summary>The actor of a ctx ({id, name}); undefined/null = no actor.</summary>
        public static Actor? ActorOf(JsValue? v)
        {
            if (v is null || v is JsNull) return null;
            return new Actor(Str(Js.Get(v, "id"), "actor.id"), Js.Get(v, "name") is JsString n ? n.Value : null);
        }
    }
}
