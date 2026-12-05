"use strict";
var QChatView = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/browser.ts
  var browser_exports = {};

  // ../miniapp-contracts/src/version.ts
  var BRIDGE_VERSION = 1;
  var MAX_BRIDGE_MESSAGE_BYTES = 1024 * 1024;

  // ../miniapp-contracts/src/errors.ts
  var ERROR_CODES = {
    BRIDGE_INVALID_MESSAGE: { retryable: false, message: "The bridge message is malformed." },
    BRIDGE_UNKNOWN_METHOD: { retryable: false, message: "The bridge method is not allowlisted." },
    BRIDGE_ORIGIN_REJECTED: { retryable: false, message: "The message did not come from the app origin." },
    BRIDGE_PAGE_MISMATCH: { retryable: false, message: "The message is bound to another app, session or page." },
    BRIDGE_TIMEOUT: { retryable: true, message: "The request timed out." },
    BRIDGE_CANCELLED: { retryable: false, message: "The request was cancelled." },
    BRIDGE_PAGE_CLOSED: { retryable: false, message: "The page is closed." },
    BRIDGE_TOO_LARGE: { retryable: false, message: "The bridge message is too large." },
    API_UNSUPPORTED: { retryable: false, message: "This API is not supported by this runtime." },
    API_PERMISSION_DENIED: { retryable: false, message: "The Mini App has not been granted this permission." },
    API_INVALID_ARGUMENT: { retryable: false, message: "An API argument is invalid." },
    API_FAILED: { retryable: true, message: "The API call failed." },
    API_CANCELLED: { retryable: false, message: "The API call was cancelled." },
    NAVIGATION_INVALID_ROUTE: { retryable: false, message: "The route is not declared by the package." },
    NAVIGATION_STACK_LIMIT: { retryable: false, message: "The page stack limit was reached." },
    NAVIGATION_NO_TAB_BAR: { retryable: false, message: "The package has no tab bar." },
    STORAGE_KEY_INVALID: { retryable: false, message: "The storage key is invalid." },
    STORAGE_QUOTA_EXCEEDED: { retryable: false, message: "The Mini App storage quota is exhausted." },
    STORAGE_CORRUPT: { retryable: false, message: "The stored value cannot be decoded." },
    NETWORK_DOMAIN_REJECTED: { retryable: false, message: "The host is not on the Mini App domain allowlist." },
    NETWORK_HTTPS_REQUIRED: { retryable: false, message: "Only HTTPS requests are allowed." },
    NETWORK_TIMEOUT: { retryable: true, message: "The network request timed out." },
    NETWORK_RESPONSE_TOO_LARGE: { retryable: false, message: "The response exceeds the size limit." },
    THEME_INVALID_VALUE: { retryable: false, message: "qxColorScheme must be light, dark or auto." },
    THEME_EVENT_FORBIDDEN: { retryable: false, message: "A fixed-theme page must not receive a host theme event." },
    MANIFEST_INVALID: { retryable: false, message: "The package manifest is invalid." },
    MANIFEST_VERSION_UNSUPPORTED: { retryable: false, message: "The package format version is not supported." },
    PACKAGE_SIGNATURE_INVALID: { retryable: false, message: "The package signature is not valid." },
    PACKAGE_HASH_MISMATCH: { retryable: false, message: "A package file does not match its hash." },
    PACKAGE_UNSAFE_PATH: { retryable: false, message: "The package contains an unsafe path." },
    PACKAGE_TOO_LARGE: { retryable: false, message: "The package exceeds the size limit." },
    PACKAGE_FORMAT_UNSUPPORTED: { retryable: false, message: "The package format is not supported." },
    PACKAGE_REVOKED: { retryable: false, message: "This version has been revoked." },
    PACKAGE_DOWNGRADE_BLOCKED: { retryable: false, message: "This downgrade is not allowed." },
    PACKAGE_INSTALL_FAILED: { retryable: true, message: "The package could not be installed." },
    MINIAPP_WEBVIEW_UNSUPPORTED: { retryable: false, message: "The system WebView does not provide the required feature." },
    RUNTIME_CRASH: { retryable: true, message: "The Mini App runtime stopped unexpectedly." },
    RUNTIME_SCRIPT_ERROR: { retryable: false, message: "The Mini App script threw an error." },
    WXML_PARSE_ERROR: { retryable: false, message: "The WXML document is malformed." },
    WXML_INVALID_TAG: { retryable: false, message: "The WXML tag name is invalid." },
    WXML_INVALID_ATTRIBUTE: { retryable: false, message: "The WXML attribute is invalid." },
    WXML_UNCLOSED_TAG: { retryable: false, message: "A WXML element is not closed." },
    WXML_UNEXPECTED_CLOSE_TAG: { retryable: false, message: "A WXML close tag does not match the open element." },
    WXML_UNTERMINATED_COMMENT: { retryable: false, message: "A WXML comment is not terminated." },
    WXML_INVALID_DIRECTIVE: { retryable: false, message: "A WXML directive is misplaced or duplicated." },
    WXML_INVALID_EVENT: { retryable: false, message: "The WXML event binding is invalid." },
    WXML_INVALID_EXPRESSION: { retryable: false, message: "The WXML data expression is invalid." },
    WXML_UNKNOWN_COMPONENT: { retryable: false, message: "The WXML component is not in the component registry." },
    WXML_RENDER_WARNING: { retryable: false, message: "A WXML value could not be rendered as declared." },
    WXSS_PARSE_ERROR: { retryable: false, message: "The WXSS stylesheet is malformed." },
    WXSS_UNSUPPORTED_FEATURE: { retryable: false, message: "This WXSS feature is not supported." },
    COMPILER_UNSUPPORTED_SYNTAX: { retryable: false, message: "The build tool does not support this syntax." },
    COMPILER_UNSUPPORTED_DIRECTIVE: { retryable: false, message: "The build tool does not support this WXML directive." },
    COMPILER_UNSUPPORTED_CONFIG: { retryable: false, message: "The build tool does not support this configuration key." },
    COMPILER_DIAGNOSTIC: { retryable: false, message: "The build failed with a diagnostic." },
    WXS_UNSUPPORTED: { retryable: false, message: "WXS is not implemented in this runtime version." },
    WXS_PARSE_ERROR: { retryable: false, message: "The WXS module is malformed." },
    WXS_UNSUPPORTED_FEATURE: { retryable: false, message: "This WXS feature is not supported." },
    WXS_RUNTIME_ERROR: { retryable: false, message: "The WXS module threw an error." },
    WXS_LIMIT_EXCEEDED: { retryable: false, message: "The WXS module exceeded a runtime limit." },
    WXS_UNSAFE_ACCESS: { retryable: false, message: "The WXS module tried to reach a forbidden property." },
    COMPONENT_UNSUPPORTED: { retryable: false, message: "This component is not implemented in this runtime version." }
  };
  function isErrorCode(value) {
    return typeof value === "string" && Object.prototype.hasOwnProperty.call(ERROR_CODES, value);
  }
  function miniAppError(code, message, details) {
    const error = { code, message: message != null ? message : ERROR_CODES[code].message };
    if (details) error.details = details;
    return error;
  }

  // ../miniapp-contracts/src/validate.ts
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function isNonEmptyString(value, max = 4096) {
    return typeof value === "string" && value.length > 0 && value.length <= max;
  }
  function hasOnlyKeys(value, allowed) {
    return Object.keys(value).every((key) => allowed.includes(key));
  }
  function utf8Length(value) {
    let bytes = 0;
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      if (code < 128) {
        bytes += 1;
      } else if (code < 2048) {
        bytes += 2;
      } else if (code >= 55296 && code <= 56319) {
        const next = index + 1 < value.length ? value.charCodeAt(index + 1) : 0;
        if (next >= 56320 && next <= 57343) {
          bytes += 4;
          index += 1;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  // ../miniapp-contracts/src/bridge.ts
  var BASE_KEYS = ["v", "kind", "appId", "sessionId", "pageId"];
  var METHOD = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/;
  var EVENT = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$/;
  var ID = /^[A-Za-z0-9_-]{1,64}$/;
  function fail(code, message) {
    return { ok: false, error: miniAppError(code, message) };
  }
  function bindingMatches(value, binding) {
    if (!binding) return true;
    return value.appId === binding.appId && value.sessionId === binding.sessionId && value.pageId === binding.pageId;
  }
  function parseBridgeMessage(value, binding, maxBytes = MAX_BRIDGE_MESSAGE_BYTES) {
    var _a, _b;
    if (!isRecord(value)) return fail("BRIDGE_INVALID_MESSAGE", "A message must be an object.");
    if (value.v !== BRIDGE_VERSION) return fail("BRIDGE_INVALID_MESSAGE", "Unsupported bridge version.");
    if (!isNonEmptyString(value.appId, 128) || !isNonEmptyString(value.sessionId, 128) || !isNonEmptyString(value.pageId, 128)) {
      return fail("BRIDGE_INVALID_MESSAGE", "appId, sessionId and pageId are required.");
    }
    if (!bindingMatches(value, binding)) return fail("BRIDGE_PAGE_MISMATCH");
    const kind = value.kind;
    if (kind === "request") {
      if (!hasOnlyKeys(value, [...BASE_KEYS, "id", "method", "params"])) {
        return fail("BRIDGE_INVALID_MESSAGE", "Unexpected request key.");
      }
      if (!isNonEmptyString(value.id, 64) || !ID.test(value.id)) return fail("BRIDGE_INVALID_MESSAGE", "Invalid request id.");
      if (typeof value.method !== "string" || !METHOD.test(value.method)) {
        return fail("BRIDGE_INVALID_MESSAGE", "Invalid method name.");
      }
      if (value.params !== void 0 && !isRecord(value.params)) {
        return fail("BRIDGE_INVALID_MESSAGE", "params must be an object.");
      }
      const message = {
        v: BRIDGE_VERSION,
        kind,
        appId: value.appId,
        sessionId: value.sessionId,
        pageId: value.pageId,
        id: value.id,
        method: value.method,
        params: (_a = value.params) != null ? _a : {}
      };
      return checkSize(message, maxBytes);
    }
    if (kind === "response") {
      if (!hasOnlyKeys(value, [...BASE_KEYS, "id", "ok", "result", "error"])) {
        return fail("BRIDGE_INVALID_MESSAGE", "Unexpected response key.");
      }
      if (!isNonEmptyString(value.id, 64) || !ID.test(value.id)) return fail("BRIDGE_INVALID_MESSAGE", "Invalid request id.");
      if (typeof value.ok !== "boolean") return fail("BRIDGE_INVALID_MESSAGE", "ok must be a boolean.");
      if (value.ok && value.error !== void 0) return fail("BRIDGE_INVALID_MESSAGE", "A successful response cannot carry an error.");
      if (!value.ok) {
        if (!isRecord(value.error)) return fail("BRIDGE_INVALID_MESSAGE", "A failed response needs an error.");
        if (!isErrorCode(value.error.code)) return fail("BRIDGE_INVALID_MESSAGE", "Unknown error code.");
        if (!isNonEmptyString(value.error.message, 2048)) return fail("BRIDGE_INVALID_MESSAGE", "Invalid error message.");
        if (value.error.details !== void 0 && !isRecord(value.error.details)) {
          return fail("BRIDGE_INVALID_MESSAGE", "error.details must be an object.");
        }
      }
      const message = {
        v: BRIDGE_VERSION,
        kind,
        appId: value.appId,
        sessionId: value.sessionId,
        pageId: value.pageId,
        id: value.id,
        ok: value.ok,
        result: value.result,
        error: value.error
      };
      return checkSize(message, maxBytes);
    }
    if (kind === "event") {
      if (!hasOnlyKeys(value, [...BASE_KEYS, "event", "payload"])) {
        return fail("BRIDGE_INVALID_MESSAGE", "Unexpected event key.");
      }
      if (typeof value.event !== "string" || !EVENT.test(value.event) || value.event.length > 64) {
        return fail("BRIDGE_INVALID_MESSAGE", "Invalid event name.");
      }
      if (value.payload !== void 0 && !isRecord(value.payload)) {
        return fail("BRIDGE_INVALID_MESSAGE", "payload must be an object.");
      }
      const message = {
        v: BRIDGE_VERSION,
        kind,
        appId: value.appId,
        sessionId: value.sessionId,
        pageId: value.pageId,
        event: value.event,
        payload: (_b = value.payload) != null ? _b : {}
      };
      return checkSize(message, maxBytes);
    }
    if (kind === "cancel") {
      if (!hasOnlyKeys(value, [...BASE_KEYS, "id"])) {
        return fail("BRIDGE_INVALID_MESSAGE", "Unexpected cancel key.");
      }
      if (!isNonEmptyString(value.id, 64) || !ID.test(value.id)) return fail("BRIDGE_INVALID_MESSAGE", "Invalid request id.");
      const message = {
        v: BRIDGE_VERSION,
        kind,
        appId: value.appId,
        sessionId: value.sessionId,
        pageId: value.pageId,
        id: value.id
      };
      return checkSize(message, maxBytes);
    }
    return fail("BRIDGE_INVALID_MESSAGE", "Unknown message kind.");
  }
  function checkSize(message, maxBytes) {
    if (utf8Length(JSON.stringify(message)) > maxBytes) return fail("BRIDGE_TOO_LARGE");
    return { ok: true, message };
  }

  // ../miniapp-contracts/src/theme.ts
  function isResolvedTheme(value) {
    return value === "light" || value === "dark";
  }

  // ../miniapp-contracts/src/renderer.ts
  var MAX_PAGE_CSS_CHARS = 512 * 1024;
  var VIEW_RENDER_EVENT = "view.render";
  var VIEW_THEME_EVENT = "view.theme";
  var VIEW_DESTROY_EVENT = "view.destroy";
  var VIEW_INPUT_EVENT = "view.event";
  var VIEW_READY_EVENT = "view.ready";
  var VIEW_ERROR_EVENT = "view.error";
  var VIEW_CHROME_EVENT = "view.chrome";
  var VIEW_COMMAND_EVENT = "view.command";
  var VIEW_COMMAND_REPLY_HANDLER = "__qchatViewCommand";
  var PAGE_META_EVENT_HANDLER = "__qchatPageMeta";
  var NAVIGATOR_EVENT_HANDLER = "__qchatNavigator";
  var TAB_BAR_EVENT_HANDLER = "__qchatTabBar";
  var VIEW_COMMAND_TAGS = [
    "canvas",
    "camera",
    "font",
    "map",
    "navigator",
    "overlay",
    "page",
    "query",
    "system",
    "text"
  ];
  var MAX_VIEW_COMMAND_BYTES = 512 * 1024;
  var COMMAND_ID = /^c[0-9]{1,9}$/;
  var COMMAND_NAME = /^[a-zA-Z][a-zA-Z0-9]{0,31}$/;
  function jsonBytes(value) {
    try {
      const text = JSON.stringify(value);
      return text === void 0 ? 0 : utf8Length(text);
    } catch (e) {
      return Number.POSITIVE_INFINITY;
    }
  }
  function validateViewCommand(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const command = value;
    if (typeof command.commandId !== "string" || !COMMAND_ID.test(command.commandId)) return false;
    if (!VIEW_COMMAND_TAGS.includes(command.tag)) return false;
    if (typeof command.target !== "string" || command.target.length > 128) return false;
    if (/[\u0000-\u001f\u007f]/.test(command.target)) return false;
    if (typeof command.command !== "string" || !COMMAND_NAME.test(command.command)) return false;
    if (typeof command.params !== "object" || command.params === null || Array.isArray(command.params)) return false;
    return jsonBytes(command.params) <= MAX_VIEW_COMMAND_BYTES;
  }
  function validateViewCommandReply(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const reply = value;
    if (typeof reply.commandId !== "string" || !COMMAND_ID.test(reply.commandId)) return false;
    if (typeof reply.ok !== "boolean") return false;
    if (reply.result !== void 0) {
      if (typeof reply.result !== "object" || reply.result === null || Array.isArray(reply.result)) return false;
      if (jsonBytes(reply.result) > MAX_VIEW_COMMAND_BYTES) return false;
    }
    if (reply.error !== void 0) {
      if (typeof reply.error !== "object" || reply.error === null || Array.isArray(reply.error)) return false;
      const error = reply.error;
      if (typeof error.code !== "string" || error.code.length === 0 || error.code.length > 64) return false;
      if (typeof error.message !== "string" || error.message.length > 2048) return false;
    }
    return true;
  }
  var PAGE_META_KEYS = [
    "backgroundColor",
    "backgroundTextStyle",
    "navigationBarBackgroundColor",
    "navigationBarTitleText",
    "navigationBarTextStyle",
    "navigationStyle",
    "pageStyle",
    "rootFontSize"
  ];
  var HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  var ROOT_FONT_SIZE = /^[0-9]{1,4}(?:\.[0-9]{1,2})?(?:px|rpx|em|rem|%)$/;
  function validatePageMeta(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const meta = value;
    if (!hasOnlyKeys(meta, PAGE_META_KEYS)) return false;
    if (meta.backgroundColor !== void 0 && (typeof meta.backgroundColor !== "string" || !HEX_COLOR.test(meta.backgroundColor))) return false;
    if (meta.navigationBarBackgroundColor !== void 0) {
      if (typeof meta.navigationBarBackgroundColor !== "string" || !HEX_COLOR.test(meta.navigationBarBackgroundColor)) return false;
    }
    if (meta.backgroundTextStyle !== void 0 && meta.backgroundTextStyle !== "dark" && meta.backgroundTextStyle !== "light") return false;
    if (meta.navigationBarTextStyle !== void 0 && meta.navigationBarTextStyle !== "black" && meta.navigationBarTextStyle !== "white") return false;
    if (meta.navigationStyle !== void 0 && meta.navigationStyle !== "default" && meta.navigationStyle !== "custom") return false;
    if (meta.navigationBarTitleText !== void 0) {
      if (typeof meta.navigationBarTitleText !== "string" || meta.navigationBarTitleText.length > 256) return false;
      if (/[\u0000-\u001f\u007f]/.test(meta.navigationBarTitleText)) return false;
    }
    if (meta.pageStyle !== void 0) {
      if (typeof meta.pageStyle !== "string" || meta.pageStyle.length > 4096) return false;
      if (/[\u0000-\u001f\u007f]/.test(meta.pageStyle)) return false;
    }
    if (meta.rootFontSize !== void 0 && (typeof meta.rootFontSize !== "string" || !ROOT_FONT_SIZE.test(meta.rootFontSize))) return false;
    return true;
  }
  var CHROME_KEYS = ["navigation", "tabBar", "background", "pullDown"];
  var BACKGROUND_KEYS = ["color", "top", "bottom", "textStyle"];
  var PULL_DOWN_KEYS = ["enabled", "backgroundColor", "textStyle"];
  var NAVIGATION_KEYS = ["visible", "title", "backgroundColor", "frontColor", "loading", "back", "home", "homeRoute"];
  var TAB_BAR_KEYS = [
    "visible",
    "selected",
    "color",
    "selectedColor",
    "backgroundColor",
    "borderStyle",
    "position",
    "items"
  ];
  var TAB_BAR_ITEM_KEYS = ["pagePath", "text", "iconPath", "selectedIconPath", "badge", "redDot"];
  var CHROME_HEX_COLOR = /^#(?:[0-9a-fA-F]{6})$/;
  var PACKAGE_ASSET_PATH = /^[A-Za-z0-9_][A-Za-z0-9_./~-]*$/;
  var PAGE_ROUTE = /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/;
  function isPackageAssetPath(value) {
    if (typeof value !== "string" || value.length === 0 || value.length > 512) return false;
    if (/[\u0000-\u001f\u007f]/.test(value)) return false;
    if (value.includes("..")) return false;
    return PACKAGE_ASSET_PATH.test(value);
  }
  function isPlainRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function validTabBarItem(value) {
    if (!isPlainRecord(value)) return false;
    if (!hasOnlyKeys(value, TAB_BAR_ITEM_KEYS)) return false;
    if (typeof value.pagePath !== "string" || value.pagePath.length === 0 || value.pagePath.length > 256) return false;
    if (!PAGE_ROUTE.test(value.pagePath) || value.pagePath.includes("..")) return false;
    if (typeof value.text !== "string" || value.text.length > 128) return false;
    if (/[\u0000-\u001f\u007f]/.test(value.text)) return false;
    if (value.iconPath !== "" && !isPackageAssetPath(value.iconPath)) return false;
    if (value.selectedIconPath !== "" && !isPackageAssetPath(value.selectedIconPath)) return false;
    if (value.badge !== null) {
      if (typeof value.badge !== "string" || value.badge.length === 0 || value.badge.length > 4) return false;
      if (/[\u0000-\u001f\u007f]/.test(value.badge)) return false;
    }
    if (typeof value.redDot !== "boolean") return false;
    return !(value.badge !== null && value.redDot);
  }
  function validTabBar(value) {
    if (!isPlainRecord(value)) return false;
    if (!hasOnlyKeys(value, TAB_BAR_KEYS)) return false;
    if (typeof value.visible !== "boolean") return false;
    if (!Array.isArray(value.items) || value.items.length === 0 || value.items.length > 16) return false;
    if (!value.items.every(validTabBarItem)) return false;
    if (typeof value.selected !== "number" || !Number.isSafeInteger(value.selected) || value.selected < 0 || value.selected >= value.items.length) {
      return false;
    }
    for (const name of ["color", "selectedColor", "backgroundColor"]) {
      if (typeof value[name] !== "string" || !CHROME_HEX_COLOR.test(value[name])) return false;
    }
    if (value.borderStyle !== "black" && value.borderStyle !== "white") return false;
    if (value.position !== "bottom" && value.position !== "top") return false;
    return true;
  }
  function validBackground(value) {
    if (!isPlainRecord(value)) return false;
    if (!hasOnlyKeys(value, BACKGROUND_KEYS)) return false;
    if (typeof value.color !== "string" || !CHROME_HEX_COLOR.test(value.color)) return false;
    for (const name of ["top", "bottom"]) {
      if (value[name] !== null && (typeof value[name] !== "string" || !CHROME_HEX_COLOR.test(value[name]))) return false;
    }
    if (value.textStyle !== "dark" && value.textStyle !== "light") return false;
    return true;
  }
  function validPullDown(value) {
    if (!isPlainRecord(value)) return false;
    if (!hasOnlyKeys(value, PULL_DOWN_KEYS)) return false;
    if (typeof value.enabled !== "boolean") return false;
    if (typeof value.backgroundColor !== "string" || !CHROME_HEX_COLOR.test(value.backgroundColor)) return false;
    return value.textStyle === "dark" || value.textStyle === "light";
  }
  function validateViewChrome(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const chrome = value;
    if (!hasOnlyKeys(chrome, CHROME_KEYS)) return false;
    if (chrome.tabBar !== void 0 && chrome.tabBar !== null && !validTabBar(chrome.tabBar)) return false;
    if (chrome.background !== void 0 && chrome.background !== null && !validBackground(chrome.background)) return false;
    if (chrome.pullDown !== void 0 && chrome.pullDown !== null && !validPullDown(chrome.pullDown)) return false;
    if (chrome.navigation === null) return true;
    if (typeof chrome.navigation !== "object" || Array.isArray(chrome.navigation)) return false;
    const navigation = chrome.navigation;
    if (!hasOnlyKeys(navigation, NAVIGATION_KEYS)) return false;
    if (typeof navigation.visible !== "boolean") return false;
    if (typeof navigation.title !== "string" || navigation.title.length > 256) return false;
    if (/[\u0000-\u001f\u007f]/.test(navigation.title)) return false;
    if (typeof navigation.backgroundColor !== "string" || !CHROME_HEX_COLOR.test(navigation.backgroundColor)) return false;
    if (typeof navigation.frontColor !== "string" || !CHROME_HEX_COLOR.test(navigation.frontColor)) return false;
    if (typeof navigation.loading !== "boolean") return false;
    if (typeof navigation.back !== "boolean") return false;
    if (typeof navigation.home !== "boolean") return false;
    if (typeof navigation.homeRoute !== "string" || navigation.homeRoute.length > 256) return false;
    if (navigation.homeRoute !== "" && (!PAGE_ROUTE.test(navigation.homeRoute) || navigation.homeRoute.includes(".."))) {
      return false;
    }
    return true;
  }
  var NAVIGATOR_OPEN_TYPES = ["navigate", "redirect", "switchTab", "reLaunch", "navigateBack"];
  var NAVIGATOR_TARGETS = ["self", "miniProgram"];
  function validateNavigatorRequest(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const request = value;
    if (typeof request.url !== "string" || request.url.length > 2048) return false;
    if (/[\u0000-\u001f\u007f]/.test(request.url)) return false;
    if (!NAVIGATOR_OPEN_TYPES.includes(request.openType)) return false;
    if (typeof request.delta !== "number" || !Number.isSafeInteger(request.delta) || request.delta < 1 || request.delta > 10) return false;
    if (!NAVIGATOR_TARGETS.includes(request.target)) return false;
    if (request.openType !== "navigateBack" && request.url.length === 0) return false;
    return true;
  }
  function validateRenderNode(value, depth = 0) {
    if (depth > 64) return false;
    if (typeof value !== "object" || value === null) return false;
    const node = value;
    if (node.type === "text") return typeof node.text === "string" && node.text.length <= 1e5;
    if (node.type !== "element") return false;
    if (typeof node.tag !== "string" || !/^wx-[a-z][a-z0-9-]{0,61}$/.test(node.tag)) return false;
    if (typeof node.props !== "object" || node.props === null || Array.isArray(node.props)) return false;
    for (const [name, prop] of Object.entries(node.props)) {
      if (!/^[a-zA-Z][a-zA-Z0-9:_-]{0,63}$/.test(name)) return false;
      if (!["string", "number", "boolean"].includes(typeof prop)) return false;
      if (typeof prop === "string" && prop.length > 1e5) return false;
    }
    if (node.dataset !== void 0 && !validateDataset(node.dataset)) return false;
    if (node.events !== void 0 && !validateEvents(node.events)) return false;
    if (!Array.isArray(node.children)) return false;
    return node.children.every((child) => validateRenderNode(child, depth + 1));
  }
  var PROP_NAME = /^[a-zA-Z][a-zA-Z0-9:_-]{0,63}$/;
  var EVENT_TYPE = /^[a-z][a-zA-Z0-9:_-]{0,31}$/;
  var DATASET_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
  var MAX_PATH_DEPTH = 64;
  function isRenderPropValue(value) {
    if (typeof value === "string") return value.length <= 1e5;
    if (typeof value === "number") return Number.isFinite(value);
    return typeof value === "boolean";
  }
  function validateDataset(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    for (const [name, entry] of Object.entries(value)) {
      if (!DATASET_NAME.test(name) || typeof entry !== "string" || entry.length > 4096) return false;
    }
    return true;
  }
  function validateEvents(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    for (const [type, binding] of Object.entries(value)) {
      if (!EVENT_TYPE.test(type)) return false;
      if (typeof binding !== "object" || binding === null) return false;
      const entry = binding;
      if (typeof entry.handler !== "string" || entry.handler.length === 0 || entry.handler.length > 128) return false;
      if (entry.catch !== void 0 && typeof entry.catch !== "boolean") return false;
      if (entry.capture !== void 0 && typeof entry.capture !== "boolean") return false;
    }
    return true;
  }
  function validatePath(value) {
    return Array.isArray(value) && value.length <= MAX_PATH_DEPTH && value.every((index) => typeof index === "number" && Number.isSafeInteger(index) && index >= 0 && index <= 1e6);
  }
  function validateRenderOp(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const op = value;
    if (!validatePath(op.path)) return false;
    switch (op.op) {
      case "replace":
        return validateRenderNode(op.node);
      case "setText":
        return typeof op.text === "string" && op.text.length <= 1e5;
      case "setProp":
        return typeof op.name === "string" && PROP_NAME.test(op.name) && isRenderPropValue(op.value);
      case "removeProp":
        return typeof op.name === "string" && PROP_NAME.test(op.name);
      case "setDataset":
        return validateDataset(op.dataset);
      case "setEvents":
        return validateEvents(op.events);
      case "insert":
        return typeof op.index === "number" && Number.isSafeInteger(op.index) && op.index >= 0 && validateRenderNode(op.node);
      case "remove":
        return typeof op.index === "number" && Number.isSafeInteger(op.index) && op.index >= 0;
      default:
        return false;
    }
  }
  function validateRenderOps(value) {
    return Array.isArray(value) && value.length <= 1e4 && value.every((entry) => validateRenderOp(entry));
  }
  function validateRenderPayload(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const payload = value;
    if (typeof payload.pageId !== "string" || !/^p[0-9]{1,9}$/.test(payload.pageId)) return false;
    if (typeof payload.seq !== "number" || !Number.isSafeInteger(payload.seq) || payload.seq < 1) return false;
    if (payload.css !== void 0 && (typeof payload.css !== "string" || payload.css.length > MAX_PAGE_CSS_CHARS)) {
      return false;
    }
    const update = payload.update;
    if (typeof update !== "object" || update === null || Array.isArray(update)) return false;
    const entry = update;
    if (!isResolvedTheme(entry.theme)) return false;
    if (entry.kind === "tree") return validateRenderNode(entry.tree);
    if (entry.kind === "ops") return validateRenderOps(entry.ops);
    return false;
  }
  function countNodes(node) {
    if (node.type === "text") return 1;
    return 1 + node.children.reduce((total, child) => total + countNodes(child), 0);
  }

  // ../miniapp-view-runtime/src/session.ts
  function createRenderSession(renderer) {
    let lastSeq = 0;
    let currentPage = null;
    let hasTree = false;
    let appliedTheme = null;
    return {
      apply(payload) {
        if (!validateRenderPayload(payload)) throw new Error("invalid render payload");
        const message = payload;
        if (message.seq <= lastSeq) return "ignored";
        const update = message.update;
        if (update.kind === "ops") {
          if (!hasTree) throw new Error("render ops before a page tree");
          if (currentPage !== message.pageId) {
            throw new Error("render ops for ".concat(message.pageId, " but the current tree is ").concat(currentPage != null ? currentPage : "none"));
          }
          renderer.patch(update.ops);
        } else {
          renderer.render(update.tree);
          hasTree = true;
          currentPage = message.pageId;
        }
        if (appliedTheme !== update.theme) {
          renderer.setTheme(update.theme);
          appliedTheme = update.theme;
        }
        lastSeq = message.seq;
        return update.kind;
      },
      seq() {
        return lastSeq;
      },
      clear() {
        renderer.clear();
        hasTree = false;
        currentPage = null;
      },
      pageId() {
        return currentPage;
      }
    };
  }

  // ../miniapp-view-runtime/src/index.ts
  var DEFAULT_MAX_NODES = 2e4;
  function attributeValue(value) {
    if (value === false) return null;
    return value === true ? "" : String(value);
  }
  function splitEventKey(key) {
    if (key.startsWith("capture:")) return { type: key.slice("capture:".length), capture: true };
    return { type: key, capture: false };
  }
  function canReuse(previous, next) {
    if (previous.node.type !== next.type) return false;
    if (next.type === "text") return true;
    return previous.node.tag === next.tag && previous.node.key === next.key;
  }
  function createViewRenderer(adapter, options = {}) {
    var _a, _b;
    const maxNodes = (_a = options.maxNodes) != null ? _a : DEFAULT_MAX_NODES;
    const now = (_b = options.now) != null ? _b : (() => Date.now());
    let mounted = [];
    let tree = null;
    let currentTheme = null;
    let destroyed = false;
    const records = /* @__PURE__ */ new Map();
    function eventTarget(record) {
      const node = record.node;
      if (node.type === "text") return { id: "", dataset: {} };
      const id = node.props.id;
      const text = typeof id === "string" ? id : typeof id === "number" || typeof id === "boolean" ? String(id) : "";
      return { id: text, dataset: record.dataset, tagName: node.tag };
    }
    function targetRecord(handle, fallback) {
      var _a2;
      if (!handle) return fallback;
      let record = records.get(handle);
      while (record && record.node.type === "text") record = (_a2 = record.parent) != null ? _a2 : void 0;
      return record != null ? record : fallback;
    }
    function emitEvent(binding, record, event) {
      var _a2, _b2, _c;
      const target = targetRecord(event.target, record);
      (_c = options.onEvent) == null ? void 0 : _c.call(options, {
        handler: binding.handler,
        type: event.type,
        detail: (_a2 = event.detail) != null ? _a2 : {},
        // Kept as an alias so page code written before the currentTarget shape
        // keeps working; it is always the handler element's dataset.
        dataset: record.dataset,
        target: eventTarget(target),
        currentTarget: eventTarget(record),
        ...event.mark ? { mark: event.mark } : {},
        catch: (_b2 = binding.catch) != null ? _b2 : false,
        timeStamp: now(),
        ...event.touches ? { touches: event.touches } : {},
        ...event.changedTouches ? { changedTouches: event.changedTouches } : {}
      });
    }
    function create(node) {
      var _a2, _b2, _c;
      if (node.type === "text") {
        const record2 = {
          node,
          handle: adapter.createText(node.text),
          dataset: {},
          listeners: /* @__PURE__ */ new Map(),
          children: [],
          parent: null
        };
        records.set(record2.handle, record2);
        return record2;
      }
      const handle = adapter.createElement(node.tag);
      for (const [name, value] of Object.entries(node.props)) {
        const serialized = attributeValue(value);
        if (serialized !== null) adapter.setAttribute(handle, name, serialized);
      }
      const record = {
        node,
        handle,
        dataset: { ...(_a2 = node.dataset) != null ? _a2 : {} },
        listeners: /* @__PURE__ */ new Map(),
        children: [],
        parent: null
      };
      records.set(handle, record);
      for (const [type, binding] of Object.entries((_b2 = node.events) != null ? _b2 : {})) {
        const event = splitEventKey(type);
        const listener = {
          binding,
          handle: (domEvent) => emitEvent(binding, record, domEvent)
        };
        adapter.addEventListener(handle, event.type, listener.handle, {
          stopPropagation: (_c = binding.catch) != null ? _c : false,
          capture: event.capture
        });
        record.listeners.set(type, listener);
      }
      record.children = node.children.map((child) => {
        const created = create(child);
        created.parent = record;
        return created;
      });
      for (const child of record.children) adapter.appendChild(handle, child.handle);
      return record;
    }
    function update(record, next) {
      var _a2, _b2, _c, _d, _e, _f;
      if (next.type === "text") {
        if (record.node.text !== next.text) adapter.setText(record.handle, next.text);
        record.node = next;
        return;
      }
      const previous = record.node;
      const element = next;
      for (const name of Object.keys(previous.props)) {
        if (!(name in element.props) || attributeValue(element.props[name]) === null) {
          adapter.removeAttribute(record.handle, name);
        }
      }
      for (const [name, value] of Object.entries(element.props)) {
        const serialized = attributeValue(value);
        if (serialized === null) {
          adapter.removeAttribute(record.handle, name);
        } else if (attributeValue(previous.props[name]) !== serialized) {
          adapter.setAttribute(record.handle, name, serialized);
        }
      }
      record.dataset = { ...(_a2 = element.dataset) != null ? _a2 : {} };
      const nextEvents = (_b2 = element.events) != null ? _b2 : {};
      for (const [type, listener] of record.listeners) {
        if (!(type in nextEvents)) {
          adapter.removeEventListener(record.handle, splitEventKey(type).type, listener.handle);
          record.listeners.delete(type);
        }
      }
      for (const [type, binding] of Object.entries(nextEvents)) {
        const event = splitEventKey(type);
        const existing = record.listeners.get(type);
        if (existing && existing.binding.handler === binding.handler && ((_c = existing.binding.catch) != null ? _c : false) === ((_d = binding.catch) != null ? _d : false) && ((_e = existing.binding.capture) != null ? _e : false) === event.capture) {
          existing.binding = binding;
          continue;
        }
        if (existing) adapter.removeEventListener(record.handle, event.type, existing.handle);
        const listener = {
          binding,
          handle: (domEvent) => emitEvent(binding, record, domEvent)
        };
        adapter.addEventListener(record.handle, event.type, listener.handle, {
          stopPropagation: (_f = binding.catch) != null ? _f : false,
          capture: event.capture
        });
        record.listeners.set(type, listener);
      }
      reconcile(record, element.children);
      record.node = next;
    }
    function reconcile(parent, nextChildren) {
      const current = parent.children;
      for (let index = 0; index < nextChildren.length; index += 1) {
        const next = nextChildren[index];
        const previous = current[index];
        if (previous && canReuse(previous, next)) {
          update(previous, next);
          continue;
        }
        const created = create(next);
        if (previous) {
          destroyRecord(previous);
          adapter.removeChild(parent.handle, previous.handle);
          adapter.insertBefore(parent.handle, created.handle, index);
          current[index] = created;
        } else {
          adapter.insertBefore(parent.handle, created.handle, index);
          current.push(created);
        }
      }
      while (current.length > nextChildren.length) {
        const removed = current.pop();
        if (!removed) break;
        destroyRecord(removed);
        adapter.removeChild(parent.handle, removed.handle);
      }
    }
    function destroyRecord(record) {
      records.delete(record.handle);
      for (const [type, listener] of record.listeners) {
        adapter.removeEventListener(record.handle, type, listener.handle);
      }
      record.listeners.clear();
      for (const child of record.children) destroyRecord(child);
      record.children = [];
    }
    function render(next) {
      if (destroyed) throw new Error("the view renderer is destroyed");
      if (!validateRenderNode(next)) throw new Error("invalid render tree");
      if (countNodes(next) > maxNodes) throw new Error("render tree exceeds ".concat(maxNodes, " nodes"));
      if (mounted.length === 0) {
        const record = create(next);
        adapter.insertBefore(adapter.root, record.handle, 0);
        mounted = [record];
      } else if (canReuse(mounted[0], next)) {
        update(mounted[0], next);
      } else {
        destroyRecord(mounted[0]);
        adapter.removeChild(adapter.root, mounted[0].handle);
        const record = create(next);
        adapter.insertBefore(adapter.root, record.handle, 0);
        mounted = [record];
      }
      tree = next;
    }
    function patch(ops) {
      if (!tree) throw new Error("patch before render");
      if (ops.length === 1 && ops[0].op === "replace" && ops[0].path.length === 0) {
        render(ops[0].node);
        return;
      }
      const next = cloneRenderNode(tree);
      for (const operation of ops) {
        applyOp(next, operation);
      }
      render(next);
    }
    function applyOp(root, operation) {
      if (operation.op === "insert" || operation.op === "remove") {
        const parent2 = operation.path.length === 0 ? root : nodeAt(root, operation.path);
        if (!parent2 || parent2.type !== "element") throw new Error("insert/remove needs an element path");
        const children2 = parent2.children;
        if (operation.op === "insert") {
          if (!Number.isInteger(operation.index) || operation.index < 0 || operation.index > children2.length) {
            throw new Error("insert index is out of range");
          }
          children2.splice(operation.index, 0, operation.node);
        } else {
          if (!Number.isInteger(operation.index) || operation.index < 0 || operation.index >= children2.length) {
            throw new Error("remove index is out of range");
          }
          children2.splice(operation.index, 1);
        }
        return;
      }
      if (operation.path.length === 0) throw new Error("the root cannot be replaced by an operation");
      const parentPath = operation.path.slice(0, -1);
      const index = operation.path[operation.path.length - 1];
      const parent = parentPath.length === 0 ? root : nodeAt(root, parentPath);
      if (!parent || parent.type !== "element") throw new Error("operation path does not resolve to an element");
      const children = parent.children;
      if (!Number.isInteger(index) || index < 0 || index >= children.length) throw new Error("operation index is out of range");
      if (operation.op === "replace") {
        children[index] = operation.node;
      } else if (operation.op === "setText") {
        const target = children[index];
        if (target.type !== "text") throw new Error("setText needs a text node");
        target.text = operation.text;
      } else if (operation.op === "setProp") {
        const target = children[index];
        if (target.type !== "element") throw new Error("setProp needs an element");
        target.props[operation.name] = operation.value;
      } else if (operation.op === "setDataset") {
        const target = children[index];
        if (target.type !== "element") throw new Error("setDataset needs an element");
        target.dataset = { ...operation.dataset };
      } else if (operation.op === "setEvents") {
        const target = children[index];
        if (target.type !== "element") throw new Error("setEvents needs an element");
        target.events = { ...operation.events };
      } else {
        const target = children[index];
        if (target.type !== "element") throw new Error("removeProp needs an element");
        delete target.props[operation.name];
      }
    }
    function nodeAt(root, path) {
      let node = root;
      for (const index of path) {
        if (!node || node.type !== "element") return null;
        node = node.children[index];
        if (!node) return null;
      }
      return node != null ? node : null;
    }
    function clear() {
      if (destroyed) throw new Error("the view renderer is destroyed");
      for (const record of mounted) {
        destroyRecord(record);
        adapter.removeChild(adapter.root, record.handle);
      }
      mounted = [];
      tree = null;
    }
    return {
      render,
      patch,
      setTheme(theme) {
        if (destroyed) throw new Error("the view renderer is destroyed");
        currentTheme = theme;
        adapter.setRootTheme(theme);
      },
      clear,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        for (const record of mounted) {
          destroyRecord(record);
          adapter.removeChild(adapter.root, record.handle);
        }
        mounted = [];
        tree = null;
      },
      currentTree() {
        return tree;
      },
      theme() {
        return currentTheme;
      }
    };
  }
  function cloneRenderNode(node) {
    if (node.type === "text") return { type: "text", text: node.text };
    const copy = {
      type: "element",
      tag: node.tag,
      props: { ...node.props },
      children: node.children.map(cloneRenderNode)
    };
    if (node.key !== void 0) copy.key = node.key;
    if (node.dataset) copy.dataset = { ...node.dataset };
    if (node.events) {
      copy.events = {};
      for (const [type, binding] of Object.entries(node.events)) {
        copy.events[type] = { handler: binding.handler, ...binding.catch ? { catch: true } : {} };
      }
    }
    return copy;
  }

  // src/dom.ts
  var VIEW_ROOT_ID = "qchat-root";
  var VIEW_STYLE_ID = "qchat-page-style";
  var WXML_TO_DOM_EVENT = { tap: "click" };
  var TAG = /^wx-[a-z][a-z0-9-]{0,61}$/;
  var URL_ATTRIBUTES = /* @__PURE__ */ new Set(["src", "poster"]);
  function packageUrl(name, value) {
    if (URL_ATTRIBUTES.has(name) && value.startsWith("/") && !value.startsWith("//")) {
      return ".".concat(value);
    }
    return value;
  }
  function safeDetail(value) {
    if (!isRecord(value)) return {};
    try {
      const parsed = JSON.parse(JSON.stringify(value));
      return isRecord(parsed) ? parsed : {};
    } catch (e) {
      return {};
    }
  }
  function safeTouches(value) {
    if (!value || typeof value.length !== "number") return void 0;
    const touches = [];
    for (let index = 0; index < value.length; index += 1) {
      const touch = value[index];
      if (!touch) continue;
      touches.push({
        identifier: typeof touch.identifier === "number" ? touch.identifier : index,
        pageX: typeof touch.pageX === "number" ? touch.pageX : 0,
        pageY: typeof touch.pageY === "number" ? touch.pageY : 0,
        clientX: typeof touch.clientX === "number" ? touch.clientX : 0,
        clientY: typeof touch.clientY === "number" ? touch.clientY : 0,
        ...typeof touch.force === "number" ? { force: touch.force } : {}
      });
    }
    return touches;
  }
  function toDomEvent(type, native, currentHandle, resolve) {
    var _a;
    const detail = safeDetail(native.detail);
    if ((type === "input" || type === "change") && detail.value === void 0) {
      const target2 = native.target;
      if (target2 && typeof target2.value === "string") detail.value = target2.value;
    }
    if (type === "tap") {
      if (detail.x === void 0) detail.x = typeof native.clientX === "number" ? native.clientX : 0;
      if (detail.y === void 0) detail.y = typeof native.clientY === "number" ? native.clientY : 0;
    }
    const target = (_a = resolve(native.target)) != null ? _a : currentHandle;
    const touches = safeTouches(native.touches);
    const changedTouches = safeTouches(native.changedTouches);
    return {
      type,
      detail,
      dataset: {},
      target,
      currentTarget: currentHandle,
      ...touches ? { touches } : {},
      ...changedTouches ? { changedTouches } : {}
    };
  }
  function createBrowserDomAdapter(document, root) {
    const handles = /* @__PURE__ */ new Map();
    const nodeHandles = /* @__PURE__ */ new Map();
    const listeners = /* @__PURE__ */ new Map();
    let next = 0;
    handles.set("root", { node: root, kind: "element" });
    nodeHandles.set(root, "root");
    function handle(value) {
      const entry = handles.get(value);
      if (!entry) throw new Error("unknown DOM handle ".concat(value));
      return entry;
    }
    function element(value) {
      const entry = handle(value);
      if (entry.kind !== "element") throw new Error("the handle is not an element");
      return entry.node;
    }
    function text(value) {
      const entry = handle(value);
      if (entry.kind !== "text") throw new Error("the handle is not a text node");
      return entry.node;
    }
    function add(node, kind) {
      next += 1;
      const id = "d".concat(next);
      handles.set(id, { node, kind });
      nodeHandles.set(node, id);
      return id;
    }
    return {
      root: "root",
      createElement(tag) {
        if (!TAG.test(tag)) throw new Error("the tag ".concat(JSON.stringify(tag), " is not a QChat web component"));
        return add(document.createElement(tag), "element");
      },
      createText(value) {
        return add(document.createTextNode(value), "text");
      },
      setAttribute(value, name, attribute) {
        element(value).setAttribute(name, packageUrl(name, attribute));
      },
      removeAttribute(value, name) {
        element(value).removeAttribute(name);
      },
      setText(value, content) {
        text(value).data = content;
      },
      appendChild(parent, child) {
        element(parent).appendChild(handle(child).node);
      },
      insertBefore(parent, child, index) {
        var _a;
        const parentElement = element(parent);
        const reference = (_a = parentElement.childNodes[index]) != null ? _a : null;
        parentElement.insertBefore(handle(child).node, reference);
      },
      removeChild(parent, child) {
        element(parent).removeChild(handle(child).node);
      },
      addEventListener(value, type, listener, options) {
        var _a, _b;
        const target = element(value);
        const domType = (_a = WXML_TO_DOM_EVENT[type]) != null ? _a : type;
        const capture = (options == null ? void 0 : options.capture) === true;
        const wrapped = (event) => {
          if (options == null ? void 0 : options.stopPropagation) event.stopPropagation();
          listener(toDomEvent(type, event, value, (node) => node ? nodeHandles.get(node) : void 0));
        };
        target.addEventListener(domType, wrapped, { capture });
        const records = (_b = listeners.get(value)) != null ? _b : [];
        records.push({ type, handler: listener, wrapped, capture });
        listeners.set(value, records);
      },
      removeEventListener(value, type, listener) {
        var _a;
        const records = listeners.get(value);
        if (!records) return;
        const index = records.findIndex((record2) => record2.type === type && record2.handler === listener);
        if (index === -1) return;
        const [record] = records.splice(index, 1);
        element(value).removeEventListener(
          (_a = WXML_TO_DOM_EVENT[type]) != null ? _a : type,
          record.wrapped,
          { capture: record.capture }
        );
        if (records.length === 0) listeners.delete(value);
      },
      setRootTheme(theme) {
        const page = document.documentElement;
        page.setAttribute("data-theme", theme);
        if (!page.style) throw new Error("the page root has no style");
        page.style.setProperty("color-scheme", theme);
      },
      dispose() {
        var _a;
        for (const [value, records] of listeners) {
          const entry = handles.get(value);
          if (!entry || entry.kind !== "element") continue;
          const target = entry.node;
          for (const record of records) {
            target.removeEventListener(
              (_a = WXML_TO_DOM_EVENT[record.type]) != null ? _a : record.type,
              record.wrapped,
              { capture: record.capture }
            );
          }
        }
        listeners.clear();
        handles.clear();
        nodeHandles.clear();
      }
    };
  }

  // src/chrome.ts
  var CHROME_BAR_HEIGHT = 44;
  var TAB_BAR_HEIGHT = 50;
  var PULL_DOWN_THRESHOLD = 50;
  var SAFE_TOP = "env(safe-area-inset-top, 24px)";
  var ROOT_PADDING = "calc(".concat(SAFE_TOP, " + ").concat(CHROME_BAR_HEIGHT, "px)");
  var TOP_VARIABLE = "--qchat-chrome-top";
  var BOTTOM_VARIABLE = "--qchat-chrome-bottom";
  var STYLE_ID = "qchat-chrome-style";
  var STYLE_TEXT = "#".concat(VIEW_ROOT_ID, "{padding-top:var(").concat(TOP_VARIABLE, ", 0px);") + "padding-bottom:var(".concat(BOTTOM_VARIABLE, ", 0px);box-sizing:border-box}") + "html{overscroll-behavior-y:contain}@keyframes qchat-chrome-spin{to{transform:rotate(360deg)}}";
  function navigationFor(base, meta) {
    let navigation = base.navigation;
    if ((meta == null ? void 0 : meta.navigationStyle) === "custom") return null;
    if (navigation === null) {
      if ((meta == null ? void 0 : meta.navigationStyle) !== "default") return null;
      navigation = {
        visible: true,
        title: "",
        backgroundColor: "#ffffff",
        frontColor: "#000000",
        loading: false,
        back: false,
        home: false,
        homeRoute: ""
      };
    }
    if (navigation.visible !== true) return null;
    if (!meta) return navigation;
    return {
      ...navigation,
      ...meta.navigationBarTitleText !== void 0 ? { title: meta.navigationBarTitleText } : {},
      ...meta.navigationBarBackgroundColor !== void 0 ? { backgroundColor: meta.navigationBarBackgroundColor } : {},
      ...meta.navigationBarTextStyle !== void 0 ? { frontColor: meta.navigationBarTextStyle === "white" ? "#ffffff" : "#000000" } : {}
    };
  }
  function visibleTabBar(base) {
    const tabBar = base.tabBar;
    if (!tabBar || tabBar.visible !== true || tabBar.items.length === 0) return null;
    return tabBar;
  }
  function visiblePullDown(base) {
    var _a;
    return (_a = base.pullDown) != null ? _a : null;
  }
  function createViewChrome(document, root, options) {
    let base = { navigation: null, tabBar: null };
    let meta = null;
    let bar = null;
    let title = null;
    let back = null;
    let home = null;
    let loading = null;
    let tabBar = null;
    let pullDown = null;
    let pullSpinner = null;
    let pullDistance = 0;
    let pullRefreshing = false;
    let toast = null;
    let toastTimer = null;
    let loadingOverlay = null;
    let loadingTitle = null;
    let modal = null;
    let pendingModal = null;
    let sheet = null;
    let pendingSheet = null;
    let style = null;
    let styleHost = null;
    let pendingBack = false;
    let pendingHome = false;
    let pendingTab = false;
    let homeRoute = "";
    let destroyed = false;
    function set(node, name, value) {
      var _a;
      (_a = node.style) == null ? void 0 : _a.setProperty(name, value);
    }
    function ensureStyle() {
      if (style || !document.head) return;
      style = document.createElement("style");
      style.setAttribute("id", STYLE_ID);
      style.textContent = STYLE_TEXT;
      styleHost = document.head;
      styleHost.appendChild(style);
    }
    function setPageInsets(navigation, tabs) {
      const page = document.documentElement;
      if (!page.style) return;
      const topTab = (tabs == null ? void 0 : tabs.position) === "top";
      const bottomTab = (tabs == null ? void 0 : tabs.position) === "bottom";
      let top = navigation ? ROOT_PADDING : "0px";
      if (topTab) top = "calc(".concat(top, " + ").concat(TAB_BAR_HEIGHT, "px)");
      page.style.setProperty(TOP_VARIABLE, top);
      page.style.setProperty(BOTTOM_VARIABLE, bottomTab ? "".concat(TAB_BAR_HEIGHT, "px") : "0px");
    }
    function build() {
      const element = document.createElement("div");
      element.setAttribute("data-qchat-chrome", "navigation");
      element.setAttribute("role", "navigation");
      set(element, "position", "fixed");
      set(element, "top", "0");
      set(element, "left", "0");
      set(element, "right", "0");
      set(element, "height", "calc(".concat(SAFE_TOP, " + ").concat(CHROME_BAR_HEIGHT, "px)"));
      set(element, "padding-top", SAFE_TOP);
      set(element, "padding-left", "92px");
      set(element, "padding-right", "92px");
      set(element, "box-sizing", "border-box");
      set(element, "display", "flex");
      set(element, "align-items", "center");
      set(element, "justify-content", "center");
      set(element, "z-index", "2147483000");
      back = document.createElement("div");
      back.setAttribute("data-qchat-chrome-action", "back");
      back.setAttribute("role", "button");
      back.setAttribute("aria-label", "Back");
      back.textContent = "\u2190";
      set(back, "position", "absolute");
      set(back, "left", "8px");
      set(back, "bottom", "0");
      set(back, "width", "40px");
      set(back, "height", "".concat(CHROME_BAR_HEIGHT, "px"));
      set(back, "display", "flex");
      set(back, "align-items", "center");
      set(back, "justify-content", "center");
      set(back, "font-size", "24px");
      set(back, "line-height", "1");
      back.addEventListener("click", () => {
        if (pendingBack) return;
        pendingBack = true;
        let outcome;
        try {
          outcome = options.onBack();
        } catch (e) {
          pendingBack = false;
          return;
        }
        Promise.resolve(outcome).catch(() => void 0).finally(() => {
          pendingBack = false;
        });
      });
      element.appendChild(back);
      home = document.createElement("div");
      home.setAttribute("data-qchat-chrome-action", "home");
      home.setAttribute("role", "button");
      home.setAttribute("aria-label", "Home");
      home.textContent = "\u2302";
      set(home, "position", "absolute");
      set(home, "left", "8px");
      set(home, "bottom", "0");
      set(home, "width", "40px");
      set(home, "height", "".concat(CHROME_BAR_HEIGHT, "px"));
      set(home, "display", "none");
      set(home, "align-items", "center");
      set(home, "justify-content", "center");
      set(home, "font-size", "22px");
      set(home, "line-height", "1");
      home.addEventListener("click", () => {
        if (pendingHome || homeRoute === "") return;
        pendingHome = true;
        let outcome;
        try {
          outcome = options.onHome(homeRoute);
        } catch (e) {
          pendingHome = false;
          return;
        }
        Promise.resolve(outcome).catch(() => void 0).finally(() => {
          pendingHome = false;
        });
      });
      element.appendChild(home);
      title = document.createElement("div");
      title.setAttribute("data-qchat-chrome-title", "");
      set(title, "max-width", "100%");
      set(title, "overflow", "hidden");
      set(title, "white-space", "nowrap");
      set(title, "text-overflow", "ellipsis");
      set(title, "font-size", "17px");
      set(title, "font-weight", "600");
      element.appendChild(title);
      loading = document.createElement("div");
      loading.setAttribute("data-qchat-chrome-loading", "");
      set(loading, "position", "absolute");
      set(loading, "right", "12px");
      set(loading, "bottom", "".concat((CHROME_BAR_HEIGHT - 16) / 2, "px"));
      set(loading, "width", "16px");
      set(loading, "height", "16px");
      set(loading, "box-sizing", "border-box");
      set(loading, "border", "2px solid currentColor");
      set(loading, "border-top-color", "transparent");
      set(loading, "border-radius", "50%");
      set(loading, "animation", "qchat-chrome-spin 0.8s linear infinite");
      element.appendChild(loading);
      root.appendChild(element);
      bar = element;
      ensureStyle();
    }
    function renderNavigation(navigation) {
      if (navigation === null) {
        if (bar) {
          root.removeChild(bar);
          bar = null;
          title = null;
          back = null;
          home = null;
          homeRoute = "";
          loading = null;
        }
        return;
      }
      if (!bar) build();
      if (!bar || !title || !back || !home || !loading) return;
      set(bar, "background", navigation.backgroundColor);
      set(bar, "color", navigation.frontColor);
      title.textContent = navigation.title;
      set(back, "display", navigation.back ? "flex" : "none");
      homeRoute = navigation.homeRoute;
      set(home, "display", navigation.home ? "flex" : "none");
      set(home, "left", navigation.back ? "48px" : "8px");
      set(loading, "display", navigation.loading ? "block" : "none");
    }
    function buildTabItem(item, index, selected, tab) {
      const button = document.createElement("div");
      button.setAttribute("role", "tab");
      button.setAttribute("data-qchat-tab-index", String(index));
      button.setAttribute("data-selected", selected ? "true" : "false");
      button.setAttribute("aria-selected", selected ? "true" : "false");
      button.setAttribute("aria-label", item.text);
      set(button, "position", "relative");
      set(button, "flex", "1");
      set(button, "display", "flex");
      set(button, "flex-direction", "column");
      set(button, "align-items", "center");
      set(button, "justify-content", "center");
      set(button, "gap", "2px");
      set(button, "min-width", "0");
      set(button, "cursor", "pointer");
      set(button, "color", selected ? tab.selectedColor : tab.color);
      const iconPath = selected && item.selectedIconPath !== "" ? item.selectedIconPath : item.iconPath;
      if (iconPath !== "") {
        const image = document.createElement("img");
        image.setAttribute("src", iconPath);
        image.setAttribute("alt", "");
        set(image, "width", "24px");
        set(image, "height", "24px");
        set(image, "object-fit", "contain");
        set(image, "pointer-events", "none");
        button.appendChild(image);
      }
      const label = document.createElement("span");
      label.setAttribute("data-qchat-tab-text", "");
      label.textContent = item.text;
      set(label, "font-size", "10px");
      set(label, "line-height", "1.2");
      set(label, "max-width", "100%");
      set(label, "overflow", "hidden");
      set(label, "white-space", "nowrap");
      set(label, "text-overflow", "ellipsis");
      button.appendChild(label);
      if (item.redDot || item.badge !== null) {
        const badge = document.createElement("span");
        badge.setAttribute("data-qchat-tab-badge", item.badge !== null ? "text" : "dot");
        if (item.badge !== null) badge.textContent = item.badge;
        set(badge, "position", "absolute");
        set(badge, "top", iconPath !== "" ? "1px" : "3px");
        set(badge, "left", "50%");
        set(badge, "margin-left", iconPath !== "" ? "8px" : "18px");
        set(badge, "min-width", item.badge !== null ? "16px" : "8px");
        set(badge, "height", item.badge !== null ? "16px" : "8px");
        set(badge, "box-sizing", "border-box");
        set(badge, "padding", item.badge !== null ? "0 4px" : "0");
        set(badge, "border-radius", "8px");
        set(badge, "background", "#fa5151");
        set(badge, "color", "#ffffff");
        set(badge, "font-size", "10px");
        set(badge, "line-height", "16px");
        set(badge, "text-align", "center");
        set(badge, "pointer-events", "none");
        button.appendChild(badge);
      }
      button.addEventListener("click", () => {
        if (pendingTab) return;
        pendingTab = true;
        let outcome;
        try {
          outcome = options.onTabTap(index);
        } catch (e) {
          pendingTab = false;
          return;
        }
        Promise.resolve(outcome).catch(() => void 0).finally(() => {
          pendingTab = false;
        });
      });
      return button;
    }
    function renderTabBar(tab, hasNavigation) {
      if (tab === null) {
        if (tabBar) {
          root.removeChild(tabBar);
          tabBar = null;
        }
        return;
      }
      if (!tabBar) {
        tabBar = document.createElement("div");
        tabBar.setAttribute("data-qchat-tabbar", "");
        tabBar.setAttribute("role", "navigation");
        root.appendChild(tabBar);
        ensureStyle();
      }
      const position = tab.position === "top" ? "top" : "bottom";
      set(tabBar, "position", "fixed");
      set(tabBar, "left", "0");
      set(tabBar, "right", "0");
      set(tabBar, "height", "".concat(TAB_BAR_HEIGHT, "px"));
      set(tabBar, "box-sizing", "border-box");
      set(tabBar, "display", "flex");
      set(tabBar, "align-items", "stretch");
      set(tabBar, "background", tab.backgroundColor);
      set(tabBar, "z-index", "2147483000");
      if (position === "top") {
        set(tabBar, "top", hasNavigation ? ROOT_PADDING : "0px");
        set(tabBar, "bottom", "auto");
        set(tabBar, "border-bottom", "1px solid ".concat(tab.borderStyle === "white" ? "rgba(255,255,255,.33)" : "rgba(0,0,0,.33)"));
        set(tabBar, "border-top", "0");
      } else {
        set(tabBar, "top", "auto");
        set(tabBar, "bottom", "0");
        set(tabBar, "border-top", "1px solid ".concat(tab.borderStyle === "white" ? "rgba(255,255,255,.33)" : "rgba(0,0,0,.33)"));
        set(tabBar, "border-bottom", "0");
      }
      while (tabBar.childNodes.length > 0) {
        const child = tabBar.childNodes[0];
        if (!child) break;
        tabBar.removeChild(child);
      }
      for (let index = 0; index < tab.items.length; index += 1) {
        const item = tab.items[index];
        if (!item) continue;
        tabBar.appendChild(buildTabItem(item, index, index === tab.selected, tab));
      }
    }
    function applyPullDownGeometry() {
      if (!pullDown) return;
      const height = pullRefreshing ? Math.max(pullDistance, PULL_DOWN_THRESHOLD) : pullDistance;
      set(pullDown, "height", "".concat(height, "px"));
      pullDown.setAttribute(
        "data-qchat-pulldown-state",
        pullRefreshing ? "refreshing" : height > 0 ? "pulling" : "idle"
      );
    }
    function removePullDown() {
      if (pullDown) {
        root.removeChild(pullDown);
        pullDown = null;
      }
      pullDistance = 0;
      pullRefreshing = false;
    }
    function renderPullDown(config, hasNavigation) {
      if (config === null) {
        removePullDown();
        return;
      }
      if (!pullDown) {
        const element = document.createElement("div");
        element.setAttribute("data-qchat-pulldown", "");
        element.setAttribute("role", "progressbar");
        element.setAttribute("aria-label", "Refreshing");
        element.setAttribute("data-qchat-pulldown-state", "idle");
        set(element, "position", "fixed");
        set(element, "left", "0");
        set(element, "right", "0");
        set(element, "box-sizing", "border-box");
        set(element, "display", "flex");
        set(element, "align-items", "center");
        set(element, "justify-content", "center");
        set(element, "overflow", "hidden");
        set(element, "height", "0px");
        set(element, "z-index", "2147482999");
        const spinner = document.createElement("div");
        spinner.setAttribute("data-qchat-pulldown-spinner", "");
        set(spinner, "width", "20px");
        set(spinner, "height", "20px");
        set(spinner, "box-sizing", "border-box");
        set(spinner, "border", "2px solid currentColor");
        set(spinner, "border-top-color", "transparent");
        set(spinner, "border-radius", "50%");
        set(spinner, "animation", "qchat-chrome-spin 0.8s linear infinite");
        element.appendChild(spinner);
        root.appendChild(element);
        pullDown = element;
        ensureStyle();
      }
      set(pullDown, "top", hasNavigation ? ROOT_PADDING : SAFE_TOP);
      set(pullDown, "background", config.backgroundColor);
      set(pullDown, "color", config.textStyle === "light" ? "#ffffff" : "#000000");
      applyPullDownGeometry();
    }
    function removeToast() {
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (toast) {
        root.removeChild(toast);
        toast = null;
      }
    }
    function showToastOverlay(options2) {
      if (destroyed) return;
      removeToast();
      const element = document.createElement("div");
      element.setAttribute("data-qchat-toast", options2.icon);
      element.setAttribute("role", "status");
      element.setAttribute("aria-live", "polite");
      set(element, "position", "fixed");
      set(element, "top", "0");
      set(element, "left", "0");
      set(element, "right", "0");
      set(element, "bottom", "0");
      set(element, "display", "flex");
      set(element, "align-items", "center");
      set(element, "justify-content", "center");
      set(element, "pointer-events", "none");
      set(element, "z-index", "2147483002");
      const box = document.createElement("div");
      box.setAttribute("data-qchat-toast-box", "");
      set(box, "background", "rgba(0,0,0,0.7)");
      set(box, "color", "#ffffff");
      set(box, "border-radius", "10px");
      set(box, "padding", "16px 20px");
      set(box, "min-width", "96px");
      set(box, "max-width", "70%");
      set(box, "box-sizing", "border-box");
      set(box, "display", "flex");
      set(box, "flex-direction", "column");
      set(box, "align-items", "center");
      set(box, "gap", "8px");
      set(box, "text-align", "center");
      element.appendChild(box);
      const icon = document.createElement("div");
      icon.setAttribute("data-qchat-toast-icon", options2.icon);
      set(icon, "display", options2.icon === "none" ? "none" : "block");
      set(icon, "width", "36px");
      set(icon, "height", "36px");
      set(icon, "line-height", "36px");
      set(icon, "font-size", "34px");
      set(icon, "text-align", "center");
      if (options2.icon === "loading") {
        set(icon, "box-sizing", "border-box");
        set(icon, "width", "28px");
        set(icon, "height", "28px");
        set(icon, "border", "2px solid #ffffff");
        set(icon, "border-top-color", "transparent");
        set(icon, "border-radius", "50%");
        set(icon, "animation", "qchat-chrome-spin 0.8s linear infinite");
      } else if (options2.icon === "success") {
        icon.textContent = "\u2713";
      } else if (options2.icon === "error") {
        icon.textContent = "\u2715";
      }
      box.appendChild(icon);
      const title2 = document.createElement("div");
      title2.setAttribute("data-qchat-toast-title", "");
      title2.textContent = options2.title;
      set(title2, "font-size", "16px");
      set(title2, "line-height", "1.35");
      set(title2, "word-break", "break-word");
      box.appendChild(title2);
      root.appendChild(element);
      ensureStyle();
      toast = element;
      if (options2.duration > 0) {
        toastTimer = setTimeout(() => {
          toastTimer = null;
          removeToast();
        }, options2.duration);
      }
    }
    function hideToastOverlay() {
      removeToast();
    }
    function buildLoadingOverlay() {
      const element = document.createElement("div");
      element.setAttribute("data-qchat-loading", "");
      element.setAttribute("role", "status");
      element.setAttribute("aria-live", "polite");
      set(element, "position", "fixed");
      set(element, "top", "0");
      set(element, "left", "0");
      set(element, "right", "0");
      set(element, "bottom", "0");
      set(element, "display", "flex");
      set(element, "align-items", "center");
      set(element, "justify-content", "center");
      set(element, "z-index", "2147483002");
      const box = document.createElement("div");
      box.setAttribute("data-qchat-loading-box", "");
      set(box, "background", "rgba(0,0,0,0.7)");
      set(box, "color", "#ffffff");
      set(box, "border-radius", "10px");
      set(box, "padding", "16px 20px");
      set(box, "min-width", "104px");
      set(box, "max-width", "70%");
      set(box, "box-sizing", "border-box");
      set(box, "display", "flex");
      set(box, "flex-direction", "column");
      set(box, "align-items", "center");
      set(box, "gap", "10px");
      set(box, "text-align", "center");
      element.appendChild(box);
      const spinner = document.createElement("div");
      spinner.setAttribute("data-qchat-loading-spinner", "");
      set(spinner, "width", "24px");
      set(spinner, "height", "24px");
      set(spinner, "box-sizing", "border-box");
      set(spinner, "border", "2px solid #ffffff");
      set(spinner, "border-top-color", "transparent");
      set(spinner, "border-radius", "50%");
      set(spinner, "animation", "qchat-chrome-spin 0.8s linear infinite");
      box.appendChild(spinner);
      const title2 = document.createElement("div");
      title2.setAttribute("data-qchat-loading-title", "");
      set(title2, "font-size", "14px");
      set(title2, "line-height", "1.35");
      set(title2, "word-break", "break-word");
      box.appendChild(title2);
      root.appendChild(element);
      ensureStyle();
      loadingOverlay = element;
      loadingTitle = title2;
    }
    function showLoadingOverlay(options2) {
      if (destroyed) return;
      if (!loadingOverlay) buildLoadingOverlay();
      if (!loadingOverlay || !loadingTitle) return;
      set(loadingOverlay, "display", "flex");
      set(loadingOverlay, "background", options2.mask ? "rgba(0,0,0,0.15)" : "transparent");
      set(loadingOverlay, "pointer-events", options2.mask ? "auto" : "none");
      loadingTitle.textContent = options2.title;
      set(loadingTitle, "display", options2.title.length > 0 ? "block" : "none");
    }
    function hideLoadingOverlay() {
      if (loadingOverlay) {
        root.removeChild(loadingOverlay);
        loadingOverlay = null;
        loadingTitle = null;
      }
    }
    function darkTheme() {
      var _a, _b;
      return ((_b = (_a = document.documentElement).getAttribute) == null ? void 0 : _b.call(_a, "data-theme")) === "dark";
    }
    function closeModal(error) {
      if (modal) {
        root.removeChild(modal);
        modal = null;
      }
      const pending = pendingModal;
      pendingModal = null;
      if (!pending) return;
      if (error) pending.reject(error);
      else pending.resolve({ confirm: false, cancel: true });
    }
    function createDialogButton(label, action, color, borderLeft, dark) {
      const button = document.createElement("div");
      button.setAttribute("data-qchat-modal-action", action);
      button.setAttribute("role", "button");
      button.textContent = label;
      set(button, "flex", "1");
      set(button, "padding", "14px 8px");
      set(button, "text-align", "center");
      set(button, "font-size", "17px");
      set(button, "line-height", "1.2");
      set(button, "color", color);
      set(button, "cursor", "pointer");
      if (borderLeft) set(button, "border-left", "0.5px solid ".concat(dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)"));
      return button;
    }
    function showModalOverlay(options2) {
      if (destroyed) {
        return Promise.reject({ code: "VIEW_COMMAND_FAILED", message: "The view is closed." });
      }
      closeModal({ code: "VIEW_COMMAND_FAILED", message: "The modal was replaced by another call." });
      const dark = darkTheme();
      const surface = dark ? "#2c2c2c" : "#ffffff";
      const text = dark ? "#e5e5e5" : "#191919";
      const secondary = dark ? "#b2b2b2" : "#888888";
      const line = dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)";
      const overlay = document.createElement("div");
      overlay.setAttribute("data-qchat-modal", "");
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      set(overlay, "position", "fixed");
      set(overlay, "top", "0");
      set(overlay, "left", "0");
      set(overlay, "right", "0");
      set(overlay, "bottom", "0");
      set(overlay, "display", "flex");
      set(overlay, "align-items", "center");
      set(overlay, "justify-content", "center");
      set(overlay, "background", "rgba(0,0,0,0.5)");
      set(overlay, "z-index", "2147483003");
      const box = document.createElement("div");
      box.setAttribute("data-qchat-modal-box", "");
      set(box, "width", "80%");
      set(box, "max-width", "320px");
      set(box, "background", surface);
      set(box, "color", text);
      set(box, "border-radius", "12px");
      set(box, "overflow", "hidden");
      set(box, "display", "flex");
      set(box, "flex-direction", "column");
      set(box, "box-shadow", "0 12px 32px rgba(0,0,0,0.28)");
      overlay.appendChild(box);
      if (options2.title.length > 0) {
        const heading = document.createElement("div");
        heading.setAttribute("data-qchat-modal-title", "");
        heading.textContent = options2.title;
        set(heading, "padding", "24px 24px 0");
        set(heading, "font-size", "17px");
        set(heading, "font-weight", "600");
        set(heading, "line-height", "1.35");
        set(heading, "text-align", "center");
        set(heading, "word-break", "break-word");
        box.appendChild(heading);
      }
      if (options2.content.length > 0) {
        const body = document.createElement("div");
        body.setAttribute("data-qchat-modal-content", "");
        body.textContent = options2.content;
        set(body, "padding", "8px 24px 24px");
        set(body, "font-size", "15px");
        set(body, "line-height", "1.5");
        set(body, "color", options2.title.length > 0 ? secondary : text);
        set(body, "text-align", "center");
        set(body, "white-space", "pre-wrap");
        set(body, "word-break", "break-word");
        set(body, "max-height", "50vh");
        set(body, "overflow-y", "auto");
        box.appendChild(body);
      }
      const actions = document.createElement("div");
      actions.setAttribute("data-qchat-modal-actions", "");
      set(actions, "display", "flex");
      set(actions, "border-top", "0.5px solid ".concat(line));
      box.appendChild(actions);
      if (options2.showCancel) {
        const cancel = createDialogButton(options2.cancelText, "cancel", secondary, false, dark);
        cancel.addEventListener("click", () => {
          const pending = pendingModal;
          if (modal) {
            root.removeChild(modal);
            modal = null;
          }
          pendingModal = null;
          pending == null ? void 0 : pending.resolve({ confirm: false, cancel: true });
        });
        actions.appendChild(cancel);
      }
      const confirm = createDialogButton(options2.confirmText, "confirm", "#576B95", options2.showCancel, dark);
      confirm.addEventListener("click", () => {
        const pending = pendingModal;
        if (modal) {
          root.removeChild(modal);
          modal = null;
        }
        pendingModal = null;
        pending == null ? void 0 : pending.resolve({ confirm: true, cancel: false });
      });
      actions.appendChild(confirm);
      root.appendChild(overlay);
      ensureStyle();
      modal = overlay;
      return new Promise((resolve, reject) => {
        pendingModal = { resolve, reject };
      });
    }
    function closeSheet(error) {
      if (sheet) {
        root.removeChild(sheet);
        sheet = null;
      }
      const pending = pendingSheet;
      pendingSheet = null;
      if (!pending) return;
      if (error) pending.reject(error);
    }
    function showActionSheetOverlay(options2) {
      var _a;
      if (destroyed) {
        return Promise.reject({ code: "VIEW_COMMAND_FAILED", message: "The view is closed." });
      }
      closeSheet({ code: "VIEW_COMMAND_FAILED", message: "The action sheet was replaced by another call." });
      const dark = darkTheme();
      const surface = dark ? "#2c2c2c" : "#ffffff";
      const text = dark ? "#e5e5e5" : "#191919";
      const secondary = dark ? "#b2b2b2" : "#888888";
      const line = dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)";
      const overlay = document.createElement("div");
      overlay.setAttribute("data-qchat-sheet", "");
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      set(overlay, "position", "fixed");
      set(overlay, "top", "0");
      set(overlay, "left", "0");
      set(overlay, "right", "0");
      set(overlay, "bottom", "0");
      set(overlay, "display", "flex");
      set(overlay, "flex-direction", "column");
      set(overlay, "justify-content", "flex-end");
      set(overlay, "background", "rgba(0,0,0,0.5)");
      set(overlay, "z-index", "2147483003");
      overlay.addEventListener("click", () => closeSheet({ code: "API_CANCELLED", message: "The action sheet was dismissed." }));
      const panel = document.createElement("div");
      panel.setAttribute("data-qchat-sheet-panel", "");
      set(panel, "padding-bottom", "env(safe-area-inset-bottom, 0px)");
      set(panel, "background", surface);
      set(panel, "color", text);
      panel.addEventListener("click", (event) => event.stopPropagation());
      overlay.appendChild(panel);
      if (options2.alertText.length > 0) {
        const alert = document.createElement("div");
        alert.setAttribute("data-qchat-sheet-alert", "");
        alert.textContent = options2.alertText;
        set(alert, "padding", "14px 20px");
        set(alert, "font-size", "13px");
        set(alert, "line-height", "1.4");
        set(alert, "color", secondary);
        set(alert, "text-align", "center");
        set(alert, "border-bottom", "0.5px solid ".concat(line));
        set(alert, "word-break", "break-word");
        panel.appendChild(alert);
      }
      for (let index = 0; index < options2.itemList.length; index += 1) {
        const item = document.createElement("div");
        item.setAttribute("data-qchat-sheet-item", "");
        item.setAttribute("data-index", String(index));
        item.setAttribute("role", "button");
        item.textContent = options2.itemList[index];
        set(item, "padding", "15px 20px");
        set(item, "font-size", "17px");
        set(item, "line-height", "1.3");
        set(item, "text-align", "center");
        set(item, "color", (_a = options2.itemColor) != null ? _a : text);
        set(item, "cursor", "pointer");
        set(item, "border-bottom", "0.5px solid ".concat(line));
        set(item, "word-break", "break-word");
        item.addEventListener("click", () => {
          const pending = pendingSheet;
          if (sheet) {
            root.removeChild(sheet);
            sheet = null;
          }
          pendingSheet = null;
          pending == null ? void 0 : pending.resolve({ tapIndex: index });
        });
        panel.appendChild(item);
      }
      const cancel = document.createElement("div");
      cancel.setAttribute("data-qchat-sheet-cancel", "");
      cancel.setAttribute("role", "button");
      cancel.textContent = "Cancel";
      set(cancel, "margin-top", "8px");
      set(cancel, "padding", "15px 20px");
      set(cancel, "font-size", "17px");
      set(cancel, "line-height", "1.3");
      set(cancel, "text-align", "center");
      set(cancel, "color", secondary);
      set(cancel, "cursor", "pointer");
      cancel.addEventListener("click", () => closeSheet({ code: "API_CANCELLED", message: "The action sheet was dismissed." }));
      panel.appendChild(cancel);
      root.appendChild(overlay);
      ensureStyle();
      sheet = overlay;
      return new Promise((resolve, reject) => {
        pendingSheet = { resolve, reject };
      });
    }
    function dismissOverlays() {
      closeModal({ code: "VIEW_COMMAND_FAILED", message: "The page changed before the modal was answered." });
      closeSheet({ code: "VIEW_COMMAND_FAILED", message: "The page changed before an item was chosen." });
    }
    function render() {
      if (destroyed) return;
      const navigation = navigationFor(base, meta);
      const tabs = visibleTabBar(base);
      renderNavigation(navigation);
      renderTabBar(tabs, navigation !== null);
      renderPullDown(visiblePullDown(base), navigation !== null);
      setPageInsets(navigation !== null, tabs);
    }
    function clearAll() {
      renderNavigation(null);
      renderTabBar(null, false);
      removePullDown();
      removeToast();
      hideLoadingOverlay();
      setPageInsets(false, null);
    }
    return {
      apply(chrome) {
        if (!validateViewChrome(chrome)) throw new Error("invalid view chrome");
        base = chrome;
        meta = null;
        render();
      },
      applyPageMeta(next) {
        meta = next;
        render();
      },
      resetPageMeta() {
        meta = null;
        render();
      },
      setPullDown(distance, refreshing) {
        var _a;
        if (destroyed) return;
        if (((_a = base.pullDown) != null ? _a : null) === null) return;
        pullDistance = Number.isFinite(distance) ? Math.max(0, Math.min(200, Math.round(distance))) : 0;
        pullRefreshing = refreshing;
        applyPullDownGeometry();
      },
      showToast(toast2) {
        showToastOverlay(toast2);
      },
      hideToast() {
        hideToastOverlay();
      },
      showLoading(loading2) {
        showLoadingOverlay(loading2);
      },
      hideLoading() {
        hideLoadingOverlay();
      },
      showModal(modal2) {
        return showModalOverlay(modal2);
      },
      showActionSheet(sheet2) {
        return showActionSheetOverlay(sheet2);
      },
      dismissOverlays() {
        dismissOverlays();
      },
      clear() {
        base = { navigation: null, tabBar: null };
        meta = null;
        dismissOverlays();
        clearAll();
      },
      destroy() {
        destroyed = true;
        dismissOverlays();
        clearAll();
        if (style) {
          styleHost == null ? void 0 : styleHost.removeChild(style);
          style = null;
          styleHost = null;
        }
      }
    };
  }

  // src/client.ts
  var PAGE_ID = /^p[0-9]{1,9}$/;
  var BINDING_KEYS = ["appId", "sessionId", "pageId"];
  function isViewBinding(value) {
    if (!isRecord(value)) return false;
    if (!hasOnlyKeys(value, BINDING_KEYS)) return false;
    return isNonEmptyString(value.appId, 128) && isNonEmptyString(value.sessionId, 128) && isNonEmptyString(value.pageId, 128) && PAGE_ID.test(value.pageId);
  }
  function createViewClient(options) {
    var _a, _b, _c, _d, _e, _f, _g;
    if (!isViewBinding(options.binding)) throw new Error("invalid view binding");
    const binding = {
      appId: options.binding.appId,
      sessionId: options.binding.sessionId,
      pageId: options.binding.pageId
    };
    const adapter = createBrowserDomAdapter(options.document, options.root);
    let destroyed = false;
    let transportLost = false;
    let styleElement = null;
    let activePageMetaToken = null;
    let pageStyleApplied = false;
    const pendingNavigations = /* @__PURE__ */ new Map();
    let navigatorSeq = 0;
    function send(message) {
      if (destroyed || transportLost) return false;
      try {
        options.send(message);
        return true;
      } catch (e) {
        transportLost = true;
        return false;
      }
    }
    function envelope(event, payload) {
      return {
        v: BRIDGE_VERSION,
        kind: "event",
        appId: binding.appId,
        sessionId: binding.sessionId,
        pageId: binding.pageId,
        event,
        payload
      };
    }
    function reject(error) {
      send(envelope(VIEW_ERROR_EVENT, { code: error.code, message: error.message }));
      return { ok: false, error };
    }
    function closed(message = "The page is closed.") {
      return { ok: false, error: miniAppError("BRIDGE_PAGE_CLOSED", message) };
    }
    const renderer = createViewRenderer(adapter, {
      now: options.now,
      maxNodes: options.maxNodes,
      onEvent(event) {
        send(
          envelope(VIEW_INPUT_EVENT, {
            handler: event.handler,
            type: event.type,
            detail: event.detail,
            dataset: event.dataset,
            ...event.target ? { target: event.target } : {},
            ...event.currentTarget ? { currentTarget: event.currentTarget } : {},
            ...event.mark ? { mark: event.mark } : {},
            catch: event.catch,
            timeStamp: event.timeStamp,
            ...event.touches ? { touches: event.touches } : {},
            ...event.changedTouches ? { changedTouches: event.changedTouches } : {}
          })
        );
      }
    });
    const session = createRenderSession(renderer);
    const chromeController = createViewChrome(options.document, options.root, {
      onBack: () => handleNavigator({ url: "", openType: "navigateBack", delta: 1, target: "self" }),
      onHome: (route) => handleNavigator({ url: route, openType: "reLaunch", delta: 1, target: "self" }),
      onTabTap: (index) => send(
        envelope(VIEW_INPUT_EVENT, {
          handler: TAB_BAR_EVENT_HANDLER,
          type: "tab",
          detail: { index },
          dataset: {},
          catch: false,
          timeStamp: options.now ? options.now() : Date.now()
        })
      )
    });
    let lastPageScrollTop = 0;
    let reachedBottom = false;
    const PULL_DOWN_DAMPING = 0.5;
    const PULL_DOWN_MAX = 120;
    let pullDownEnabled = false;
    let pullStartY = null;
    let pullDistance = 0;
    let pullRefreshing = false;
    const scrollTargetIsWindow = options.window !== void 0 && typeof options.window.addEventListener === "function";
    const scrollTarget = scrollTargetIsWindow && options.window ? options.window : options.root;
    function pageScrollTop() {
      var _a2, _b2, _c2, _d2, _e2;
      return Math.max(
        0,
        Math.round((_e2 = (_d2 = (_c2 = (_a2 = options.window) == null ? void 0 : _a2.scrollY) != null ? _c2 : (_b2 = options.window) == null ? void 0 : _b2.pageYOffset) != null ? _d2 : options.root.scrollTop) != null ? _e2 : 0)
      );
    }
    function pageViewportHeight() {
      var _a2, _b2, _c2;
      return (_c2 = (_b2 = (_a2 = options.window) == null ? void 0 : _a2.innerHeight) != null ? _b2 : options.root.clientHeight) != null ? _c2 : 0;
    }
    function pageContentHeight() {
      var _a2, _b2;
      return (_b2 = (_a2 = options.root.scrollHeight) != null ? _a2 : options.document.documentElement.scrollHeight) != null ? _b2 : 0;
    }
    function sendPageLifecycle(handler, arg) {
      if (destroyed || transportLost || session.pageId() === null) return;
      send(
        envelope(VIEW_INPUT_EVENT, {
          handler,
          type: handler === "onReachBottom" ? "reachbottom" : handler === "onResize" ? "resize" : handler === "onPullDownRefresh" ? "pulldownrefresh" : "scroll",
          detail: arg,
          dataset: {},
          catch: false,
          timeStamp: options.now ? options.now() : Date.now()
        })
      );
    }
    function handlePageScroll() {
      const top = pageScrollTop();
      if (top !== lastPageScrollTop) {
        lastPageScrollTop = top;
        sendPageLifecycle("onPageScroll", { scrollTop: top });
      }
      const content = pageContentHeight();
      const atBottom = content > 0 && top + pageViewportHeight() >= content - 50;
      if (atBottom && !reachedBottom) {
        reachedBottom = true;
        sendPageLifecycle("onReachBottom", {});
      } else if (!atBottom) {
        reachedBottom = false;
      }
    }
    function handlePageResize() {
      var _a2, _b2, _c2, _d2, _e2, _f2;
      sendPageLifecycle("onResize", {
        size: {
          windowWidth: (_c2 = (_b2 = (_a2 = options.window) == null ? void 0 : _a2.innerWidth) != null ? _b2 : options.root.clientWidth) != null ? _c2 : 0,
          windowHeight: (_f2 = (_e2 = (_d2 = options.window) == null ? void 0 : _d2.innerHeight) != null ? _e2 : options.root.clientHeight) != null ? _f2 : 0
        }
      });
    }
    function pointY(event) {
      var _a2, _b2, _c2;
      const touch = (_c2 = (_a2 = event.touches) == null ? void 0 : _a2[0]) != null ? _c2 : (_b2 = event.changedTouches) == null ? void 0 : _b2[0];
      if (touch && typeof touch.clientY === "number") return touch.clientY;
      return typeof event.clientY === "number" ? event.clientY : null;
    }
    function setPullDown(distance, refreshing) {
      pullDistance = distance;
      pullRefreshing = refreshing;
      chromeController.setPullDown(distance, refreshing);
    }
    function resetPullDown() {
      pullStartY = null;
      setPullDown(0, false);
    }
    function handlePullStart(event) {
      if (!pullDownEnabled || pullRefreshing) return;
      const y = pointY(event);
      if (y === null || pageScrollTop() > 0) return;
      pullStartY = y;
    }
    function handlePullMove(event) {
      var _a2;
      if (!pullDownEnabled || pullRefreshing || pullStartY === null) return;
      if (pageScrollTop() > 0) {
        pullStartY = null;
        setPullDown(0, false);
        return;
      }
      const y = pointY(event);
      if (y === null) return;
      const delta = y - pullStartY;
      if (delta <= 0) {
        setPullDown(0, false);
        return;
      }
      setPullDown(Math.min(PULL_DOWN_MAX, Math.round(delta * PULL_DOWN_DAMPING)), false);
      (_a2 = event.preventDefault) == null ? void 0 : _a2.call(event);
    }
    function handlePullEnd() {
      if (!pullDownEnabled || pullStartY === null) return;
      pullStartY = null;
      if (pullDistance < PULL_DOWN_THRESHOLD) {
        setPullDown(0, false);
        return;
      }
      setPullDown(PULL_DOWN_THRESHOLD, true);
      sendPageLifecycle("onPullDownRefresh", {});
    }
    (_a = scrollTarget.addEventListener) == null ? void 0 : _a.call(scrollTarget, "scroll", handlePageScroll);
    (_b = scrollTarget.addEventListener) == null ? void 0 : _b.call(scrollTarget, "touchstart", handlePullStart);
    (_c = scrollTarget.addEventListener) == null ? void 0 : _c.call(scrollTarget, "touchmove", handlePullMove);
    (_d = scrollTarget.addEventListener) == null ? void 0 : _d.call(scrollTarget, "touchend", handlePullEnd);
    (_e = scrollTarget.addEventListener) == null ? void 0 : _e.call(scrollTarget, "touchcancel", handlePullEnd);
    if (scrollTargetIsWindow) (_g = (_f = options.window) == null ? void 0 : _f.addEventListener) == null ? void 0 : _g.call(_f, "resize", handlePageResize);
    function applyRender(payload) {
      var _a2;
      if (!validateRenderPayload(payload)) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The render payload is invalid."));
      }
      const drawn = (_a2 = session.pageId()) != null ? _a2 : binding.pageId;
      if (payload.pageId !== drawn && payload.update.kind !== "tree") {
        return reject(miniAppError("BRIDGE_PAGE_MISMATCH", "The render payload is bound to another page."));
      }
      if (payload.update.kind === "tree" && payload.pageId !== session.pageId()) resetPageMeta(false);
      if (payload.update.kind === "tree") {
        lastPageScrollTop = 0;
        reachedBottom = false;
        resetPullDown();
        chromeController.hideToast();
        chromeController.hideLoading();
        chromeController.dismissOverlays();
      }
      let status;
      try {
        status = session.apply(payload);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "The render payload was rejected.";
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", message));
      }
      if (payload.css !== void 0 && status !== "ignored") applyPageStyle(payload.css);
      return { ok: true, status };
    }
    function applyPageStyle(css) {
      if (styleElement === null) {
        styleElement = options.document.getElementById(VIEW_STYLE_ID);
        if (styleElement === null) {
          styleElement = options.document.createElement("style");
          styleElement.setAttribute("id", VIEW_STYLE_ID);
          options.document.documentElement.appendChild(styleElement);
        }
      }
      styleElement.textContent = css;
    }
    function resetPageMeta(notifyHost) {
      var _a2, _b2;
      activePageMetaToken = null;
      chromeController.resetPageMeta();
      const page = options.document.documentElement;
      page.removeAttribute("data-background-text-style");
      page.removeAttribute("data-navigation-style");
      (_a2 = page.style) == null ? void 0 : _a2.setProperty("background-color", "");
      (_b2 = page.style) == null ? void 0 : _b2.setProperty("font-size", "");
      if (pageStyleApplied) {
        options.root.removeAttribute("style");
        pageStyleApplied = false;
      }
      if (notifyHost) sendPageMeta(null);
    }
    function applyPageMeta(meta) {
      var _a2, _b2, _c2, _d2;
      const page = options.document.documentElement;
      if (meta.backgroundColor !== void 0) (_a2 = page.style) == null ? void 0 : _a2.setProperty("background-color", meta.backgroundColor);
      else (_b2 = page.style) == null ? void 0 : _b2.setProperty("background-color", "");
      if (meta.rootFontSize !== void 0) (_c2 = page.style) == null ? void 0 : _c2.setProperty("font-size", meta.rootFontSize);
      else (_d2 = page.style) == null ? void 0 : _d2.setProperty("font-size", "");
      if (meta.backgroundTextStyle !== void 0) page.setAttribute("data-background-text-style", meta.backgroundTextStyle);
      else page.removeAttribute("data-background-text-style");
      if (meta.navigationStyle !== void 0) page.setAttribute("data-navigation-style", meta.navigationStyle);
      else page.removeAttribute("data-navigation-style");
      if (meta.pageStyle !== void 0) {
        options.root.setAttribute("style", meta.pageStyle);
        pageStyleApplied = true;
      } else if (pageStyleApplied) {
        options.root.removeAttribute("style");
        pageStyleApplied = false;
      }
      chromeController.applyPageMeta(meta);
    }
    function sendPageMeta(meta) {
      send(
        envelope(VIEW_INPUT_EVENT, {
          handler: PAGE_META_EVENT_HANDLER,
          type: "page-meta",
          detail: { meta },
          dataset: {},
          catch: false,
          timeStamp: options.now ? options.now() : Date.now()
        })
      );
    }
    function handlePageMeta(detail) {
      if (!isRecord(detail)) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "A page-meta event needs a token and a snapshot."));
      }
      const token = detail.token;
      if (typeof token !== "string" || token.length === 0 || token.length > 64) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "A page-meta token is invalid."));
      }
      if (detail.meta === null) {
        if (token !== activePageMetaToken) return { ok: true, status: "ignored" };
        resetPageMeta(true);
        return { ok: true, status: "meta" };
      }
      if (!validatePageMeta(detail.meta)) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The page-meta snapshot is invalid."));
      }
      activePageMetaToken = token;
      applyPageMeta(detail.meta);
      sendPageMeta(detail.meta);
      return { ok: true, status: "meta" };
    }
    function handleNavigator(detail) {
      var _a2;
      const source = isRecord(detail) ? detail : {};
      const request = {
        url: typeof source.url === "string" ? source.url : "",
        openType: source.openType,
        delta: typeof source.delta === "number" ? source.delta : 1,
        target: (_a2 = source.target) != null ? _a2 : "self"
      };
      if (!validateNavigatorRequest(request)) {
        return Promise.resolve({
          ok: false,
          errMsg: "navigator:fail invalid request",
          error: { code: "API_INVALID_ARGUMENT", message: "The navigator request is invalid." }
        });
      }
      navigatorSeq += 1;
      const requestId = "n".concat(navigatorSeq);
      return new Promise((resolve) => {
        pendingNavigations.set(requestId, resolve);
        const sent = send(
          envelope(VIEW_INPUT_EVENT, {
            handler: NAVIGATOR_EVENT_HANDLER,
            type: "navigator",
            detail: { requestId, ...request },
            dataset: {},
            catch: false,
            timeStamp: options.now ? options.now() : Date.now()
          })
        );
        if (!sent) {
          pendingNavigations.delete(requestId);
          resolve({
            ok: false,
            errMsg: "navigator:fail bridge closed",
            error: { code: "BRIDGE_PAGE_CLOSED", message: "The host bridge is gone." }
          });
        }
      });
    }
    function failPendingNavigations(message) {
      for (const [requestId, resolve] of pendingNavigations) {
        pendingNavigations.delete(requestId);
        resolve({
          ok: false,
          errMsg: "navigator:fail ".concat(message),
          error: { code: "BRIDGE_PAGE_CLOSED", message }
        });
      }
    }
    const TARGET = /^[A-Za-z0-9_.:-]{1,128}$/;
    function findTarget(target) {
      var _a2, _b2, _c2, _d2, _e2, _f2;
      const pageRoot = options.root;
      if (target.length === 0) {
        return (_b2 = (_a2 = pageRoot.querySelector) == null ? void 0 : _a2.call(pageRoot, "wx-camera")) != null ? _b2 : null;
      }
      if (!TARGET.test(target)) return null;
      const byId = options.document.getElementById(target);
      if (byId !== null) return byId;
      return (_f2 = (_e2 = (_c2 = pageRoot.querySelector) == null ? void 0 : _c2.call(pageRoot, "#".concat(target))) != null ? _e2 : (_d2 = pageRoot.querySelector) == null ? void 0 : _d2.call(pageRoot, '[canvas-id="'.concat(target, '"]'))) != null ? _f2 : null;
    }
    const offscreenCanvases = /* @__PURE__ */ new Map();
    function findOffscreenTarget(command) {
      var _a2;
      const existing = offscreenCanvases.get(command.target);
      if (existing !== void 0) return existing;
      const factory = (_a2 = options.window) == null ? void 0 : _a2.__qchatOffscreenCanvas;
      if (typeof factory !== "function") return null;
      const width = command.width;
      const height = command.height;
      if (typeof width !== "number" || typeof height !== "number") return null;
      const created = factory(command.target, width, height);
      if (typeof created !== "object" || created === null) return null;
      const element = created;
      offscreenCanvases.set(command.target, element);
      return element;
    }
    function describeNode(node, fields) {
      var _a2, _b2, _c2, _d2, _e2, _f2, _g2;
      const result = {};
      const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
      const width = rect ? rect.width : (_a2 = node.clientWidth) != null ? _a2 : 0;
      const height = rect ? rect.height : (_b2 = node.clientHeight) != null ? _b2 : 0;
      if (fields.id === true) result.id = (_d2 = (_c2 = node.getAttribute) == null ? void 0 : _c2.call(node, "id")) != null ? _d2 : "";
      if (fields.dataset === true) result.dataset = (_e2 = node.dataset) != null ? _e2 : {};
      if (fields.rect === true || fields.size === true) {
        result.left = rect ? rect.left : 0;
        result.top = rect ? rect.top : 0;
        result.right = rect ? rect.left + rect.width : width;
        result.bottom = rect ? rect.top + rect.height : height;
        result.width = width;
        result.height = height;
      }
      if (fields.scrollOffset === true) {
        result.scrollLeft = 0;
        result.scrollTop = 0;
      }
      if (fields.node === true) {
        result.tag = ((_f2 = node.tagName) != null ? _f2 : "").toLowerCase();
        const canvasId = (_g2 = node.getAttribute) == null ? void 0 : _g2.call(node, "canvas-id");
        if (typeof canvasId === "string" && canvasId.length > 0) result.canvasId = canvasId;
        const describe = node.__qchatDescribe;
        if (typeof describe === "function") {
          const info = describe();
          result.nodeWidth = info.width;
          result.nodeHeight = info.height;
        }
      }
      return result;
    }
    function describeViewport(fields) {
      var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h, _i, _j, _k, _l, _m, _n;
      const root = options.root;
      const width = (_c2 = (_b2 = (_a2 = options.window) == null ? void 0 : _a2.innerWidth) != null ? _b2 : root.clientWidth) != null ? _c2 : 0;
      const height = (_f2 = (_e2 = (_d2 = options.window) == null ? void 0 : _d2.innerHeight) != null ? _e2 : root.clientHeight) != null ? _f2 : 0;
      const scrollLeft = (_i = (_h = (_g2 = options.window) == null ? void 0 : _g2.scrollX) != null ? _h : root.scrollLeft) != null ? _i : 0;
      const scrollTop = (_n = (_m = (_l = (_j = options.window) == null ? void 0 : _j.scrollY) != null ? _l : (_k = options.window) == null ? void 0 : _k.pageYOffset) != null ? _m : root.scrollTop) != null ? _n : 0;
      const result = {};
      if (fields.rect === true || fields.size === true) {
        result.left = 0;
        result.top = 0;
        result.right = width;
        result.bottom = height;
        result.width = width;
        result.height = height;
      }
      if (fields.scrollOffset === true) {
        result.scrollLeft = scrollLeft;
        result.scrollTop = scrollTop;
      }
      return result;
    }
    function runQuery(params) {
      var _a2, _b2, _c2;
      const fields = isRecord(params.fields) ? params.fields : {};
      if (params.viewport === true) {
        return { ok: true, result: { items: [describeViewport(fields)] } };
      }
      const selector = params.selector;
      if (typeof selector !== "string" || selector.length === 0 || selector.length > 512) {
        return { ok: false, error: { code: "VIEW_INVALID_QUERY", message: "A query needs a selector." } };
      }
      const all = params.all === true;
      const pageRoot = options.root;
      let nodes = [];
      if (all) {
        const list = (_a2 = pageRoot.querySelectorAll) == null ? void 0 : _a2.call(pageRoot, selector);
        nodes = list ? Array.from(list) : [];
      } else {
        const node = (_c2 = (_b2 = pageRoot.querySelector) == null ? void 0 : _b2.call(pageRoot, selector)) != null ? _c2 : null;
        if (node !== null) nodes = [node];
      }
      return { ok: true, result: { items: nodes.map((node) => describeNode(node, fields)) } };
    }
    function commandError(cause) {
      if (isRecord(cause) && typeof cause.code === "string" && typeof cause.message === "string") {
        return { code: cause.code, message: cause.message };
      }
      if (cause instanceof Error) return { code: "VIEW_COMMAND_FAILED", message: cause.message.slice(0, 2048) };
      return { code: "VIEW_COMMAND_FAILED", message: String(cause).slice(0, 2048) };
    }
    function collectTextNodes(node, output) {
      const children = node.childNodes;
      if (!children) return;
      for (let index = 0; index < children.length; index += 1) {
        const child = children[index];
        if (typeof child.data === "string") {
          output.push(child);
          continue;
        }
        collectTextNodes(child, output);
      }
    }
    function runTextCommand(command) {
      var _a2, _b2, _c2, _d2;
      const params = command.params;
      const start = params.start;
      const end = params.end;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
        return {
          ok: false,
          error: {
            code: "VIEW_TEXT_RANGE_INVALID",
            message: "getBoxesForRange needs integers with end >= start >= 0."
          }
        };
      }
      const from = start;
      const to = end;
      const element = findTarget(command.target);
      if (element === null) {
        return { ok: false, error: { code: "VIEW_TARGET_MISSING", message: "No text node matches ".concat(command.target, ".") } };
      }
      const texts = [];
      collectTextNodes(element, texts);
      let length = 0;
      for (let index = 0; index < texts.length; index += 1) length += texts[index].data.length;
      if (from > length || to > length) {
        return {
          ok: false,
          error: { code: "VIEW_TEXT_RANGE_INVALID", message: "The range is outside the text content." }
        };
      }
      if (from === to || texts.length === 0) return { ok: true, result: { boxes: [] } };
      const range = (_b2 = (_a2 = options.document).createRange) == null ? void 0 : _b2.call(_a2);
      if (!range || typeof range.getClientRects !== "function") {
        return {
          ok: false,
          error: { code: "VIEW_TARGET_UNSUPPORTED", message: "This WebView cannot measure text ranges." }
        };
      }
      const point = (offset) => {
        let remaining = offset;
        for (let index = 0; index < texts.length; index += 1) {
          if (remaining <= texts[index].data.length) return { node: texts[index], offset: remaining };
          remaining -= texts[index].data.length;
        }
        throw new Error("text offset is outside the content");
      };
      try {
        const begin = point(from);
        const finish = point(to);
        range.setStart(begin.node, begin.offset);
        range.setEnd(finish.node, finish.offset);
      } catch (e) {
        return {
          ok: false,
          error: { code: "VIEW_TEXT_RANGE_INVALID", message: "The range could not be applied to this text." }
        };
      }
      const rects = range.getClientRects();
      const lines = [];
      for (let index = 0; index < rects.length; index += 1) {
        const rect = rects[index];
        if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top) || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) {
          continue;
        }
        if (rect.width <= 0 && rect.height <= 0) continue;
        const right = (_c2 = rect.right) != null ? _c2 : rect.left + rect.width;
        const bottom = (_d2 = rect.bottom) != null ? _d2 : rect.top + rect.height;
        const line = lines.find((box) => Math.abs(box.top - rect.top) <= 0.5);
        if (line === void 0) {
          lines.push({ left: rect.left, top: rect.top, right, bottom });
        } else {
          line.left = Math.min(line.left, rect.left);
          line.top = Math.min(line.top, rect.top);
          line.right = Math.max(line.right, right);
          line.bottom = Math.max(line.bottom, bottom);
        }
      }
      return {
        ok: true,
        result: {
          boxes: lines.map((box) => ({
            left: box.left,
            top: box.top,
            width: box.right - box.left,
            height: box.bottom - box.top
          }))
        }
      };
    }
    function runPageCommand(command) {
      var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h, _i, _j, _k, _l, _m, _n;
      if (command.command === "startPullDownRefresh") {
        setPullDown(PULL_DOWN_THRESHOLD, true);
        return { ok: true, result: {} };
      }
      if (command.command === "stopPullDownRefresh") {
        resetPullDown();
        return { ok: true, result: {} };
      }
      if (command.command !== "scrollTo") {
        return { ok: false, error: { code: "VIEW_TARGET_UNSUPPORTED", message: "page command ".concat(command.command, " is not supported.") } };
      }
      const params = command.params;
      let x = typeof params.scrollLeft === "number" && Number.isFinite(params.scrollLeft) ? params.scrollLeft : 0;
      let y = typeof params.scrollTop === "number" && Number.isFinite(params.scrollTop) ? params.scrollTop : 0;
      if (typeof params.selector === "string" && params.selector.length > 0) {
        const node = (_c2 = (_b2 = (_a2 = options.root).querySelector) == null ? void 0 : _b2.call(_a2, params.selector)) != null ? _c2 : null;
        if (node === null) {
          return { ok: false, error: { code: "VIEW_TARGET_MISSING", message: "No element matches ".concat(params.selector, ".") } };
        }
        const rect = (_d2 = node.getBoundingClientRect) == null ? void 0 : _d2.call(node);
        const current = (_i = (_h = (_g2 = (_e2 = options.window) == null ? void 0 : _e2.scrollY) != null ? _g2 : (_f2 = options.window) == null ? void 0 : _f2.pageYOffset) != null ? _h : options.root.scrollTop) != null ? _i : 0;
        y = ((_j = rect == null ? void 0 : rect.top) != null ? _j : 0) + current;
        x = ((_k = rect == null ? void 0 : rect.left) != null ? _k : 0) + ((_m = (_l = options.window) == null ? void 0 : _l.scrollX) != null ? _m : 0);
      }
      if (typeof ((_n = options.window) == null ? void 0 : _n.scrollTo) === "function") {
        options.window.scrollTo(x, y);
        return { ok: true, result: {} };
      }
      try {
        if (options.root.scrollTop !== void 0) options.root.scrollTop = y;
        if (options.root.scrollLeft !== void 0) options.root.scrollLeft = x;
      } catch (e) {
        return { ok: false, error: { code: "VIEW_TARGET_UNSUPPORTED", message: "The page cannot scroll." } };
      }
      return { ok: true, result: {} };
    }
    const OVERLAY_ICONS = /* @__PURE__ */ new Set(["success", "error", "loading", "none"]);
    const HEX_COLOR2 = /^#[0-9a-fA-F]{6}$/;
    function overlayFailure(message) {
      return { ok: false, error: { code: "VIEW_COMMAND_FAILED", message } };
    }
    function optionalText(value, max) {
      if (value === void 0) return "";
      if (typeof value !== "string" || value.length > max) return null;
      return value;
    }
    function runOverlayCommand(command) {
      if (command.command === "hideToast") {
        chromeController.hideToast();
        return Promise.resolve({ ok: true, result: {} });
      }
      if (command.command === "hideLoading") {
        chromeController.hideLoading();
        return Promise.resolve({ ok: true, result: {} });
      }
      if (command.command === "showToast") {
        const title = command.params.title;
        if (typeof title !== "string" || title.length === 0 || title.length > 128) {
          return Promise.resolve(overlayFailure("title must be 1-128 characters."));
        }
        const rawIcon = command.params.icon;
        const icon = typeof rawIcon === "string" && OVERLAY_ICONS.has(rawIcon) ? rawIcon : "success";
        const rawDuration = command.params.duration;
        const duration = rawDuration === void 0 ? 1500 : typeof rawDuration === "number" && Number.isInteger(rawDuration) && rawDuration >= 0 && rawDuration <= 1e4 ? rawDuration : null;
        if (duration === null) {
          return Promise.resolve(overlayFailure("duration must be 0-10000 ms."));
        }
        chromeController.showToast({ title, icon, duration });
        return Promise.resolve({ ok: true, result: {} });
      }
      if (command.command === "showLoading") {
        const title = command.params.title;
        if (typeof title !== "string" || title.length === 0 || title.length > 64) {
          return Promise.resolve(overlayFailure("title must be 1-64 characters."));
        }
        chromeController.showLoading({ title, mask: command.params.mask === true });
        return Promise.resolve({ ok: true, result: {} });
      }
      if (command.command === "showModal") {
        const title = optionalText(command.params.title, 64);
        const content = optionalText(command.params.content, 512);
        const confirmText = command.params.confirmText === void 0 ? "OK" : optionalText(command.params.confirmText, 8);
        const cancelText = command.params.cancelText === void 0 ? "Cancel" : optionalText(command.params.cancelText, 8);
        if (title === null || content === null || confirmText === null || cancelText === null) {
          return Promise.resolve(overlayFailure("title/content/confirmText/cancelText are invalid."));
        }
        const showCancel = command.params.showCancel !== false;
        return chromeController.showModal({ title, content, showCancel, confirmText, cancelText }).then(
          (result) => ({ ok: true, result: { confirm: result.confirm, cancel: result.cancel } }),
          (cause) => overlayFailure(errorMessageOf(cause, "The modal could not be answered."))
        );
      }
      if (command.command === "showActionSheet") {
        const rawItems = command.params.itemList;
        if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 6) {
          return Promise.resolve(overlayFailure("itemList must contain 1-6 labels."));
        }
        const itemList = [];
        for (const item of rawItems) {
          if (typeof item !== "string" || item.length === 0 || item.length > 64) {
            return Promise.resolve(overlayFailure("every itemList label must be 1-64 characters."));
          }
          itemList.push(item);
        }
        const rawColor = command.params.itemColor;
        if (rawColor !== void 0 && (typeof rawColor !== "string" || !HEX_COLOR2.test(rawColor))) {
          return Promise.resolve(overlayFailure("itemColor must be #RRGGBB."));
        }
        const alertText = optionalText(command.params.alertText, 128);
        if (alertText === null) return Promise.resolve(overlayFailure("alertText is too long."));
        return chromeController.showActionSheet({ itemList, itemColor: rawColor != null ? rawColor : null, alertText }).then(
          (result) => ({ ok: true, result: { tapIndex: result.tapIndex } }),
          (cause) => {
            const code = typeof cause.code === "string" && (cause.code === "API_CANCELLED" || cause.code === "VIEW_COMMAND_FAILED") ? cause.code : "VIEW_COMMAND_FAILED";
            return { ok: false, error: { code, message: errorMessageOf(cause, "The action sheet was dismissed.") } };
          }
        );
      }
      return Promise.resolve(overlayFailure("unknown overlay command ".concat(command.command, ".")));
    }
    function errorMessageOf(cause, fallback) {
      return isRecord(cause) && typeof cause.message === "string" ? cause.message : fallback;
    }
    function readUserAgent() {
      if (typeof options.userAgent === "string") return options.userAgent;
      const nav = globalThis.navigator;
      return nav && typeof nav.userAgent === "string" ? nav.userAgent : "";
    }
    function base64OfBytes(bytes) {
      const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      let output = "";
      for (let index = 0; index < bytes.length; index += 3) {
        const first = bytes[index];
        const second = index + 1 < bytes.length ? bytes[index + 1] : 0;
        const third = index + 2 < bytes.length ? bytes[index + 2] : 0;
        const chunk = first << 16 | second << 8 | third;
        output += table[chunk >> 18 & 63] + table[chunk >> 12 & 63] + (index + 1 < bytes.length ? table[chunk >> 6 & 63] : "=") + (index + 2 < bytes.length ? table[chunk & 63] : "=");
      }
      return output;
    }
    async function runRandomValuesCommand(command) {
      if (command.command !== "randomValues") {
        return overlayFailure("unknown system command ".concat(command.command, "."));
      }
      const length = command.params.length;
      if (typeof length !== "number" || !Number.isInteger(length) || length < 1 || length > 262144) {
        return overlayFailure("length must be an integer between 1 and 262144.");
      }
      const crypto = globalThis.crypto;
      if (!crypto || typeof crypto.getRandomValues !== "function") {
        return {
          ok: false,
          error: { code: "API_UNSUPPORTED", message: "This WebView has no cryptographic random source." }
        };
      }
      try {
        const bytes = new Uint8Array(length);
        crypto.getRandomValues.call(crypto, bytes);
        return { ok: true, result: { randomValues: base64OfBytes(bytes) } };
      } catch (cause) {
        return {
          ok: false,
          error: { code: "API_FAILED", message: errorMessageOf(cause, "The WebView could not generate random values.") }
        };
      }
    }
    async function runFontCommand(command) {
      if (command.command !== "loadFontFace") {
        return overlayFailure("unknown font command ".concat(command.command, "."));
      }
      const family = command.params.family;
      if (typeof family !== "string" || family.length === 0 || family.length > 128) {
        return overlayFailure("family must be 1-128 characters.");
      }
      const source = command.params.source;
      if (typeof source !== "string" || source.length === 0 || source.length > 1048576) {
        return overlayFailure("source must be a non-empty string.");
      }
      let desc;
      if (command.params.desc !== void 0) {
        if (!isRecord(command.params.desc)) return overlayFailure("desc must be an object.");
        desc = {};
        for (const [key, value] of Object.entries(command.params.desc)) {
          if (typeof value !== "string") return overlayFailure("desc.".concat(key, " must be a string."));
          desc[key] = value;
        }
      }
      const fontFace = globalThis.FontFace;
      const fonts = options.document.fonts;
      if (typeof fontFace !== "function" || !fonts || typeof fonts.add !== "function") {
        return { ok: false, error: { code: "API_UNSUPPORTED", message: "This WebView cannot load fonts." } };
      }
      try {
        const Ctor = fontFace;
        const face = new Ctor(family, source, desc);
        await face.load();
        fonts.add(face);
        return { ok: true, result: {} };
      } catch (cause) {
        return { ok: false, error: { code: "API_FAILED", message: errorMessageOf(cause, "The font failed to load.") } };
      }
    }
    async function runPreloadAssetsCommand(command) {
      if (command.command !== "preloadAssets") {
        return overlayFailure("unknown system command ".concat(command.command, "."));
      }
      const raw = command.params.data;
      if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
        return overlayFailure("data must contain 1-50 assets.");
      }
      const assets = [];
      for (const item of raw) {
        if (!isRecord(item)) return overlayFailure("each asset must be an object.");
        const type = item.type;
        const src = item.src;
        if (type !== "font" && type !== "image") {
          return overlayFailure('asset type must be "font" or "image".');
        }
        if (typeof src !== "string" || src.length === 0 || src.length > 65536) {
          return overlayFailure("asset src must be a non-empty string.");
        }
        assets.push({ type, src });
      }
      for (const asset of assets) {
        const outcome = asset.type === "image" ? await preloadImage(asset.src) : await preloadFont(asset.src);
        if (!outcome.ok) return outcome;
      }
      return { ok: true, result: {} };
    }
    let preloadFontSeq = 0;
    function preloadImage(src) {
      return new Promise((resolve) => {
        let settled = false;
        const element = options.document.createElement("img");
        const finish = (outcome) => {
          if (settled) return;
          settled = true;
          element.removeEventListener("load", onLoad);
          element.removeEventListener("error", onError);
          resolve(outcome);
        };
        const onLoad = () => finish({ ok: true, result: {} });
        const onError = () => finish({ ok: false, error: { code: "API_FAILED", message: "The image ".concat(src, " failed to preload.") } });
        element.addEventListener("load", onLoad);
        element.addEventListener("error", onError);
        try {
          element.setAttribute("src", packageUrl("src", src));
        } catch (cause) {
          finish({ ok: false, error: { code: "API_FAILED", message: errorMessageOf(cause, "The image failed to preload.") } });
        }
      });
    }
    function preloadFont(src) {
      const fontFace = globalThis.FontFace;
      if (typeof fontFace !== "function") {
        return Promise.resolve({
          ok: false,
          error: { code: "API_UNSUPPORTED", message: "This WebView cannot preload fonts." }
        });
      }
      const source = /^(url|local)\(/i.test(src) || /^data:/i.test(src) ? src : 'url("'.concat(packageUrl("src", src).replace(/\\/g, "\\\\").replace(/"/g, '\\"'), '")');
      try {
        const Ctor = fontFace;
        preloadFontSeq += 1;
        const face = new Ctor("qchat-preload-".concat(preloadFontSeq), source);
        return face.load().then(
          () => ({ ok: true, result: {} }),
          (cause) => ({
            ok: false,
            error: { code: "API_FAILED", message: errorMessageOf(cause, "The font ".concat(src, " failed to preload.")) }
          })
        );
      } catch (cause) {
        return Promise.resolve({
          ok: false,
          error: { code: "API_FAILED", message: errorMessageOf(cause, "The font failed to preload.") }
        });
      }
    }
    function runCommand(command) {
      try {
        return runCommandUnchecked(command);
      } catch (cause) {
        return Promise.resolve({ commandId: command.commandId, ok: false, error: commandError(cause) });
      }
    }
    function runCommandUnchecked(command) {
      if (command.tag === "system") {
        if (command.command === "randomValues") {
          return runRandomValuesCommand(command).then(
            (outcome) => outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
          );
        }
        if (command.command === "preloadAssets") {
          return runPreloadAssetsCommand(command).then(
            (outcome) => outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
          );
        }
        if (command.command !== "userAgent") {
          return Promise.resolve({
            commandId: command.commandId,
            ok: false,
            error: { code: "VIEW_COMMAND_FAILED", message: "unknown system command ".concat(command.command, ".") }
          });
        }
        const userAgent = readUserAgent();
        if (userAgent.length === 0) {
          return Promise.resolve({
            commandId: command.commandId,
            ok: false,
            error: { code: "API_UNSUPPORTED", message: "This WebView reports no UserAgent." }
          });
        }
        return Promise.resolve({ commandId: command.commandId, ok: true, result: { userAgent } });
      }
      if (command.tag === "overlay") {
        return runOverlayCommand(command).then(
          (outcome) => outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
        );
      }
      if (command.tag === "font") {
        return runFontCommand(command).then(
          (outcome) => outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
        );
      }
      if (command.tag === "page") {
        const outcome = runPageCommand(command);
        return Promise.resolve(
          outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
        );
      }
      if (command.tag === "query") {
        const outcome = runQuery(command.params);
        return Promise.resolve(
          outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
        );
      }
      if (command.tag === "text") {
        const outcome = runTextCommand(command);
        return Promise.resolve(
          outcome.ok ? { commandId: command.commandId, ok: true, result: outcome.result } : { commandId: command.commandId, ok: false, error: outcome.error }
        );
      }
      const element = command.offscreen === true ? findOffscreenTarget(command) : findTarget(command.target);
      if (element === null) {
        return Promise.resolve({
          commandId: command.commandId,
          ok: false,
          error: { code: "VIEW_TARGET_MISSING", message: "No component matches ".concat(command.target || command.tag, ".") }
        });
      }
      const handler = element.__qchatCommand;
      if (typeof handler !== "function") {
        return Promise.resolve({
          commandId: command.commandId,
          ok: false,
          error: { code: "VIEW_TARGET_UNSUPPORTED", message: "The component does not accept commands." }
        });
      }
      let pending;
      try {
        pending = handler(command.command, command.params);
      } catch (cause) {
        return Promise.resolve({ commandId: command.commandId, ok: false, error: commandError(cause) });
      }
      return Promise.resolve(pending).then(
        (value) => ({ commandId: command.commandId, ok: true, result: isRecord(value) ? value : {} }),
        (cause) => ({ commandId: command.commandId, ok: false, error: commandError(cause) })
      );
    }
    function applyCommand(payload) {
      var _a2;
      if (!validateViewCommand(payload)) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The view command is invalid."));
      }
      const command = payload;
      if (command.tag === "navigator") {
        const resolve = pendingNavigations.get(command.target);
        if (resolve === void 0) return { ok: true, status: "ignored" };
        pendingNavigations.delete(command.target);
        const ok = command.params.ok === true;
        const rawError = command.params.error;
        const error = isRecord(rawError) && typeof rawError.code === "string" && typeof rawError.message === "string" ? { code: rawError.code, message: rawError.message } : void 0;
        resolve({
          ok,
          errMsg: ok ? "navigator:ok" : "navigator:fail ".concat((_a2 = error == null ? void 0 : error.message) != null ? _a2 : "navigation failed"),
          ...error ? { error } : {}
        });
        return { ok: true, status: "navigator" };
      }
      void runCommand(command).then((reply) => {
        if (!validateViewCommandReply(reply)) return;
        send(
          envelope(VIEW_INPUT_EVENT, {
            handler: VIEW_COMMAND_REPLY_HANDLER,
            type: "command",
            detail: reply,
            dataset: {},
            catch: false,
            timeStamp: options.now ? options.now() : Date.now()
          })
        );
      });
      return { ok: true, status: "command" };
    }
    function applyTheme(payload) {
      if (!hasOnlyKeys(payload, ["theme"]) || !isResolvedTheme(payload.theme)) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "A theme event needs a resolved light or dark theme."));
      }
      renderer.setTheme(payload.theme);
      return { ok: true, status: "theme" };
    }
    function applyChrome(payload) {
      var _a2, _b2;
      if (!validateViewChrome(payload)) {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The chrome snapshot is invalid."));
      }
      chromeController.apply(payload);
      pullDownEnabled = ((_a2 = payload.pullDown) == null ? void 0 : _a2.enabled) === true;
      if (!pullDownEnabled) {
        pullStartY = null;
        setPullDown(0, false);
      }
      applyBackground((_b2 = payload.background) != null ? _b2 : null);
      return { ok: true, status: "chrome" };
    }
    function applyBackground(background) {
      var _a2, _b2, _c2, _d2, _e2, _f2, _g2, _h;
      const page = options.document.documentElement;
      if (!background) {
        (_a2 = page.style) == null ? void 0 : _a2.setProperty("background-color", "");
        (_b2 = page.style) == null ? void 0 : _b2.setProperty("--qchat-background-top", "");
        (_c2 = page.style) == null ? void 0 : _c2.setProperty("--qchat-background-bottom", "");
        page.removeAttribute("data-background-text-style");
        return;
      }
      (_d2 = page.style) == null ? void 0 : _d2.setProperty("background-color", background.color);
      (_f2 = page.style) == null ? void 0 : _f2.setProperty("--qchat-background-top", (_e2 = background.top) != null ? _e2 : "");
      (_h = page.style) == null ? void 0 : _h.setProperty("--qchat-background-bottom", (_g2 = background.bottom) != null ? _g2 : "");
      page.setAttribute("data-background-text-style", background.textStyle);
    }
    function destroy() {
      var _a2, _b2, _c2, _d2, _e2, _f2, _g2;
      if (destroyed) return { ok: true, status: "destroyed" };
      destroyed = true;
      (_a2 = scrollTarget.removeEventListener) == null ? void 0 : _a2.call(scrollTarget, "scroll", handlePageScroll);
      (_b2 = scrollTarget.removeEventListener) == null ? void 0 : _b2.call(scrollTarget, "touchstart", handlePullStart);
      (_c2 = scrollTarget.removeEventListener) == null ? void 0 : _c2.call(scrollTarget, "touchmove", handlePullMove);
      (_d2 = scrollTarget.removeEventListener) == null ? void 0 : _d2.call(scrollTarget, "touchend", handlePullEnd);
      (_e2 = scrollTarget.removeEventListener) == null ? void 0 : _e2.call(scrollTarget, "touchcancel", handlePullEnd);
      if (scrollTargetIsWindow) (_g2 = (_f2 = options.window) == null ? void 0 : _f2.removeEventListener) == null ? void 0 : _g2.call(_f2, "resize", handlePageResize);
      failPendingNavigations("The page is closed.");
      resetPageMeta(false);
      chromeController.destroy();
      renderer.destroy();
      adapter.dispose();
      return { ok: true, status: "destroyed" };
    }
    function clearPage() {
      failPendingNavigations("The page was closed.");
      resetPageMeta(false);
      resetPullDown();
      pullDownEnabled = false;
      chromeController.clear();
      session.clear();
      return { ok: true, status: "destroyed" };
    }
    return {
      binding,
      ready() {
        if (destroyed) return closed();
        if (transportLost) return closed("The host bridge is gone.");
        if (!send(envelope(VIEW_READY_EVENT, {}))) return closed("The host bridge is gone.");
        return { ok: true, status: "ready" };
      },
      receive(value) {
        if (destroyed) return closed();
        if (transportLost) return closed("The host bridge is gone.");
        let raw = value;
        if (typeof value === "string") {
          if (utf8Length(value) > MAX_BRIDGE_MESSAGE_BYTES) {
            return reject(miniAppError("BRIDGE_TOO_LARGE"));
          }
          try {
            raw = JSON.parse(value);
          } catch (e) {
            return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The message is not JSON."));
          }
        }
        const parsed = parseBridgeMessage(raw, binding);
        if (!parsed.ok) return reject(parsed.error);
        if (parsed.message.kind !== "event") {
          return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The view accepts events only."));
        }
        const payload = parsed.message.payload;
        switch (parsed.message.event) {
          case VIEW_RENDER_EVENT:
            return applyRender(payload);
          case VIEW_THEME_EVENT:
            return applyTheme(payload);
          case VIEW_COMMAND_EVENT:
            return applyCommand(payload);
          case VIEW_CHROME_EVENT:
            return applyChrome(payload);
          case VIEW_DESTROY_EVENT:
            return clearPage();
          default:
            return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "Unknown view event."));
        }
      },
      systemEvent(name, payload) {
        if (destroyed || transportLost) {
          if (name === "navigator") {
            return Promise.resolve({
              ok: false,
              errMsg: "navigator:fail bridge closed",
              error: { code: "BRIDGE_PAGE_CLOSED", message: "The page is closed." }
            });
          }
          return void 0;
        }
        if (name === "page-meta") {
          handlePageMeta(payload);
          return void 0;
        }
        if (name === "navigator") return handleNavigator(payload);
        return void 0;
      },
      destroy,
      seq() {
        return session.seq();
      },
      pageId() {
        return session.pageId();
      }
    };
  }

  // src/install.ts
  function serialize(result) {
    return JSON.stringify(result);
  }
  function failure(code, message) {
    return serialize({ ok: false, error: miniAppError(code, message) });
  }
  function installBrowserView(win) {
    if (win.__qchatView) return win.__qchatView;
    let client = null;
    let destroyed = false;
    const handle = {
      start(bindingJson) {
        if (destroyed) return failure("BRIDGE_PAGE_CLOSED", "The view is destroyed.");
        if (client) return failure("BRIDGE_INVALID_MESSAGE", "The view has already started.");
        if (typeof bindingJson !== "string") {
          return failure("BRIDGE_INVALID_MESSAGE", "The binding must be a JSON string.");
        }
        let raw;
        try {
          raw = JSON.parse(bindingJson);
        } catch (e) {
          return failure("BRIDGE_INVALID_MESSAGE", "The binding is not JSON.");
        }
        if (!isViewBinding(raw)) return failure("BRIDGE_INVALID_MESSAGE", "The binding is invalid.");
        const root = win.document.getElementById(VIEW_ROOT_ID);
        if (!root) return failure("RUNTIME_CRASH", "The view root is missing.");
        const channel = win.qchatViewBridge;
        if (!channel) return failure("RUNTIME_CRASH", "The host bridge object is missing.");
        const binding = raw;
        client = createViewClient({
          document: win.document,
          root,
          binding,
          window: win,
          send(message) {
            channel.postMessage(JSON.stringify(message));
          }
        });
        return serialize(client.ready());
      },
      receive(messageJson) {
        if (destroyed) return failure("BRIDGE_PAGE_CLOSED", "The view is destroyed.");
        if (!client) return failure("BRIDGE_INVALID_MESSAGE", "The view has not started.");
        return serialize(client.receive(messageJson));
      },
      destroy() {
        if (client) {
          client.destroy();
          client = null;
        }
        destroyed = true;
        return serialize({ ok: true, status: "destroyed" });
      }
    };
    win.__qchatView = handle;
    win.__qchatSystemEvent = (name, payload) => client == null ? void 0 : client.systemEvent(name, payload);
    return handle;
  }

  // src/browser.ts
  installBrowserView(window);
  return __toCommonJS(browser_exports);
})();
