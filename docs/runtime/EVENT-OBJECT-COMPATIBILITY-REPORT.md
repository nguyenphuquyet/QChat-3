# Mini App event-object compatibility report

**Status:** fixed
**Date:** 2026-12-03
**Scope:** `packages/miniapp-*`, `apps/mobile/lib/features/miniapps_host`
**Original failure:** `handler go: undefined is not an object (evaluating 'e.currentTarget.dataset')`

## 1. Root cause

A WeChat Mini App page handler receives one event object with two element
views, `event.target` and `event.currentTarget`, each carrying its own
`dataset`. The QChat bridge carried only a flat `ViewEvent` with a single
`dataset` field. `event.target` and `event.currentTarget` did not exist at all.

The failing handler is:

```js
go(e) {
  const url = e.currentTarget.dataset.url;
  wx.navigateTo({ url });
}
```

`e` was a real object, but `e.currentTarget` was `undefined`, so reading
`.dataset` threw `undefined is not an object`. The handler never reached
`wx.navigateTo`.

A second, related defect sat in the same path: even if `currentTarget` had
been aliased to the flat `dataset`, a parent handler would have read the child
element's `data-*` values (or the reverse), because the view runtime only knew
the dataset of the element whose listener fired and never captured the native
target. Fixing the crash without fixing target resolution would have produced
wrong navigation URLs for nested elements.

## 2. What changed

The fix is one event representation carried end to end, not a second event
system:

| Layer | File | Change |
| --- | --- | --- |
| Contract | `packages/miniapp-contracts/src/renderer.ts` | Added `ViewEventTarget`, `ViewTouch`, `target`, `currentTarget`, `mark`, `touches`, `changedTouches`, `preventDefault()`, `stopPropagation()`, `defaultPrevented`; added `normalizeViewEvent()`; extended `DomEvent` with adapter handles and touch/mark data. |
| View runtime | `packages/miniapp-view-runtime/src/index.ts` | Mounted records keep a parent link and a handle→record map, so both the native target and the listener element resolve to their compiled dataset. `emitEvent` builds `target`/`currentTarget`, keeps `dataset` as the `currentTarget` alias, and forwards mark/touches. |
| Memory DOM | `packages/miniapp-view-runtime/src/memory-dom.ts` | Listeners record capture and `catch` flags; `dispatch()` now runs capture (root→target) then bubble (target→root) and reports `target`, `currentTarget`, mark and touches. |
| Web DOM | `packages/miniapp-view-web/src/dom.ts` | Keeps a node→handle reverse map, maps native `target`/`currentTarget` back to renderer handles, and converts native touches safely. |
| Web client | `packages/miniapp-view-web/src/client.ts` | `view.event` now forwards `target`, `currentTarget`, `mark`, `touches`, `changedTouches`. |
| Service runtime | `packages/miniapp-service-runtime/src/index.ts` | `dispatchViewEvent` normalizes every event with `normalizeViewEvent` and attaches non-enumerable `preventDefault`/`stopPropagation`. |
| SDK | `packages/miniapp-service-runtime/src/sdk.ts` | `normalizeEvent()` builds the WeChat shape after JSON parse, for page handlers and component methods. |
| Device host | `packages/miniapp-device-host/src/host.ts` | Parses and validates the new fields; component events use the caller tag's dataset/id/tag. |
| Test harness | `packages/miniapp-test-harness/src/host.ts` | Same component-event routing as the device host. |
| Compiler | `packages/miniapp-compiler/src/wxml-compiler.ts` | Passes the caller tag's compiled dataset to `ComponentRenderRequest.dataset`. |
| Mobile host | `apps/mobile/lib/features/miniapps_host/miniapp_service_host.dart` | Forwards the new fields from `view.event` to the engine. |

Generated WebView and service-host assets were rebuilt:
`packages/miniapp-view-web/dist/qchat-view.js`,
`packages/qchat_miniapp_webview/assets/qchat-view.js`,
`apps/mobile/assets/miniapp/service-host.js`.

## 3. Pipeline before and after

### Before

```
WXML data-*  ->  compiled element.dataset (handler element only)
native event ->  DomEvent { type, detail }          # target lost
renderer     ->  ViewEvent { handler, type, detail, dataset, catch, timeStamp }
bridge JSON  ->  __qchatDeliver(json)
SDK          ->  options[handler].call(page, message.event || message)
handler      ->  e.currentTarget === undefined  ->  TypeError
```

### After

```
WXML data-*            ->  compiled element.dataset
native target/current  ->  DomEvent { type, detail, target, currentTarget, mark, touches }
renderer               ->  resolves both handles to mounted records
                       ->  ViewEvent { handler, type, detail, dataset,
                                       target, currentTarget, mark, touches,
                                       changedTouches, catch, timeStamp }
bridge JSON            ->  __qchatDeliver(json)   # data fields only
SDK                    ->  normalizeEvent(): fills missing target/currentTarget,
                            defaults detail/mark/touches, adds preventDefault/stopPropagation
handler                ->  e.currentTarget.dataset.url exists; `this` is the page instance
```

`target` is the element that first received the native event (walked up out of
a text node when the browser reports one). `currentTarget` is the element whose
`bind*`/`catch*` listener is running. They are resolved independently; neither
is aliased to the other except when they are genuinely the same element.

## 4. Supported event fields

| Field | Type | Notes |
| --- | --- | --- |
| `type` | `string` | WeChat event type, e.g. `tap`, `input`, `change`. |
| `timeStamp` | `number` | Milliseconds, always finite. |
| `target` | `{ id, dataset, tagName?, offsetLeft?, offsetTop? }` | Original element. |
| `currentTarget` | `{ id, dataset, tagName?, offsetLeft?, offsetTop? }` | Handler element. |
| `dataset` | `Record<string, string>` | Alias of `currentTarget.dataset` for older QChat code. |
| `detail` | `object` | Always an object; native payload preserved. |
| `mark` | `object` | Passed through when the view/adapter supplies it. |
| `touches` | `ViewTouch[]` | Empty array when the gesture has no touches. |
| `changedTouches` | `ViewTouch[]` | Empty array when the gesture has no touches. |
| `preventDefault()` | function | Sets `defaultPrevented = true`; non-enumerable on the engine side. |
| `stopPropagation()` | function | Callable record; propagation already happened in the view. |
| `defaultPrevented` | `boolean` | Set by `preventDefault()`. |

`ViewTouch` is `{ identifier, pageX, pageY, clientX, clientY, force? }`.

The methods exist only after the event reaches the handler. The event that
crosses the bridge is plain JSON, so it stays cloneable and serialisable. The
SDK adds the methods inside the engine; `dispatchViewEvent` adds them as
non-enumerable properties so `structuredClone` and `JSON.stringify` keep
working in Node and on device.

## 5. Dataset behaviour

- `data-foo-bar` compiles to `dataset.fooBar` (lower-case, then `-x` → `X`).
- Values are always strings, matching WeChat: `data-count="42"` → `"42"`,
  `data-flag="true"` → `"true"`, `data-zero="0"` → `"0"`,
  `data-off="false"` → `"false"`.
- Interpolated values (`data-url="{{url}}"`) are stringified by the compiler.
- A child tap that bubbles to a parent handler gives the child's dataset as
  `target.dataset` and the parent's dataset as `currentTarget.dataset`.
- A custom component's `triggerEvent` reaches the page with the caller tag's
  `dataset`, `id` and `tagName` as `currentTarget`; the component method itself
  sees its own compiled element.
- The dataset is read from the mounted record at dispatch time, so a
  `setData` that changes a dataset is visible to the next event without
  rebinding listeners.

## 6. Regression suite

`packages/miniapp-test-harness/test/runtime-event-object-conformance.test.ts`
runs against the fixture `packages/miniapp-test-harness/test/fixtures/runtime-event/`.
The fixture contains a nested `grand > child > page` tree, a `catchtap`, the
dataset shapes above, a mark/touch/prevent target, a custom `badge` component
and the exact `go(e)` handler from the failing app.

The 14 cases:

1. `event.target` is the original element and `currentTarget` is the handler element.
2. `currentTarget.dataset` is the handler element's own dataset.
3. `data-*` names are camel-cased like WeChat.
4. Dataset values stay strings, including numbers and booleans.
5. `detail` is always an object and keeps the native payload.
6. `type` and a numeric `timeStamp` are present.
7. `mark` survives the bridge when the view supplies it.
8. `touches` and `changedTouches` survive the bridge.
9. `preventDefault` and `stopPropagation` exist and are callable.
10. The handler runs with the page instance as `this`.
11. `catch` stops propagation at the element that caught the event.
12. A component's own handler sees its dataset; the page event sees the caller tag.
13. The original `go(e)` failure navigates without an exception.
14. A stale element handle after navigation cannot reach the new page.

Result: **14/14 pass.**

Full `pnpm test:miniapp`: **607 tests pass** across contracts (71), compiler
(152), service-runtime (135), view-runtime (113), view-web (48), device-host
(27) and test-harness (61).

## 7. Original app reproduction

The untracked `wx-compat-test/` app was run through the Node harness without
modification. Tapping the first `.box item` on `pages/index/index`:

- raised no exception;
- read `currentTarget.dataset.path` and built the URL;
- called `wx.navigateTo`;
- landed on `pages/api-check/api-check` with the expected page data.

This is the exact `go(e) { const d = e.currentTarget.dataset; ... }` handler
that produced the original error. The temporary verification script was deleted
after the run.

## 8. Verification commands

```powershell
pnpm typecheck
pnpm test:miniapp
pnpm check:miniapp
```

`pnpm check:miniapp` passes all three gates: module isolation (11 roots),
WebView assets match the build (2 files), and the service-host asset matches
the build.

## 9. Limitations

- **`mark:` is not compiled yet.** The WXML compiler does not emit `mark:`
  attributes, so `event.mark` is `{}` for a normal page unless the view or a
  test supplies mark data. The field is carried correctly when present; adding
  `mark:` compilation is separate work.
- **`stopPropagation()` is a record, not a remote command.** The View Runtime
  has already dispatched the native event by the time the page handler runs, so
  the method cannot retroactively stop a native listener. `catch*` is the
  mechanism that stops propagation, and it is implemented in the memory DOM and
  the browser adapter.
- **`preventDefault()` does not cancel the native default action.** It sets
  `defaultPrevented` for page code. WeChat components that need real
  cancellation (for example scrolling) are handled by their component, not by
  this method.
- **`touches` are only populated when the adapter reports them.** A `tap`
  synthesised by a test or a desktop browser may have no touch list; the field
  is then an empty array, which matches the contract.
- **Real device verification** still needs an owner rebuild/install of the APK.
  Android/iOS native changes compile only in CI; the Node harness, typecheck and
  asset gates are the evidence available in this workspace.
- `wx-compat-test/` is untracked by design. Any committed test must use the
  committed fixture, never that directory.
