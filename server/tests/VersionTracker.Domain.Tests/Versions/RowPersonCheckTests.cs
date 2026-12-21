// Person cells of list rows (QA report P4): a person cell takes an active, visible user like a form person field; a user already chosen in the cell is kept.
using System.Linq;
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Versions;
using Xunit;

namespace VersionTracker.Domain.Tests.Versions
{
    public sealed class RowPersonCheckTests
    {
        private static JsObject User(string status, bool hidden = false) => Js.Obj(("name", "x"), ("nationalId", "000000018"), ("roles", new JsArray()), ("hidden", hidden), ("status", status));

        private static UserDirectory Users() => new UserDirectory(Js.Obj(("users", Js.Obj(
            ("act", User("active")), ("pend", User("pending")), ("hid", User("active", true)), ("prov", User("provisioned")), ("rej", User("rejected"))))));

        private static JsObject TableCfg() => Js.Obj(("columns", new JsArray(new JsValue[] { Js.Obj(("id", "p"), ("label", "אדם"), ("kind", "person")) })));

        private static int Problems(string type, string key, string user, string? chosen = null)
        {
            JsObject input = type == "list_table" ? Js.Obj(("cells", Js.Obj((key, user)))) : Js.Obj((key, user));
            JsValue? current = chosen is null ? null : type == "list_table" ? Js.Obj(("cells", Js.Obj((key, chosen)))) : Js.Obj((key, chosen));
            return RowPayload.EditsFor(type, type == "list_table" ? TableCfg() : null, input, current, Users()).Problems.Count;
        }

        [Theory]
        [InlineData("list_table", "p")]
        [InlineData("list_tasks", "assignee")]
        [InlineData("list_runbook", "performer")]
        [InlineData("list_risks", "owner")]
        public void PersonCellTakesOnlyActiveVisibleUsers(string type, string key)
        {
            Assert.Equal(0, Problems(type, key, "act"));
            foreach (string u in new[] { "pend", "hid", "prov", "rej" }) Assert.Equal(1, Problems(type, key, u));
            Assert.Equal(1, Problems(type, key, "nobody"));
        }

        [Theory]
        [InlineData("list_table", "p")]
        [InlineData("list_tasks", "assignee")]
        [InlineData("list_runbook", "performer")]
        [InlineData("list_risks", "owner")]
        public void AlreadyChosenUserIsKept(string type, string key)
        {
            foreach (string u in new[] { "pend", "hid", "prov", "rej" }) Assert.Equal(0, Problems(type, key, u, u));
        }
    }
}
