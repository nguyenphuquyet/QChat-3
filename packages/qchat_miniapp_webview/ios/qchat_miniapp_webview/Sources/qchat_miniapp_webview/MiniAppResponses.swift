import Foundation

/// Responses served to the View WebView.
///
/// Only the host page carries a Content-Security-Policy; it then governs every
/// subresource of the document. `style-src 'unsafe-inline'` is required because
/// WXSS and the P0/P1 components write `<style>` elements.
///
/// The script, image, font and media sources name the custom scheme instead of
/// `'self'`. A document served by a custom scheme has an opaque origin in
/// WebKit, so `'self'` would match nothing; the scheme is safe to allow because
/// the only registered handler serves the installed directory and the host
/// assets. ADR 018 records this deviation from the Android CSP.
enum MiniAppResponses {
    static let contentSecurityPolicy = [
        "default-src 'none'",
        "script-src qchat-app:",
        "style-src qchat-app: 'unsafe-inline'",
        "img-src qchat-app: data:",
        "font-src qchat-app:",
        "media-src qchat-app:",
        "connect-src 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
    ].joined(separator: "; ")

    /// The MIME types whose text is decoded with an explicit charset.
    private static let textMimes: Set<String> = [
        "text/html",
        "text/javascript",
        "text/css",
        "text/plain",
        "application/json",
        "image/svg+xml",
    ]

    /// One response for a `WKURLSchemeTask`.
    ///
    /// `Content-Type` is not optional here. WebKit takes a frame's MIME type
    /// from that header alone (`URLResponse.mimeType` is the parsed
    /// `Content-Type`), and an iOS response without a type is forced to
    /// `application/octet-stream`. WebKit then refuses to display the main
    /// document and interrupts the provisional navigation with
    /// `WebKitErrorDomain` 102 — the localized "Frame load interrupted" a device
    /// shows as `RUNTIME_CRASH`. The handler therefore always sets the header,
    /// and a text type also carries `charset=utf-8`: the header wins over the
    /// document's own `<meta charset>`, so an unlabelled page would be decoded
    /// as Latin-1.
    ///
    /// Android never had this trap because `WebResourceResponse` takes the MIME
    /// type as a constructor argument; on iOS it has to be a header.
    static func response(
        url: URL,
        status: Int,
        mime: String,
        length: Int,
        cacheable: Bool
    ) -> HTTPURLResponse? {
        let contentType = textMimes.contains(mime)
            ? mime + "; charset=utf-8"
            : mime
        var headers: [String: String] = [
            "Content-Type": contentType,
            "Content-Length": String(length),
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": cacheable
                ? "public, max-age=31536000, immutable"
                : "no-store",
        ]
        if mime == "text/html" {
            headers["Content-Security-Policy"] = contentSecurityPolicy
        }
        return HTTPURLResponse(
            url: url,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        )
    }
}
