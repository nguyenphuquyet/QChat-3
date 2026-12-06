# Mini Program V2 — Compatibility Matrix

Each capability is labelled with how it was actually established. The labels are
deliberately narrow:

| Label                   | Meaning                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `VERIFIED_STANDALONE`   | Proven with the real WeChat artifact alone, outside QChat, in the lab.                         |
| `VERIFIED_WITH_ADAPTER` | Proven with a real WeChat artifact plus a small, documented host shim (transport/ID stamping). |
| `VERIFIED_IN_QCHAT`     | Proven running through the QChat package boundary.                                             |
| `ADAPTED`               | Real artifact runs, but a contract had to be translated (documented below).                    |
| `NOT_STARTED`           | No working evidence yet.                                                                       |

The matrix describes the **official-runtime tier**
(`packages/miniapp-wechat-runtime`), not the pre-existing independent runtime.

---

## 1. Compilation

| Capability                                       | Status                | Evidence / notes                                                                               |
| ------------------------------------------------ | --------------------- | ---------------------------------------------------------------------------------------------- |
| WXML → JS with installed `wcc.exe`               | `VERIFIED_STANDALONE` | `./`-prefixed path; 39,806 B output; entry key `./pages/index/index.wxml`.                     |
| WXSS → JS with installed `wcsc.exe`              | `VERIFIED_STANDALONE` | `-db -pc 1`; `key=value` stdout parsed; BOM stripped.                                          |
| WXSS string-literal unescape (no `eval`)         | `VERIFIED_STANDALONE` | Identical semantics to DevTools `eval(\`<value>\`)`; inspectable output.                       |
| `$gwx` entry-key ABI (`./` form)                 | `VERIFIED_STANDALONE` | Only `./pages/index/index.wxml` returns a function; other forms return `undefined`.            |
| Page stylesheet rewritor (`setCssToHead` result) | `VERIFIED_STANDALONE` | Calling it installs compiled CSS in a `<style>`.                                               |
| Multi-page compile (one `wcc`/`wcsc` pass)       | `VERIFIED_STANDALONE` | Two-page fixture: both `./<route>.wxml` entries resolve; both per-page WXSS artifacts emitted. |
| Subpackage compile (`--subpackage`/`-ll`)        | `NOT_STARTED`         | Flag is wired in DevTools but not exercised here.                                              |
| WXS, custom components, generics                 | `NOT_STARTED`         | Compiled output exists in Base Library; not yet exercised by a fixture.                        |

## 2. App-service runtime

| Capability                                                  | Status                  | Evidence / notes                                                                |
| ----------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| Boot official `WAService.js` unmodified                     | `VERIFIED_WITH_ADAPTER` | Node `vm` + DOM stub; `APP_ONLAUNCH`/`APP_ONSHOW`/`Register`.                   |
| Transport `WeixinJSCore.invokeHandler`/`publishHandler`     | `VERIFIED_WITH_ADAPTER` | Real endpoints driven by the relay.                                             |
| `jsbridge:SYNC {id, enableNTrans:false}` unblocks publishes | `VERIFIED_WITH_ADAPTER` | Without it every publish is queued.                                             |
| Webview id ≥ 1 required                                     | `VERIFIED_WITH_ADAPTER` | `id: 0` throws `e.forEach is not a function`.                                   |
| Route → `COMPONENT_DEF` / `vdSyncBatch`                     | `VERIFIED_WITH_ADAPTER` | Op 21 plus create-node ops observed.                                            |
| `PAGE_ONLOAD` / `PAGE_ONSHOW`                               | `VERIFIED_WITH_ADAPTER` | Emitted after `onAppRoute`.                                                     |
| Real API result shapes (`{data:…}`)                         | `NOT_STARTED`           | Current stub returns `{errMsg}`; causes `MiniProgramError` destructure failure. |
| Network / storage / media natives                           | `NOT_STARTED`           | Not wired.                                                                      |
| NTrans compressed stream                                    | `NOT_STARTED`           | Disabled (`enableNTrans:false`) in the lab.                                     |

## 3. View runtime

| Capability                                               | Status                  | Evidence / notes                                                  |
| -------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------- |
| Boot official `WAWebview.js` unmodified                  | `VERIFIED_STANDALONE`   | Identical results with and without diagnostic hooks.              |
| `WeixinJSBridge` subscribe/on handshake                  | `VERIFIED_WITH_ADAPTER` | `jsbridge:ACK`, `jsbridge:RESET`, `on*` subscriptions registered. |
| Page-init sequence (wxss → `$gwx` → `generateFuncReady`) | `VERIFIED_WITH_ADAPTER` | Mandatory; without it `COMPONENT_DEF` is never flushed.           |
| Render real DOM from `COMPONENT_DEF`/`vdSync`            | `VERIFIED_WITH_ADAPTER` | `<wx-view>` + `<wx-button>` built by the base library.            |
| Computed page style (`color:red`, `12px`)                | `VERIFIED_WITH_ADAPTER` | Confirms compiled WXSS is applied.                                |
| Tap → `vdSync[11,…]` publish                             | `VERIFIED_WITH_ADAPTER` | `touchstart`/`touchend` on `<wx-button>`.                         |
| View→service id stamping required                        | `VERIFIED_WITH_ADAPTER` | Empty `webviewIds` are dropped by the service.                    |
| `setData` patch back into DOM                            | `VERIFIED_WITH_ADAPTER` | `count=0` → `count=1` via `custom_event_vdSync`.                  |
| Scroll, animation, canvas, map, video components         | `NOT_STARTED`           | Not exercised.                                                    |
| Custom component instantiation in view                   | `NOT_STARTED`           | Not exercised.                                                    |

## 4. Host / native boundary

| Capability                          | Status                  | Evidence / notes                                     |
| ----------------------------------- | ----------------------- | ---------------------------------------------------- |
| Service↔view publish relay          | `VERIFIED_WITH_ADAPTER` | `tools/bridge-server.js` implements both directions. |
| Webview id ownership by native host | `VERIFIED_WITH_ADAPTER` | Host supplies numeric id; service→view ids `[1]`.    |
| API-shaped native invoke results    | `NOT_STARTED`           | Only `{errMsg}` today.                               |
| Device host (Android/iOS) execution | `NOT_STARTED`           | Lab is Node + Chromium only.                         |

---

## 5. Deliberate non-claims

- The Base Library is **2.25.3** (`2022.8.17`); newer APIs are out of scope until
  a newer `.wxvpkg` is used.
- No claim is made that the current architecture can host the official runtime
  without the adapter shims. The shims (id stamping, SYNC, page-init) are the
  documented minimum, and each has a root cause recorded in the implementation
  log.
- "Official reuse" is claimed only where an unmodified WeChat artifact executed
  and produced the cited result.
