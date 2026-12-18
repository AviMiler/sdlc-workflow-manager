// The scope a permission check runs in (js/model/permissions.js VersionScope and the other scope shapes): a version scope from scopeOfVersion, a system scope {productId}, or an unresolved {ref:'version', file, productId}; plus the context the checks read (permissions, enforcement, settings, users).
using System.Collections.Generic;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Permissions
{
    /// <summary>
    /// A scope. Version scope: ProductId, VersionId, MemberIds (team members plus managers), ManagerIds. System scope: ProductId only (MemberIds null).
    /// Ref scope: Ref ('version') + File + ProductId, resolved by the authorizer. Undefined parts are C# null.
    /// </summary>
    public sealed record PermissionScope(JsValue? ProductId, JsValue? VersionId = null, IReadOnlyList<string>? MemberIds = null, IReadOnlyList<string>? ManagerIds = null, JsValue? Ref = null, JsValue? File = null)
    {
        /// <summary>A system scope {productId}.</summary>
        public static PermissionScope System(JsValue? productId) => new PermissionScope(productId);

        /// <summary>True for an unresolved {ref:'version'} scope.</summary>
        public bool IsVersionRef => Js.IsString(Ref, "version");

        /// <summary>The JS object: {ref, file, productId, versionId, memberIds, managerIds} without the undefined parts.</summary>
        public JsObject ToJs() => Js.Obj(
            ("ref", Ref), ("file", File), ("productId", ProductId), ("versionId", VersionId),
            ("memberIds", MemberIds is null ? null : Js.StringArray(MemberIds)), ("managerIds", ManagerIds is null ? null : Js.StringArray(ManagerIds)));
    }

    /// <summary>What the checks read: the permissions document, the enforcement mode (null = derived from Perms), settings (owners, manager grants) and the users document (position holders).</summary>
    public sealed record AccessContext(JsValue? Perms, string? Enforcement = null, JsValue? Settings = null, JsValue? UsersDoc = null)
    {
        /// <summary>ctx.enforcement || enforcementOf(ctx.perms).</summary>
        public string Mode => string.IsNullOrEmpty(Enforcement) ? PermissionRules.EnforcementOf(Perms, null) : Enforcement!;
    }
}
