// Maps exceptions to HTTP status + {error:{name, message[, verdict]}} (owner answer Q3-A): 400 BadRequestError, 401 UnauthenticatedError, 403 ForbiddenError, 404 NotFoundError, 500 otherwise (name = the JS error name: TypeError or Error).
using System;
using VersionTracker.Application.Authorization;
using VersionTracker.Application.Exports;
using VersionTracker.Application.Identity;
using VersionTracker.Application.Storage;
using VersionTracker.Domain.Json;

namespace VersionTracker.Api.Endpoints
{
    /// <summary>An error response: status and body.</summary>
    public sealed record ApiError(int Status, JsObject Body)
    {
        /// <summary>{error:{name, message, verdict?}}.</summary>
        public static JsObject Envelope(string name, string message, JsValue? verdict = null) =>
            Js.Obj(("error", Js.Obj(("name", name), ("message", message), ("verdict", verdict))));

        /// <summary>The response for an exception thrown by a method.</summary>
        public static ApiError From(Exception e) => e switch
        {
            BadRequestException _ => new ApiError(400, Envelope("BadRequestError", e.Message)),
            InvalidDocumentPathException _ => new ApiError(400, Envelope("BadRequestError", e.Message)),
            ExportContentException _ => new ApiError(400, Envelope("BadRequestError", e.Message)),
            UnauthenticatedException _ => new ApiError(401, Envelope("UnauthenticatedError", e.Message)),
            ForbiddenException f => new ApiError(403, Envelope("ForbiddenError", f.Message, f.Verdict.ToJs())),
            DocumentNotFoundException _ => new ApiError(404, Envelope("NotFoundError", e.Message)),
            JsTypeError _ => new ApiError(500, Envelope("TypeError", e.Message)),
            _ => new ApiError(500, Envelope("Error", e.Message))
        };
    }
}
