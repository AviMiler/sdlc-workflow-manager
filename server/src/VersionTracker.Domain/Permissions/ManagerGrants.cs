// Version-manager grants (port of js/model/managerGrants.js): the global setting settings.versionManagerGrants, the seven version objects it may hold, reading it fail-closed, and validating a list before it is saved.
using System.Collections.Generic;
using System.Linq;
using VersionTracker.Domain.Json;

namespace VersionTracker.Domain.Permissions
{
    /// <summary>settings.versionManagerGrants rules.</summary>
    public static class ManagerGrants
    {
        /// <summary>The only objects a version manager can be granted, in this order.</summary>
        public static readonly string[] Allowed =
        {
            "version.meta.edit", "version.structure.edit", "version.rules.edit", "version.screens.edit", "version.status.set", "version.release", "version.gate.override"
        };

        /// <summary>grantsOf: the granted allowed ids (ALLOWED order); only an element {list:[...]} counts, anything else is nothing.</summary>
        public static List<string> GrantsOf(JsValue? settings)
        {
            JsValue? raw = settings is JsObject s ? s.Get("versionManagerGrants") : null;
            IReadOnlyList<JsValue> list = raw is JsObject r && r.Get("list") is JsArray l ? l.Items : new JsValue[0];
            return Allowed.Where(id => JsProps.Includes(list, new JsString(id))).ToList();
        }

        /// <summary>isGranted: the object is granted to the managers of the versions they manage.</summary>
        public static bool IsGranted(JsValue? settings, JsValue? objectId) => JsProps.Includes(GrantsOf(settings), objectId);

        /// <summary>validate: ok only for an array of unique allowed ids; invalid = the entries that are not allowed.</summary>
        public static (bool Ok, JsArray Invalid) Validate(JsValue? list)
        {
            if (list is not JsArray a) return (false, new JsArray());
            var invalid = new JsArray(a.Items.Where(id => !JsProps.Includes(Allowed, id)));
            bool repeated = a.Items.Select((id, i) => a.Items.FindIndex(x => Js.StrictEquals(x, id)) != i).Any(x => x);
            return (invalid.Count == 0 && !repeated, invalid);
        }

        /// <summary>content: {list} with the allowed ids only, in ALLOWED order.</summary>
        public static JsObject Content(JsValue? ids) =>
            Js.Obj(("list", Js.StringArray(Allowed.Where(id => ids is JsArray a && JsProps.Includes(a.Items, new JsString(id))))));
    }
}
