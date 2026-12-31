// The completion export's names: year / month of the release in local time, "<system> - <version>", illegal characters, and what counts as a full folder path.
using System;
using VersionTracker.Domain.Exports;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Domain.Tests.Exports
{
    public sealed class ExportNamesTests
    {
        private static readonly TimeZoneInfo Plus2 = TimeZoneInfo.CreateCustomTimeZone("t+2", TimeSpan.FromHours(2), "t+2", "t+2");

        private static JsObject Doc(string number, string status = "released", string at = "2026-12-05T10:00:00.000Z", string product = "prd_a") => Js.Obj(("meta", Js.Obj(
            ("productId", Js.Obj(("value", product))), ("versionNumber", Js.Obj(("value", number))), ("status", Js.Obj(("value", status), ("at", at))))));

        private static JsObject Settings(string name) => Js.Obj(("products", Js.Obj(("list", new JsArray(new JsValue[] { Js.Obj(("id", "prd_a"), ("name", name)) })))));

        [Fact]
        public void TheFolderIsYearMonthSystemAndVersion() =>
            Assert.Equal(new ExportTarget("2026", "12", "גבייה - 4.0", "גבייה_4.0"), ExportNames.TargetOf(Doc("4.0"), Settings("גבייה"), Plus2));

        [Theory]
        [InlineData("2026-12-31T22:30:00.000Z", "2027", "01")]
        [InlineData("2026-12-31T21:30:00.000Z", "2026", "12")]
        public void TheMonthIsLocal(string at, string year, string month)
        {
            ExportTarget t = ExportNames.TargetOf(Doc("1", at: at), Settings("א"), Plus2)!;
            Assert.Equal((year, month), (t.Year, t.Month));
        }

        [Theory]
        [InlineData("א/ב: ג", "1.0", "א_ב_ ג - 1.0", "א_ב__ג_1.0")]
        [InlineData("א", "..\\..\\x", "א - .._.._x", "א_.._.._x")]
        [InlineData("א", "1.", "א - 1_", "א_1.")]
        public void IllegalCharactersAreReplaced(string system, string number, string folder, string file)
        {
            ExportTarget t = ExportNames.TargetOf(Doc(number), Settings(system), Plus2)!;
            Assert.Equal((folder, file), (t.Folder, t.FileBase));
        }

        [Fact]
        public void AnUnknownSystemIsNamedByItsId() => Assert.Equal("prd_x - 1", ExportNames.TargetOf(Doc("1", product: "prd_x"), Settings("א"), Plus2)!.Folder);

        [Fact]
        public void ABrokenVersionHasNoTarget() => Assert.Null(ExportNames.TargetOf(new JsObject(), null, Plus2));

        [Theory]
        [InlineData("cancelled", "2026-12-05T10:00:00.000Z")]
        [InlineData("active", "2026-12-05T10:00:00.000Z")]
        [InlineData("released", "yesterday")]
        public void OnlyAReleasedVersionWithATimeHasATarget(string status, string at) => Assert.Null(ExportNames.TargetOf(Doc("1", status, at), Settings("א"), Plus2));

        [Theory]
        [InlineData("M:\\exports", true)]
        [InlineData("C:/a b/ג", true)]
        [InlineData("\\\\server\\share\\x", true)]
        [InlineData("exports", false)]
        [InlineData("\\exports", false)]
        [InlineData("C:exports", false)]
        [InlineData("M:\\a\\..\\b", false)]
        [InlineData("M:\\a:stream", false)]
        [InlineData("M:\\a?", false)]
        [InlineData("\\\\?\\C:\\x", false)]
        [InlineData("\\\\.\\pipe\\x", false)]
        [InlineData("", false)]
        public void OnlyFullFolderPathsCount(string path, bool ok) => Assert.Equal(ok, ExportNames.IsFolderPath(path));
    }
}
