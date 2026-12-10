/// The public half of QChat's link grammar.
///
/// `apps/mobile/lib/core/links/deep_link.dart` is the app half: it turns both
/// `qchat://…` and an https page into a route. The server repeats the https half
/// here for two reasons:
///
/// * a browser that does not hand the page to the app still shows what the link
///   opens, plus the download links, instead of a 404;
/// * the same page can offer the `qchat://` URL, which works even when the
///   domain is not verified for App Links.
///
/// `tests/deep-links.test.ts` pins both halves to the same shapes, so a new
/// destination is added once and fails loudly when the two drift.

/// The ids the app accepts. A link carrying a separator, a query or a path
/// traversal is refused rather than escaped into a route.
const idPattern = /^[A-Za-z0-9._@-]{1,128}$/;

export type DeepLinkKind =
  | "user"
  | "chat"
  | "miniapp"
  | "pay"
  | "moments"
  | "scan"
  | "settings"
  | "profile"
  | "friends"
  | "stickers"
  | "media";

export type DeepLinkTarget = {
  kind: DeepLinkKind;
  title: string;
  detail: string;
  /// The custom-scheme URL that opens the same screen in the app.
  scheme: string;
};

function segment(segments: string[], index: number): string | null {
  const value = segments[index];
  return value !== undefined && idPattern.test(value) ? value : null;
}

/// One path component, encoded so `@`, `.` and the rest of the id alphabet stay
/// safe inside `qchat://`.
function encode(value: string): string {
  return encodeURIComponent(value);
}

function scheme(path: string, query?: URLSearchParams): string {
  const suffix = query && [...query].length > 0 ? `?${query}` : "";
  return `qchat://${path}${suffix}`;
}

/// The link [segments] and [query] name, or null when they are not a QChat
/// destination. The shapes are the short ones people share: `/u/<id>`, never
/// `/users/<uuid>/profile`.
export function resolveDeepLink(
  segments: string[],
  query: URLSearchParams,
): DeepLinkTarget | null {
  if (segments.length === 0) return null;
  const head = segments[0].toLowerCase();
  const rest = segments.slice(1);

  switch (head) {
    case "u":
    case "user":
      return user(rest);
    case "chat":
    case "group":
    case "g":
      return chat(rest);
    case "miniapp":
    case "miniapps":
      return miniApp(rest, query);
    case "pay":
      return pay(rest);
    case "moments":
      return moments(query);
    case "scan":
      return {
        kind: "scan",
        title: "Quét mã QR",
        detail: "Mở QChat và quét mã QR bằng camera.",
        scheme: scheme("scan"),
      };
    case "settings":
      return settings(rest);
    case "profile":
      return {
        kind: "profile",
        title: "Hồ sơ của bạn",
        detail: "Mở hồ sơ cá nhân trong QChat.",
        scheme: scheme("profile"),
      };
    case "friends":
      return {
        kind: "friends",
        title: "Bạn bè",
        detail: "Mở danh sách bạn bè trong QChat.",
        scheme: scheme("friends"),
      };
    case "stickers":
      return stickers(rest);
    case "media":
      return media(rest);
    default:
      return null;
  }
}

function user(rest: string[]): DeepLinkTarget | null {
  const id = segment(rest, 0);
  if (id === null) return null;
  return {
    kind: "user",
    title: "Hồ sơ QChat",
    detail: `Mở hồ sơ ${id} trong QChat.`,
    scheme: scheme(`user/${encode(id)}`),
  };
}

function chat(rest: string[]): DeepLinkTarget | null {
  const id = segment(rest, 0);
  if (id === null) return null;
  return {
    kind: "chat",
    title: "Cuộc trò chuyện",
    detail: "Mở cuộc trò chuyện này trong QChat.",
    scheme: scheme(`chat/${encode(id)}`),
  };
}

function miniApp(rest: string[], query: URLSearchParams): DeepLinkTarget | null {
  const appId = segment(rest, 0);
  if (appId === null) return null;
  const channel = query.get("channel");
  const params = new URLSearchParams();
  if (channel !== null && idPattern.test(channel)) params.set("channel", channel);
  return {
    kind: "miniapp",
    title: "Mini App",
    detail: `Mở Mini App ${appId} trong QChat.`,
    scheme: scheme(`miniapp/${encode(appId)}`, params),
  };
}

function pay(rest: string[]): DeepLinkTarget | null {
  const id = segment(rest, 0);
  if (id === null) return null;
  return {
    kind: "pay",
    title: "Chuyển tiền",
    detail: `Mở QChat để chuyển tiền tới ${id}.`,
    scheme: scheme(`pay/${encode(id)}`),
  };
}

function moments(query: URLSearchParams): DeepLinkTarget {
  const author = query.get("authorId");
  const authorId = author !== null && idPattern.test(author) ? author : null;
  const params = new URLSearchParams();
  if (authorId !== null) params.set("authorId", authorId);
  return {
    kind: "moments",
    title: "Khoảnh khắc",
    detail:
      authorId === null
        ? "Xem khoảnh khắc trong QChat."
        : `Xem khoảnh khắc của ${authorId} trong QChat.`,
    scheme: scheme("moments", params),
  };
}

function settings(rest: string[]): DeepLinkTarget {
  const kind = segment(rest, 0);
  return {
    kind: "settings",
    title: "Cài đặt",
    detail:
      kind === null
        ? "Mở phần cài đặt trong QChat."
        : `Mở cài đặt ${kind} trong QChat.`,
    scheme: kind === null ? scheme("settings") : scheme(`settings/${encode(kind)}`),
  };
}

function stickers(rest: string[]): DeepLinkTarget {
  const id = segment(rest, 0);
  return {
    kind: "stickers",
    title: "Nhãn dán",
    detail:
      id === null
        ? "Mở kho nhãn dán trong QChat."
        : `Mở bộ nhãn dán ${id} trong QChat.`,
    scheme: id === null ? scheme("stickers") : scheme(`stickers/${encode(id)}`),
  };
}

function media(rest: string[]): DeepLinkTarget | null {
  const id = segment(rest, 0);
  if (id === null) return null;
  return {
    kind: "media",
    title: "Media",
    detail: `Mở media ${id} trong QChat.`,
    scheme: scheme(`media/${encode(id)}`),
  };
}
