# Apple Guideline 4.7.2 permission request — draft

- **Status:** DRAFT, not submitted. `BLOCKED` on the owner's Apple Developer
  Program account and on who submits the request (`STATUS.md` §2.3 question 5).
- **Date:** 2026-11-29
- **Milestone:** M8 (task 2)
- **Related:** `docs/store-policy.md` §2.2–2.4, ADR 021, ADR 015 (API registry
  and adapter seams).

## 1. What the app is

QChat is a chat app that can run Mini Apps: small programs written in WXML,
WXSS and JavaScript by third-party developers. Each Mini App is compiled into a
signed `.qxpkg` package. The page UI runs as HTML/CSS/JavaScript in `WKWebView`
and the page logic runs in a separate `JavaScriptCore` context; neither one
downloads or executes native code. The host app is the only native binary, and
it updates only through the App Store.

The Mini App surface is modelled on WeChat Mini Programs. A developer writes
against `wx.*` APIs; the host decides which of them exist on iOS.

## 2. What 4.7.2 asks

Guideline 4.7.2: "Your app may not extend or expose native platform APIs or
technologies to the software without prior permission from Apple."

This request lists every native capability a Mini App can reach, why the web
platform is not enough, and how the user consents. Anything not listed is not
exposed.

## 3. Native capabilities exposed to Mini Apps

| Mini App API | Native capability | Why the web API is not enough | User consent |
|---|---|---|---|
| `wx.chooseImage`, `wx.chooseMedia` | `PHPickerViewController` (out-of-process photo picker) and the system camera | The WebView's `<input type="file">` works but gives no multi-select, no image/video size choice and no camera-source control the WeChat API promises. The picker stays out-of-process: the app receives only the items the user picks. | iOS photo/camera prompt on first use, plus the Mini App's declared `photoLibrary`/`camera` permission and the QChat prompt |
| `wx.scanCode` | `AVCaptureSession` + `Vision` barcode detection | WebKit does not ship `BarcodeDetector` on iOS; there is no web barcode API. | Camera prompt; the scanner screen is QChat-drawn and the Mini App only receives the decoded text |
| `wx.getLocation` | `CLLocationManager` | The page document is served from the `qchat-app:` scheme, which WebKit treats as a non-secure origin, so `navigator.geolocation` is unavailable. | iOS location prompt; the Mini App declares `location` and QChat asks before the first fix |
| `wx.setClipboardData`, `wx.getClipboardData` | `UIPasteboard` | `navigator.clipboard` also requires a secure context, which the custom scheme is not. A write is explicit; a read is only answered after the user taps the Mini App's paste action and iOS shows its paste banner. | The Mini App declares `clipboardWrite`/`clipboardRead`; iOS shows the paste notification on read |
| `wx.request`, `wx.uploadFile`, `wx.downloadFile`, `wx.connectSocket` | `URLSession` / `Network.framework` | The page CSP is `connect-src 'none'` and the native navigation gate cancels every non-package request, by design: network policy belongs to the host. | The package declares its HTTPS domains at install time; QChat shows them and enforces an exact/`*.domain` allowlist. No cookies, no credentials in the URL |
| `wx.login` | QChat account code | A Mini App needs a stable per-app user id from QChat, not an Apple or WeChat credential. | The user is already signed in to QChat; the Mini App receives a short-lived code, never a password or an Apple token |
| `wx.setNavigationBarColor`, `wx.setTabBarStyle`, `wx.showActionSheet`, `wx.getMenuButtonBoundingClientRect`, `wx.showToast`, `wx.showModal`, `wx.showLoading`, `wx.onThemeChange`, `qchat.setColorScheme` | QChat-drawn UI and measured layout | These are the host's own chrome and theme, not a platform API. | No extra consent; the user sees QChat UI |

Not exposed: audio playback (`wx.createInnerAudioContext`), the sandbox file
manager (`wx.getFileSystemManager`), contacts, Bluetooth, NFC, HealthKit,
motion, photos-library *enumeration*, and any Apple account or payment API.
They are registered as `Unsupported` and throw a typed error; there is no
silent fallback.

## 4. Consent model

1. A package declares permissions in its signed manifest. An undeclared
   permission cannot be requested at runtime.
2. QChat shows the declared permissions before install and again before the
   first use of a prompted permission.
3. The OS prompt is the second gate; denying it returns a typed
   `API_PERMISSION_DENIED` to the Mini App, never a fake result.
4. Permissions are per app and per session; a Mini App never inherits another
   Mini App's or QChat's grants (4.7.3).
5. Data returned by a native API goes only to the calling Mini App; it is not
   shared between packages.

## 5. The other 4.7 duties

- **4.7.1:** per-app report/block, an operator revocation path, no payment
  surface in this version, and content rules in the developer agreement.
- **4.7.4:** the QChat store provides an index of Mini Apps with universal
  links (M9/M11).
- **4.7.5:** each Mini App carries an age rating and the store applies the
  device age restriction.

## 6. What Apple receives with the request

- the app's bundle id and the review contact;
- this document;
- a demo build with one sample Mini App (`qchat-hello`) that exercises the
  picker, scanner, location, clipboard and network APIs;
- the exact API registry (`packages/miniapp-contracts/src/apis.ts`) and the
  compatibility matrix (`docs/compatibility.md`) so the reviewer can compare
  what is exposed with what is documented.

## 7. Fallback if permission is refused

The iOS build ships with the refused APIs reported as `Unsupported` (the same
typed error as today's audio and file manager). The view runtime, the package
format, the bridge and the theme do not change. This is a documented product
difference, not a hidden disable.
