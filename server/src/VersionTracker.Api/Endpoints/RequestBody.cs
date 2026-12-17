// A parsed JSON request body ({...} parsed with the JSON.parse-equivalent reader) and typed accessors that reject bad input with BadRequestException (HTTP 400).
using System;
using VersionTracker.Domain.Json;

namespace VersionTracker.Api.Endpoints
{
    /// <summary>The request is malformed (HTTP 400, error name 'BadRequestError').</summary>
    public sealed class BadRequestException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public BadRequestException(string message) : base(message) { }
    }

    /// <summary>The body of POST /api/&lt;method&gt;.</summary>
    public sealed class RequestBody
    {
        private readonly JsObject body;

        private RequestBody(JsObject body) { this.body = body; }

        /// <summary>Parses the body; an empty body is {}.</summary>
        public static RequestBody Parse(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return new RequestBody(new JsObject());
            JsValue v;
            try
            {
                v = JsonReader.Parse(text);
            }
            catch (JsonParseException e)
            {
                throw new BadRequestException("The request body is not valid JSON: " + e.Message);
            }
            return v is JsObject o ? new RequestBody(o) : throw new BadRequestException("The request body must be a JSON object");
        }

        /// <summary>True when the key is present (even as null).</summary>
        public bool Has(string key) => body.Has(key);

        /// <summary>A required non-empty string.</summary>
        public string RequiredString(string key)
        {
            JsValue? v = body.Get(key);
            return v is JsString s && s.Value.Length > 0 ? s.Value : throw new BadRequestException("'" + key + "' must be a non-empty string");
        }

        /// <summary>An optional string (absent or null = null).</summary>
        public string? OptionalString(string key)
        {
            JsValue? v = body.Get(key);
            if (v is null || v is JsNull) return null;
            return v is JsString s ? s.Value : throw new BadRequestException("'" + key + "' must be a string");
        }

        /// <summary>A required value of any JSON type.</summary>
        public JsValue Required(string key) => body.Get(key) ?? throw new BadRequestException("'" + key + "' is required");

        /// <summary>An optional value as sent (C# null = absent).</summary>
        public JsValue? Optional(string key) => body.Get(key);

        /// <summary>A required JSON object.</summary>
        public JsObject RequiredObject(string key) => body.Get(key) as JsObject ?? throw new BadRequestException("'" + key + "' must be an object");

        /// <summary>An optional JSON object (absent or null = null).</summary>
        public JsObject? OptionalObject(string key)
        {
            JsValue? v = body.Get(key);
            if (v is null || v is JsNull) return null;
            return v as JsObject ?? throw new BadRequestException("'" + key + "' must be an object");
        }
    }
}
