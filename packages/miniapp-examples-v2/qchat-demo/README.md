# qchat-demo

A complete sample Mini App, in the native WeChat source format. It is the
reference for what the QChat host answers today: three in-page tabs, a custom
component, real page navigation, durable storage, a focus timer, and a light/dark
palette that follows the host.

`qchat-hello` is the smallest sample; this one is the useful one.

## What it does

- **Home** — a greeting with the live clock, a progress card, quick add with a
  tag picker, six one-tap suggestions, the newest four tasks and a rotating tip.
  The greeting bar is pinned: it stays at the top, under the status bar, while
  the page scrolls under it.
- **Tasks** — the full list with All / Active / Done filters, clear-done and
  reset, both with an in-page confirm sheet.
- **Me** — a profile card, a daily-goal stepper, reminders and compact-row
  switches, and an About entry.
- **Detail** — opened with `wx.navigateTo`; tick or reopen the task, edit its
  note, run a focus timer, read its metadata, or delete it and pop back.
- **About** — what the sample proves, plus the honest API matrix below.

All state lives in `app.js` (`getApp()`); pages render it and call back into it.
Tasks and settings are written with `wx.setStorageSync`, so the next launch
shows the same list. The list is seeded once: an empty stored array stays empty.

## Layout

```
app.json          three pages, qxColorScheme: "auto"
app.js            App(): tasks, settings, storage, date formatting
app.wxss          light/dark tokens, cards, buttons, sheets, toast
components/task-row/task-row.{js,json,wxml,wxss}
pages/home/home.{js,json,wxml,wxss}      the three-tab shell
pages/detail/detail.{js,json,wxml,wxss}  one task
pages/about/about.{js,json,wxml,wxss}    features + API matrix
```

The tab bar is drawn by the page. WeChat's tab bar is a route-level feature and
the host does not expose it to a page, so the shell switches panes with
`setData` + `wx:if` and keeps `navigateTo` free for the real second page.

`components/task-row` takes primitive properties (`taskid`, `title`, `tag`,
`time`, `minutes`, `done`) and emits `open`, `toggle` and `remove` with the task
id. Object and array properties are avoided because the render bridge stringifies
them.

## Host API matrix

The demo only uses what the phone host answers today:

| API                                                                    | Status                                      |
| ---------------------------------------------------------------------- | ------------------------------------------- |
| `wx.navigateTo`, `redirectTo`, `reLaunch`, `switchTab`, `navigateBack` | supported                                   |
| `wx.getStorageSync`, `setStorageSync`, `getStorage`, `setStorage`      | supported                                   |
| `wx.showToast`                                                         | supported                                   |
| `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`           | supported                                   |
| `wx.getSystemInfoSync` (`statusBarHeight`, `theme`, …)                 | supported                                   |
| `wx.showModal`                                                         | not answered — replaced by an in-page sheet |
| `wx.showLoading`, `wx.request`, `qchat.setColorScheme`                 | not answered — not used                     |

Where an API is missing the demo never fakes success: it draws the confirmation
in the page and says so on the About screen.

## Things that surprise people

- **The header.** There is no `navigation-bar` tag an author can use, and the
  host capsule floats over the top-right corner. Each page draws its own header,
  pads it by `statusBarHeight`, and reserves `padding-right: 104px` for the
  capsule.
- **Theme.** `qxColorScheme: "auto"` and CSS `[data-theme="dark"]` tokens only.
  There is no `wx.onThemeChange` and no `qchat.setColorScheme` call.
- **Dataset.** This host delivers `event.dataset` at the top level; the developer
  guide documents `event.currentTarget.dataset`. The page helpers read both, so
  the sample runs on either shape.
- **Page methods.** A page instance carries its own methods, so `onLoad` can call
  `this.refresh()` and a handler can call `this.showToast(...)`. Components get
  their `methods` on the instance for the same reason.

## Run it

`@qchat/miniapp-test-harness` compiles the package and runs it end to end in
Node — real engine, real render tree, stub storage:

```powershell
cd packages/miniapp-test-harness
npx tsx --test --test-timeout 15000 test/demo.test.ts
```

The eight tests cover compilation and WXSS scoping, first-launch seeding, an
empty stored list, tabs and filters, quick add / component events / storage,
detail edits and back, delete-then-back, and the dark theme plus About page.

## Open it on the phone

Source alone does not appear in the QChat store. To open the demo on a device,
publish it through the Developer Center first:

1. Register a new app (`qchat.demo` is the id this package assumes).
2. Upload this directory as the build.
3. Release it, then install the release on the phone.

Only apps that have been published and released are visible to the store and the
Mini App hub.

## Build it in Mini App Studio

The project folder ships `project.config.json` with `"qchat": { "appId": "qchat.demo" }`,
so opening this folder as a project and pressing Build works without a cloud
binding. If Studio reports `Both --project and --app-id are required.`, the
folder was opened before that file existed (or the file is missing): reopen the
project, or bind it to an app in the cloud panel. From a terminal the same build
is:

```powershell
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs `
  --project packages/miniapp-examples-v2/qchat-demo `
  --app-id qchat.demo `
  --out "$env:TEMP/qchat-demo-build"
```

The output is an unsigned `.qxpkg`, `view.json` and `manifest.json`; the
Developer Center publishes the package unchanged (ADR 042).
