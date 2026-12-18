// The archive path's `new Date(at).getFullYear()`: the values .NET reads exactly like V8 (strict ISO forms, numbers, null, booleans) give the local year; V8's lenient forms are "uncertain" (null) so the archive rules fail closed.
using System;
using VersionTracker.Domain.Archiving;
using VersionTracker.Domain.Json;
using Xunit;

namespace VersionTracker.Domain.Tests.Json
{
    public sealed class JsDateTests
    {
        private static readonly TimeZoneInfo Plus2 = TimeZoneInfo.CreateCustomTimeZone("test+2", TimeSpan.FromHours(2), "test+2", "test+2");

        [Theory]
        [InlineData("2026-12-31T22:30:00.000Z", "2027")] // UTC late on Dec 31 is already next year at +2
        [InlineData("2026-12-31T21:59:59.999Z", "2026")]
        [InlineData("2026-12-31", "2026")] // date-only = UTC midnight
        [InlineData("2026-12-31T23:30", "2026")] // no offset = local wall time
        [InlineData("2026-12-31T23:30:00+05:00", "2026")]
        [InlineData("2026-01-01T00:30:00-03:00", "2026")]
        public void StrictIsoFormsGiveTheLocalYear(string at, string year) => Assert.Equal(year, JsDate.FullYearText(new JsString(at), Plus2));

        [Fact]
        public void NumbersNullAndBooleansFollowJs()
        {
            Assert.Equal("1970", JsDate.FullYearText(JsNull.Instance, Plus2));
            Assert.Equal("1970", JsDate.FullYearText(JsBoolean.True, Plus2));
            Assert.Equal("2027", JsDate.FullYearText(new JsNumber(1798754400000), Plus2)); // 2026-12-31T22:00Z = midnight at +2
            Assert.Equal("2026", JsDate.FullYearText(new JsNumber(1798750800000), Plus2)); // 2026-12-31T21:00Z
            Assert.Equal("NaN", JsDate.FullYearText(null, Plus2));
            Assert.Equal("NaN", JsDate.FullYearText(new JsNumber(double.NaN), Plus2));
            Assert.Equal("NaN", JsDate.FullYearText(new JsNumber(9e15), Plus2));
        }

        [Theory]
        [InlineData("2026-02-30")] // V8 rolls the day over
        [InlineData("2026-12-31T24:00")] // V8 reads 24:00 as next midnight
        [InlineData("2026-12-17 10:00:00")] // V8's legacy parser
        [InlineData("2026-12-17t10:00:00z")]
        [InlineData("Dec 17 2026")]
        [InlineData("")]
        public void LenientFormsAreUncertain(string at) => Assert.Null(JsDate.FullYearText(new JsString(at), Plus2));

        [Fact]
        public void AnUncertainYearGivesNoArchivePath()
        {
            JsObject doc = Js.Obj(("meta", Js.Obj(("status", Js.Obj(("value", "released"), ("at", "Dec 17 2026"))))));
            Assert.Null(ArchiveCopies.ArchivePathFor("a.json", doc, Plus2));
            doc = Js.Obj(("meta", Js.Obj(("status", Js.Obj(("value", "released"), ("at", "2026-06-01T10:00:00.000Z"))))));
            Assert.Equal("archive/2026/a.json", ArchiveCopies.ArchivePathFor("a.json", doc, Plus2));
            Assert.Equal("archive/NaN/a.json", ArchiveCopies.ArchivePathFor("a.json", Js.Obj(("meta", Js.Obj(("status", Js.Obj(("value", "released")))))), Plus2));
        }
    }
}
