// Parity: the permission model (users, team, manager grants, permissions, versionAccess, release gate, risk rule) and the requirement rules (fileKind, requiredObjects, requiredForDocument, evaluate) give the JS results for every call the JS permission tests made (perm-model.json, perm-required.json). Phase-B2 cases must be refused by C# (NotImplemented); C# may refuse more (counted), never less.
using System;
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Permissions;
using VersionTracker.Domain.Permissions.Requirements;
using VersionTracker.Domain.Rules;
using VersionTracker.Domain.Team;
using VersionTracker.Domain.Users;
using VersionTracker.Tests.Shared;
using Xunit;
using Xunit.Abstractions;
using Xunit.Sdk;
using static VersionTracker.Domain.Tests.Permissions.PermissionDecoders;

namespace VersionTracker.Domain.Tests.Permissions
{
    public sealed class PermissionParityTests
    {
        private readonly ITestOutputHelper output;

        public PermissionParityTests(ITestOutputHelper output) { this.output = output; }

        private static JsArray Strs(IEnumerable<string> v) => Js.StringArray(v.ToList());

        private static JsValue Bool(bool b) => b ? JsBoolean.True : JsBoolean.False;

        private static JsValue? Model(string fn, JsArray a)
        {
            JsValue? A(int i) => Arg(a, i);
            switch (fn)
            {
                case "users.statusOf": return new JsString(UserRules.StatusOf(A(0)));
                case "users.positionsOf": return new JsArray(UserRules.PositionsOf(A(0)));
                case "team.usersAt": return Strs(TeamOf(A(0)).UsersAt(Str(A(1), "positionId")));
                case "team.performersSpec": return TeamRules.PerformersSpecOf(A(0)).ToJs();
                case "team.validatePerformers":
                {
                    JsValue? opts = A(1);
                    if (opts is not null && opts is not JsObject) throw new UnrepresentableException("opts");
                    return Strs(TeamRules.ValidatePerformers(A(0), opts is null ? null : Js.Get(opts, "type"), opts is null ? null : Js.Get(opts, "approvalMode")));
                }
                case "team.teamKey": return new JsString(TeamRules.TeamKey(A(0), A(1)));
                case "team.parseTeamKey":
                {
                    var p = TeamRules.ParseTeamKey(A(0));
                    return p is null ? JsNull.Instance : Js.Obj(("positionId", p.Value.PositionId), ("userId", p.Value.UserId));
                }
                case "team.teamIndex": return TeamRules.TeamIndexOf(A(0)).ToJs();
                case "team.positionsOfDoc": return Strs(TeamRules.PositionsOfDoc(A(0)));
                case "team.stagePositions": return Strs(TeamRules.StagePositions(A(0)));
                case "team.unstaffedPositions": return Strs(TeamRules.UnstaffedPositions(A(0), OptTeamOf(A(1))));
                case "team.performersOf": return Strs(TeamRules.PerformersOf(A(0), TeamOf(A(1))));
                case "team.waitingFor": return Strs(TeamRules.WaitingFor(A(0), TeamOf(A(1))));
                case "team.lockedCount": return new JsNumber(TeamRules.LockedCount(A(0), Str(A(1), "positionId"), OptTeamOf(A(2))));
                case "team.fieldCount": return new JsNumber(TeamRules.FieldCount(A(0), Str(A(1), "positionId")));
                case "team.itemsWithoutPerformers": return new JsArray(TeamRules.ItemsWithoutPerformers(A(0)).Select(o => (JsValue)o));
                case "team.specAllows": return Bool(TeamRules.SpecAllows(A(0), Spec(A(1)), TeamOf(A(2))));
                case "team.slotAllows": return Bool(TeamRules.SlotAllows(A(0), Spec(A(1)), Str(A(2), "key"), TeamOf(A(3))));
                case "team.canPerform": return Bool(TeamRules.CanPerform(A(0), A(1), TeamOf(A(2))));
                case "team.approvalModeOf": return new JsString(TeamRules.ApprovalModeOf(A(0)));
                case "team.isSlotted": return Bool(TeamRules.IsSlotted(A(0)));
                case "team.slotKeys": return Strs(TeamRules.SlotKeys(A(0)));
                case "team.canActForSlot": return Bool(TeamRules.CanActForSlot(A(0), A(1), Str(A(2), "key"), TeamOf(A(3))));
                case "team.isApproved": return Bool(TeamRules.IsApproved(A(0)));
                case "team.isRejected": return Bool(TeamRules.IsRejected(A(0)));
                case "managerGrants.grantsOf": return Strs(ManagerGrants.GrantsOf(A(0)));
                case "managerGrants.isGranted": return Bool(ManagerGrants.IsGranted(A(0), A(1)));
                case "managerGrants.validate":
                {
                    var r = ManagerGrants.Validate(A(0));
                    return Js.Obj(("ok", r.Ok), ("invalid", r.Invalid));
                }
                case "managerGrants.content": return ManagerGrants.Content(A(0));
                case "permissions.seedPermissions": return PermissionCatalog.SeedPermissions(ActorOf(A(0)) ?? throw new UnrepresentableException("actor"), Str(A(1), "now"));
                case "permissions.enforcementOf": return new JsString(PermissionRules.EnforcementOf(A(0), OptStr(A(1), "state")));
                case "permissions.userRecord": return (JsValue?)PermissionRules.UserRecord(A(0), A(1)) ?? JsNull.Instance;
                case "permissions.effectiveObjects": return Strs(PermissionRules.EffectiveObjects(A(0), A(1)));
                case "permissions.withImplied": return new JsArray(PermissionCatalog.WithImplied(A(0) as JsArray ?? throw new UnrepresentableException("objects")));
                case "permissions.impliedBy": return PermissionCatalog.ImpliedBy(A(0), A(1)) is string implied ? new JsString(implied) : JsNull.Instance;
                case "permissions.isProductMember": return Bool(PermissionRules.IsProductMember(A(0), A(1), A(2)));
                case "permissions.scopeOfVersion": return PermissionRules.ScopeOfVersion(A(0)).ToJs();
                case "permissions.can": return Bool(PermissionRules.Can(A(0), Str(A(1), "objectId"), Scope(A(2)), Ctx(A(3))));
                case "permissions.activeHolders": return Strs(PermissionRules.ActiveHolders(A(0), A(1), OptStr(A(2), "objectId")));
                case "permissions.checkInvariants":
                {
                    JsValue? s = A(0);
                    var r = PermissionRules.CheckInvariants(Js.Get(s, "permsBefore"), Js.Get(s, "permsAfter"), Js.Get(s, "usersBefore"), Js.Get(s, "usersAfter"));
                    return r.Ok ? Js.Obj(("ok", true)) : Js.Obj(("ok", false), ("reason", r.Reason!));
                }
                case "versionAccess.ownersOf": return Strs(VersionAccess.OwnersOf(A(0), A(1)));
                case "versionAccess.managersOf": return Strs(VersionAccess.ManagersOf(A(0)));
                case "versionAccess.malformedOwners": return Strs(VersionAccess.MalformedOwners(A(0)));
                case "versionAccess.malformedManagers": return Strs(VersionAccess.MalformedManagers(A(0)));
                case "versionAccess.isMine": return Bool(VersionAccess.IsMine(A(0), A(1)));
                case "versionAccess.tierAllows": return Bool(VersionAccess.TierAllows(A(0), Alt(A(1)) as TierAlternative ?? throw new UnrepresentableException("not a tier"), Ctx(A(2))));
                case "versionAccess.ownsAny": return Bool(VersionAccess.OwnsAny(A(0), Ctx(A(1))));
                case "versionAccess.isManager":
                case "versionAccess.canManageTeam": return Bool(VersionAccess.IsManager(A(0), Scope(A(1)), Ctx(A(2))));
                case "versionAccess.isOwner": return Bool(VersionAccess.IsOwner(A(0), A(1), Ctx(A(2))));
                case "versionAccess.canPerform": return Bool(VersionAccess.CanPerform(A(0), A(1), A(2), Ctx(A(3))));
                case "versionAccess.canActForSlot": return Bool(VersionAccess.CanActForSlot(A(0), A(1), Str(A(2), "key"), A(3), Ctx(A(4))));
                case "rules.checkStatusChange": return ReleaseGate.CheckStatusChange(A(0), A(1)).ToJs();
                case "compute.isRiskRule": return Bool(RiskRules.IsRiskRule(A(0)));
                default: throw new InvalidOperationException("no C# mapping for " + fn);
            }
        }

        /// <summary>The C# result of a requirement call, and whether C# refused part of it as phase B2.</summary>
        private static (JsValue? Value, bool NotImplemented) Required(string fn, JsArray a)
        {
            JsValue? A(int i) => Arg(a, i);
            switch (fn)
            {
                case "required.fileKind": return (new JsString(FileKinds.Of(Str(A(0), "path"))), false);
                case "required.requiredObjects":
                {
                    JsValue? ctx = A(2);
                    RequiredResult r = RequiredObjects.Of(A(0) as JsObject ?? throw new UnrepresentableException("dirty"), A(1) as JsObject ?? throw new UnrepresentableException("fresh"),
                        Str(Js.Get(ctx, "file"), "file"), ActorOf(Js.Get(ctx, "actor")));
                    return (r.ToJs(), r.NotImplemented.Count > 0);
                }
                case "required.requiredForDocument":
                {
                    RequiredResult r = RequiredForDocument.Of(Str(A(0), "op"), Str(A(1), "file"), A(2));
                    return (r.ToJs(), r.NotImplemented.Count > 0);
                }
                case "required.evaluate":
                    return (Evaluation.Evaluate(PermissionDecoders.Required(A(0)), A(1), Ctx(A(2))).ToJs(), false);
                default: throw new InvalidOperationException("no C# mapping for " + fn);
            }
        }

        private void RunAll(string file, Func<string, JsArray, (JsValue? Value, bool NotImplemented)> run)
        {
            JsArray cases = Parity.CasesOf(file);
            var failures = new List<string>();
            int compared = 0, skipped = 0, stricter = 0, b2 = 0;
            var skipReasons = new Dictionary<string, int>();
            for (int i = 0; i < cases.Count; i++)
            {
                var c = (JsObject)Parity.Resolve(file, cases[i])!;
                string fn = Js.AsString(c.Get("fn"))!;
                bool isB2 = Js.Truthy(c.Get("b2"));
                (JsValue? Value, bool NotImplemented) actual = (null, false);
                Exception? thrown = null;
                try
                {
                    actual = run(fn, (JsArray)c.Get("args")!);
                }
                catch (UnrepresentableException e)
                {
                    skipped++;
                    skipReasons[fn + ": " + e.Message] = skipReasons.TryGetValue(fn + ": " + e.Message, out int n) ? n + 1 : 1;
                    continue;
                }
                catch (Exception e) { thrown = e; }
                if (isB2)
                {
                    b2++;
                    if (thrown is not null || !actual.NotImplemented) failures.Add("#" + i + " " + fn + ": phase-B2 case not refused by C# (" + (thrown?.Message ?? Parity.Pretty(actual.Value)) + ")");
                    continue;
                }
                if (thrown is null && actual.NotImplemented) { stricter++; continue; }
                try
                {
                    var (value, _) = actual;
                    Parity.Check(c, () => thrown is not null ? throw thrown : value, "#" + i + " " + fn);
                    compared++;
                }
                catch (XunitException e) { failures.Add(e.Message); }
                catch (Exception e) { failures.Add("#" + i + " " + fn + ": " + e.Message); }
            }
            output.WriteLine(file + ": " + cases.Count + " cases, " + compared + " identical, " + b2 + " phase-B2 refused, " + stricter + " refused by C# only (stricter), " + skipped + " skipped (unrepresentable)");
            foreach (var kv in skipReasons) output.WriteLine("  skipped " + kv.Value + " x " + kv.Key);
            if (failures.Count > 0) throw new XunitException(failures.Count + " mismatch(es):\n" + string.Join("\n\n", failures.Take(15)));
        }

        [Fact]
        public void ModelMatchesJs() => RunAll("perm-model", (fn, a) => (Model(fn, a), false));

        [Fact]
        public void RequirementsMatchJs() => RunAll("perm-required", Required);
    }
}
