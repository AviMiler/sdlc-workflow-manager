// The text-field pattern check runs .NET regex only where it agrees with JS RegExp and reports "uncertain" elsewhere; the release gate then counts the field as not complete (fail closed).
using VersionTracker.Domain.Json;
using VersionTracker.Domain.Rules;
using Xunit;

namespace VersionTracker.Domain.Tests.Rules
{
    public sealed class JsPatternTests
    {
        [Theory]
        [InlineData(@"^[A-Z]{3}-\d+$", "ABC-12", true)]
        [InlineData(@"^[A-Z]{3}-\d+$", "AB-12", false)]
        [InlineData(@"^v(?:\d+\.){2}\d+$", "v1.2.3", true)]
        [InlineData(@"\w+@\w+\.com", "a@b.com", true)]
        [InlineData(@"\u0041", "A", true)]
        public void SafePatternsGiveTheJsAnswer(string pattern, string text, bool expected) => Assert.Equal(expected, JsPattern.Matches(new JsString(pattern), text));

        [Fact]
        public void AFalsyPatternMatchesEverything()
        {
            Assert.True(JsPattern.Matches(null, "x"));
            Assert.True(JsPattern.Matches(new JsString(""), "x"));
        }

        [Theory]
        [InlineData(@"(?<name>a)")]
        [InlineData(@"\p{L}")]
        [InlineData(@"[]")]
        [InlineData(@"\k")]
        [InlineData(@"(?i)a")]
        [InlineData(@"a(")]
        public void ConstructsOutsideTheSubsetAreUncertain(string pattern) => Assert.Throws<UncertainRuleException>(() => JsPattern.Matches(new JsString(pattern), "a"));

        [Fact]
        public void TextsWhereDotAndDollarDifferAreUncertain()
        {
            Assert.Throws<UncertainRuleException>(() => JsPattern.Matches(new JsString("^a$"), "a\n"));
            Assert.Throws<UncertainRuleException>(() => JsPattern.Matches(new JsString("^a\\s$"), "a\u00a0"));
            Assert.Throws<UncertainRuleException>(() => JsPattern.Matches(new JsNumber(5), "5"));
        }

        [Fact]
        public void AnUncertainPatternMakesTheFieldIncompleteForTheGate()
        {
            var item = (JsObject)JsonReader.Parse("{\"id\":\"itm_a\",\"def\":{\"type\":\"text\",\"requirement\":\"block\",\"config\":{\"pattern\":\"(?<x>a)\"}},\"value\":{\"data\":{\"text\":\"a\"}}}");
            Assert.False(ItemCompletion.IsItemComplete(item));
            item = (JsObject)JsonReader.Parse("{\"id\":\"itm_a\",\"def\":{\"type\":\"text\",\"requirement\":\"block\",\"config\":{\"pattern\":\"^a$\"}},\"value\":{\"data\":{\"text\":\"a\"}}}");
            Assert.True(ItemCompletion.IsItemComplete(item));
        }
    }
}
