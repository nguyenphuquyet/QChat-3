# ADR 037 — The desktop Developer IDE edits the real WXML project and builds with the one compiler

- **Status:** ACCEPTED (M10 task 1)
- **Date:** 2026-11-29
- **Milestone:** M10 (Desktop Developer IDE)
- **Implements:** the "Desktop IDE" row of the V8.7 milestone plan, the
  `apps/miniapp-ide` entry in `docs/qapp-removal.md` (rows 46–49) and the
  `packages/miniapp-compiler` contract already shipped in M6/M7.
- **Supersedes:** the TSX/QuickJS Studio described in `apps/miniapp-ide/README.md`
  (`.japp` packages, `@mna/qchat`, the qapp CLI) for everything except the Tauri
  window shell and Monaco.

## Context

`apps/miniapp-ide` is the old Studio. It edits a TypeScript/TSX project, shells
out to a bundled `@mna/qchat` CLI, typechecks against a generated SDK typings
file and produces a `.japp` archive for the retired Flutter QuickJS runtime. It
has no concept of `app.json`, pages, WXML, WXSS or WXS, and its preview panel
summarises a package instead of rendering it.

The V8.7 platform is a different product:

- The unit of authorship is a **Mini App package directory**: `app.json`,
  `app.js`, `app.wxss`, and one `.wxml`/`.wxss`/`.js`/`.json` set per declared
  route (plus optional subpackages, custom components and `require`d modules).
- The only build path is `packages/miniapp-compiler` (`buildViewBundle`,
  `createAppPackage`, `createAppPackageFromDirectory`). It already emits the
  `build/view.json` bundle the host renders and the signed `.qxpkg` the server
  stores. Nothing else may compile a page.
- The runtime is the real host pair: `@qchat/miniapp-view-runtime` (render
  plan → DOM) and `@qchat/miniapp-service-runtime` (page JS in an isolated
  engine), wired by the same bridge envelopes as the phone.
- Developer accounts, apps, projects, builds, versions and releases live in
  `/api/v1` (M9). The IDE is a client of that surface, not a second backend.
- `docs/qapp-removal.md` rows 46–49 mark the IDE shell `ADAPT` and the TSX
  tooling, bundled qapp resources and templates `REPLACE` in M10.

Three product constraints shape the design:

1. **What the developer edits must be what ships.** A WYSIWYG layer, a TSX
   dialect or a separate preview compiler would let the editor and the store
   disagree. The editor opens the package directory the compiler reads.
2. **A simulator is not a device.** It is useful, but it must be labelled as a
   simulator and must not be described as device evidence.
3. **No credential in a web view.** The IDE is a Tauri web view; a refresh token
   in `localStorage` is readable by any injected script. It goes to the OS
   credential store.

## Decision

### 1. Keep the shell, replace the product

Tauri 2, React 19, Vite and Monaco stay. The Rust side keeps the window,
resizers, file dialogs and the small filesystem/watch commands it already has.
Everything under `src/lib/qapp/`, `qchat-sdk.generated.ts`, `templates.ts`,
`PreviewPanel.tsx`, `scripts/prepare-cli.mjs` and
`src-tauri/resources/qapp/` was removed in M10 task 9. The `miniapp-ide.yml`
workflow no longer builds `@mna/qchat` or probes a qapp CLI, and it now fails if
any of those paths or the legacy CLI command names reappear.

The window title, product name and bundle description change from "TSX mini
apps"/`.japp` to WXML projects/`.qxpkg`. The identifier stays
`io.qchat.miniapp.studio` so an existing install upgrades in place.

### 2. The project on disk is the package

A Studio project is a directory containing `app.json`. Opening a folder reads
the tree; the editor writes files back with the same relative paths. There is
no sidecar database of documents and no import step.

`packages/miniapp-compiler/src/project.ts` (M10 task 1) defines the layout and
the scaffold:

- `MINIAPP_PROJECT_FILES` is the canonical list (`app.json`, `app.js`,
  `app.wxss`, `pages/index/index.{wxml,wxss,js,json}`) and is the single source
  the IDE's "new project" and "new page" actions use.
- `scaffoldProject({ name, appId, scheme })` returns the file map, a valid
  `app.json` with one declared route, a `Page({ data })` script, QChat theme
  tokens in `app.wxss`, and a page that renders.
- `pageScaffold(route, title)` returns the four route files for a new page and
  the `app.json` patch the caller must apply, so a new page cannot exist in the
  tree without being declared.
- The module is compiler-owned, not IDE-owned, so the scaffold is compiled by
  the same tests that compile a hand-written project.

Routes are validated with the contracts package (`isSafeRoute`), and the
scaffold is proven by running `buildViewBundle` over it in
`packages/miniapp-compiler/test/project.test.ts`.

### 3. One compiler, invoked in a bundled Node sidecar

The IDE never re-implements compilation. It runs the workspace compiler in a
child Node process bundled as a Tauri resource:

```
studio-build  <project-dir>  <out-dir>  [--json]
```

The sidecar:

- calls `createAppPackageFromDirectory(root, options)` (unsigned local build)
  or `buildViewBundle` only, depending on the action;
- writes `build/view.json` and, for a local install, an unsigned `.qxpkg`;
- prints one JSON object: `{ ok, diagnostics, bundlePath?, packagePath?,
  bytes?, sha256? }`, with diagnostics already carrying `file`, `line`,
  `column` and a registry code;
- exits non-zero only on a crash, never to signal a compile error.

A local build is **unsigned** and marked as such in the UI. The signed artifact
is produced by the server's build worker and signing service (ADR 027/029);
the IDE downloads it from `GET /builds/:id` or the package route. The IDE does
not hold a signing key.

The Rust command keeps the existing `run_cli`-style timeout and output cap, so
a hung compile cannot freeze the window.

### 4. Language services: Monaco built-ins plus the real registries

| Language | Service |
|---|---|
| JavaScript / TypeScript | Monaco's bundled worker (syntax, semantic, quick fixes) |
| JSON | Monaco's JSON worker, with the manifest schema from `@qchat/miniapp-contracts` as the schema for `app.json` and page `.json` |
| WXML | Custom tokenizer + Monarch grammar; completion from `COMPONENT_REGISTRY` (tags and attributes), `wx:` directives, and the project's declared routes/components |
| WXSS | CSS language plus a marker for `rpx`, `@import` and the rejected `prefers-color-scheme` query |
| WXS | JavaScript grammar in a WXS module kind, with the WXS subset documented in the editor |

Diagnostics are not recomputed by a second parser. The build result is fed back
into Monaco markers keyed by file and range, and a "check" action runs the
compiler alone. Completions for `qchat.*` APIs come from the contracts `apis.ts`
registry, and permission names from `permissions.ts`, so a new API appears in
the editor when the registry changes, not when a generator is rerun.

### 5. The simulator runs the real runtime, and says so

The simulator panel embeds a same-origin document that loads the built
`view.json` into `@qchat/miniapp-view-runtime` and the page scripts into
`@qchat/miniapp-service-runtime`, behind the same bridge as the host. It
supports route navigation, `wx:if`/`wx:for`, events, storage, the theme contract
and the permission prompts the app declares.

It is labelled **Simulator** in the panel header and in the status bar, and it
does not claim device parity. Host-only behaviour (real WebView quirks, OS
keyboard, device safe areas, real network policy) is explicitly out of scope and
is listed in the M10 report. The device check is the dev-channel install on a
phone, which stays `BLOCKED` until hardware is available.

### 6. Sign-in stores the refresh secret in the OS credential store

`POST /api/v1/auth/developer/session` returns a short-lived access token and a
refresh token (ADR 023); `POST /api/v1/auth/developer/refresh` exchanges the
refresh secret for a new access token and rotates the secret (the new secret is
written back to the same entry). The IDE:

- keeps the access token in Rust memory only; the WebView never receives a
  token of either kind;
- writes the refresh token through the OS credential store
  (Windows Credential Manager / macOS Keychain / libsecret), never to
  `localStorage`, a JSON file or the WebView;
- refreshes in Rust, answers one 401 with one refresh and one retry, and hands
  the WebView only the account label (server, user id, e-mail, nickname), which
  is not a secret;
- clears the stored secret when the server answers `INVALID_REFRESH`;
- has one explicit "Sign out" that revokes the session on the server
  (`DELETE /api/v1/auth/developer/session`) and deletes the stored secret.

The API key path stays available for headless use but is not offered in the
Studio UI in M10; a key is never stored in a project folder.

### 7. The IDE is a thin `/api/v1` client

| Studio action | Route |
|---|---|
| Sign in / refresh / sign out | `POST /auth/developer/session`, `POST /auth/developer/refresh`, `DELETE /auth/developer/session` |
| Apps | `GET/POST /apps`, `GET/PATCH /apps/:appId` |
| Projects and source | `GET/POST /apps/:appId/projects`, `PUT /projects/:id/source` |
| Build | `POST /projects/:id/builds`, `GET /builds/:id`, `POST /builds/:id/cancel` |
| Package download | `GET /builds/:id/package` (signed URL), `GET /packages/:id` |
| Versions and channels | `GET /apps/:appId/versions`, `POST /releases`, `GET /apps/:appId/releases` |
| Permissions and compatibility | `GET/POST /apps/:appId/permissions`, `GET /compatibility` |

Every mutation sends `x-qchat-csrf: 1` when it is cookie-backed; the IDE uses
the bearer token it holds, so it sends `Authorization` and no cookie. Errors are
the v1 envelope (`{ error: { code, details? }, requestId }`) and are shown with
the request id. The IDE never calls `/api/miniapps/*`.

Binding a local folder to a server project stores the project id in the folder
(`project.config.json`, the `qchat` object, a non-secret file). The source upload
is a deterministic archive of the package directory, so a re-upload of unchanged
files has the same content hash and the build pins one revision.

### 8. Releases and device preview

The IDE can create a version from a successful build, publish a release to a
channel with a rollout percentage, and roll back (ADR 030). Device preview uses
a dev-channel release and a `qchat://miniapp/<appId>?channel=dev` deep link,
shown as a QR code. The server's channel set includes `dev` (ADR 030); the store
projection never reads it, so a preview release cannot leak into the public
listing. The phone install and the deep link are `BLOCKED` on a device; the IDE
only produces the link and records that it was not opened.

### 9. CI

`miniapp-ide.yml` keeps one Linux job for typecheck and the web build, plus the
existing OS matrix for installers. It adds the compiler test/typecheck to the
Linux job, drops the `@mna/qchat` build and the qapp probe, and checks that the
scaffold compiles. macOS installer minutes stay opt-in (the workflow already
runs the matrix only on dispatch/push to `main`); any macOS minutes spent are
recorded in `STATUS.md` §2.

## Consequences

- The editor and the store read the same files and the same compiler, so a
  green local build and a green server build cannot disagree about syntax.
- The IDE loses the TSX typechecker. JS/TS still typecheck through Monaco's
  worker for editor feedback, but the authoritative check is the compiler.
- A local package is unsigned by design. The UI must not present it as
  installable on a device; the signed artifact comes from the server.
- The simulator is honest but incomplete: it is a rendering and behaviour
  harness, not a device. Device parity remains a `BLOCKED` evidence item.
- The Rust credential-store command adds a platform dependency; the Linux build
  needs libsecret, which the CI image and the `.deb` metadata must include.
- Removing the qapp resources shrinks the installer and removes the last
  `@mna/qchat` consumer in the repository.

## Tests

- `packages/miniapp-compiler/test/project.test.ts` proves the scaffold layout,
  route validity, the new-page patch and that the scaffold compiles to a view
  bundle.
- `packages/miniapp-compiler/test/source-archive.test.ts` proves the upload
  archive is byte-identical across runs, skips dependency/VCS noise and refuses
  a folder without a root `app.json`; `tests/miniapp-ide-sidecar.test.ts` runs
  the bundled `source.mjs` twice and compares the bytes.
- `tests/v1-developers.test.ts` covers the refresh route (rotation,
  `INVALID_REFRESH`, a too-short secret) and `tests/persistent-sessions.test.ts`
  covers one-time refresh rotation in the store.
- `pnpm --filter @qchat/miniapp-compiler test` and `typecheck` run in the
  compiler job; `pnpm --filter @qchat/miniapp-ide typecheck` and `build:web` run
  in `miniapp-ide.yml`, which also runs `source.mjs --help` and archives the
  probe project.
- The IDE has no automated end-to-end UI test. Opening a folder, a local build,
  a real sign-in, an upload and a device install are `UNVERIFIED` and, where
  they need a live server or phone, `BLOCKED`.
