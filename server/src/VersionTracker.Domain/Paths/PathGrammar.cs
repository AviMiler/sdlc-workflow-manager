// Dirty-path grammar (port of parsePath in js/core/paths.js): "meta.status", "stage:<id>.def", "item:<id>.value.entries.<key>", map-element kinds (incl. `mcpTool:<tool>` of config/mcp-admin.json and `mcpRequest:<apr_id>` of an MCP request file), component library kinds.
using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace VersionTracker.Domain.Paths
{
    /// <summary>Thrown for an unknown or unsafe path (same messages as JS: "Unknown path: x", "Unsafe path key: x").</summary>
    public sealed class PathException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public PathException(string message) : base(message) { }
    }

    /// <summary>Parses dirty paths exactly like js/core/paths.js.</summary>
    public static class PathGrammar
    {
        private const RegexOptions Opt = RegexOptions.CultureInvariant;
        private static readonly Regex Meta = new Regex(@"^meta\.([A-Za-z0-9_]+)\z", Opt);
        private static readonly Regex Stage = new Regex(@"^stage:([a-z0-9_]+)(\.def|\.access)?\z", Opt);
        private static readonly Regex Item = new Regex(@"^item:([a-z0-9_]+)(?:(\.def)|(\.value)|(\.access)|\.value\.entries\.([A-Za-z0-9_-]+))?\z", Opt);
        private static readonly Regex Screen = new Regex(@"^screen:(scr_[a-z0-9]{8})\z", Opt);
        private static readonly Regex Component = new Regex(@"^component:(cmp_[a-z0-9]{8})\z", Opt);
        private static readonly Regex CmpRecord = new Regex(@"^cmp:(cmp_[a-z0-9]{8})\.rec:(rec_[a-z0-9]{8})\z", Opt);
        private static readonly Regex CmpField = new Regex(@"^cmp:(cmp_[a-z0-9]{8})\.field:(fld_[a-z0-9]{8})(?:\.entries\.(row_[a-z0-9]{8}))?\z", Opt);
        private static readonly Regex Block = new Regex(@"^block:(blk_[a-z0-9]{8})\z", Opt);
        private static readonly Regex SideList = new Regex(@"^sidelist:(lst_[a-z0-9]{8})(?:\.entries\.(row_[a-z0-9]{8}))?\z", Opt);
        // JS "." matches anything but line terminators
        private static readonly Regex MapKind = new Regex(@"^(team|manager|owner|lead|membership|positionRole|mcpTool|mcpRequest):([^\n\r\u2028\u2029]+)\z", Opt);
        private static readonly Regex User = new Regex(@"^user:([a-z0-9_]+)\z", Opt);

        private static readonly string[] Reserved = { "__proto__", "constructor", "prototype" };

        /// <summary>Map-element kinds: document key.</summary>
        public static readonly IReadOnlyDictionary<string, string> MapNames = new Dictionary<string, string>
        {
            ["team"] = "team", ["manager"] = "managers", ["owner"] = "owners", ["lead"] = "leads", ["membership"] = "memberships", ["positionRole"] = "positionRoles",
            ["mcpTool"] = "tools", ["mcpRequest"] = "requests"
        };

        private static readonly Dictionary<string, Regex> MapKeys = new Dictionary<string, Regex>
        {
            ["team"] = new Regex(@"^[a-z][a-z0-9_]*:[a-z0-9_]+\z", Opt),
            ["manager"] = new Regex(@"^[a-z0-9_]+\z", Opt),
            ["owner"] = new Regex(@"^[a-z0-9_]+:[a-z0-9_]+\z", Opt),
            ["lead"] = new Regex(@"^[a-z0-9_]+:[a-z0-9_]+\z", Opt),
            ["membership"] = new Regex(@"^[a-z0-9_]+:[a-z0-9_]+\z", Opt),
            ["positionRole"] = new Regex(@"^[a-z][a-z0-9_]*\z", Opt),
            ["mcpTool"] = new Regex(@"^[a-z][a-z0-9_]*\z", Opt),
            ["mcpRequest"] = new Regex(@"^apr_[a-z0-9]{8}\z", Opt)
        };

        /// <summary>Parses a dirty path. Throws <see cref="PathException"/> on an unknown path or a reserved key segment.</summary>
        public static ParsedPath Parse(string path)
        {
            Match m;
            if ((m = Meta.Match(path)).Success) return new ParsedPath { Kind = "meta", Field = Safe(path, m.Groups[1].Value) };
            if (path == "rules") return new ParsedPath { Kind = "rules" };
            if (path == "riskRule") return new ParsedPath { Kind = "riskRule" };
            if (path == "def") return new ParsedPath { Kind = "templateDef" };
            if (path == "products" || path == "tags" || path == "roles" || path == "positions" || path == "versionManagerGrants" || path == "statuses") return new ParsedPath { Kind = "list", Name = path };
            if (path == "archiveAfterDays" || path == "refreshSeconds" || path == "exportFolder" || path == "backupFolder" || path == "enforcement") return new ParsedPath { Kind = "scalar", Name = path };
            if ((m = Stage.Match(path)).Success)
            {
                string id = Safe(path, m.Groups[1].Value);
                if (m.Groups[2].Success) return new ParsedPath { Kind = m.Groups[2].Value == ".def" ? "stageDef" : "stageAccess", StageId = id };
                return new ParsedPath { Kind = "stage", StageId = id, Whole = true };
            }
            if ((m = Item.Match(path)).Success)
            {
                string id = Safe(path, m.Groups[1].Value);
                if (m.Groups[2].Success) return new ParsedPath { Kind = "itemDef", ItemId = id };
                if (m.Groups[3].Success) return new ParsedPath { Kind = "itemValue", ItemId = id };
                if (m.Groups[4].Success) return new ParsedPath { Kind = "itemAccess", ItemId = id };
                if (m.Groups[5].Success) return new ParsedPath { Kind = "entry", ItemId = id, Key = Safe(path, m.Groups[5].Value) };
                return new ParsedPath { Kind = "item", ItemId = id, Whole = true };
            }
            if ((m = Screen.Match(path)).Success) return new ParsedPath { Kind = "screen", ScreenId = m.Groups[1].Value };
            if ((m = Component.Match(path)).Success) return new ParsedPath { Kind = "component", Map = "components", Key = m.Groups[1].Value };
            if ((m = CmpRecord.Match(path)).Success) return new ParsedPath { Kind = "cmpRecord", ComponentId = m.Groups[1].Value, RecordId = m.Groups[2].Value };
            if ((m = CmpField.Match(path)).Success)
            {
                return m.Groups[3].Success
                    ? new ParsedPath { Kind = "cmpFieldEntry", ComponentId = m.Groups[1].Value, FieldId = m.Groups[2].Value, Key = m.Groups[3].Value }
                    : new ParsedPath { Kind = "cmpField", ComponentId = m.Groups[1].Value, FieldId = m.Groups[2].Value };
            }
            if ((m = Block.Match(path)).Success) return new ParsedPath { Kind = "block", Map = "blocks", Key = m.Groups[1].Value };
            if ((m = SideList.Match(path)).Success)
            {
                return m.Groups[2].Success
                    ? new ParsedPath { Kind = "sideEntry", ListId = m.Groups[1].Value, Key = m.Groups[2].Value }
                    : new ParsedPath { Kind = "sideList", ListId = m.Groups[1].Value };
            }
            Match mk = MapKind.Match(path);
            if (mk.Success && MapKeys[mk.Groups[1].Value].IsMatch(mk.Groups[2].Value))
            {
                foreach (string part in mk.Groups[2].Value.Split(':')) Safe(path, part);
                return new ParsedPath { Kind = mk.Groups[1].Value, Map = MapNames[mk.Groups[1].Value], Key = mk.Groups[2].Value };
            }
            if ((m = User.Match(path)).Success) return new ParsedPath { Kind = "user", UserId = Safe(path, m.Groups[1].Value), Whole = true };
            throw new PathException("Unknown path: " + path);
        }

        private static string Safe(string path, string key)
        {
            if (Array.IndexOf(Reserved, key) != -1) throw new PathException("Unsafe path key: " + path);
            return key;
        }
    }
}
