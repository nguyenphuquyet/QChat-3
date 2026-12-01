# ADR 014 — Source targets: subpackages, npm, UniApp and Taro

- **Status:** ACCEPTED (implemented in M7 task 4; Node and Dart tests pass,
  every device claim is `UNVERIFIED`). Amended 2026-12-01: packages are
  unsigned (ADR 042), so the source-target rules are checked without a
  signature.
- **Date:** 2026-11-29
- **Milestone:** M7 (task 4)
- **Implements:** section 6 of the specification. Extends ADR 008 (package),
  ADR 011 (installed layout) and ADR 012 (view bundle).

## Context

A WeChat Mini Program is not always one flat source tree. Three shapes are
common in the wild:

1. **Subpackages.** `app.json` groups pages under `subPackages` roots so the
   first launch downloads less. An *independent* subpackage may be opened
   without the main package, so it cannot use `app.js`, `app.wxss`, app-level
   components or any file outside its own root.
2. **npm dependencies.** A page calls `require("lodash")`; the developer tools
   copy the package into `miniprogram_npm` and rewrite the call. Only CommonJS
   packages that do not need Node or a native addon work.
3. **Framework output.** UniApp and Taro do not ship a Mini Program tree as
   source; they generate one (`dist/dev/mp-weixin`, `dist/build/mp-weixin`,
   `unpackage/dist/...`, `dist`) and point `project.config.json` at it.

QChat's package is signed over a manifest with a fixed route table (ADR 008),
and its Service Runtime resolves package paths only (ADR 009). The build must
therefore decide, before signing, what the runtime will see. Doing any of this
at runtime would mean reading `node_modules`, guessing a framework or letting a
package escape its root on the phone.

## Decision

### 1. Subpackages are validated once and merged into the manifest

`packages/miniapp-contracts/src/subpackages.ts` is the single validator:

- `parseSubPackages(value, mainPages)` accepts up to 16 packages and 64 pages
  per package. A root is a safe package path; it may not be `app`, `build`,
  `npm`, `node_modules`, may not be declared twice and may not contain another
  root.
- Every page route is relative to its root; the full route is `root/page`. A
  full route may not collide with a main-package page or with another
  subpackage, and may not appear twice.
- `isInsidePackage(path, root)` and `subPackageForRoute(packages, route)` are
  the only membership tests; the compiler, the manifest and the installer use
  them instead of string prefixes of their own.

The manifest keeps one route table:

```ts
interface MiniAppManifest {
  pages: string[];            // main pages followed by subpackage pages
  subPackages?: SubPackage[]; // { root, pages, name?, independent? }
}
```

`pages` is the merged table, so routing and the installer do not need a second
lookup. `subPackages` is part of the signed manifest. A manifest that predates
the field has no `subPackages` key and stays byte-identical; a package emits it
only when `app.json` declares one. `entry` must be a main-package page.

### 2. The view bundle marks each page's owner

`buildViewBundle` compiles every route and records the owner:

```ts
interface ViewBundlePage {
  wxml: SerializedWxml;
  css: string;
  config: Record<string, unknown>;
  package?: { root: string; name?: string; independent: boolean };
}
```

An ordinary subpackage page still receives `app.wxss` and app-level
`usingComponents`, matching WeChat. An independent page receives neither,
because the main package may not be loaded when it opens. The compiler then
enforces the boundary on the independent page's own file set:

- every `.json`, `.wxml`, `.wxss`, `.js`, component file, WXS file and WXSS
  `@import` target must satisfy `isInsidePackage(file, root)`;
- every literal `require` in the page, its components and their transitive
  `.js` graph is resolved with `resolveRequireTarget`; a target outside the
  root, a bare npm/root-relative request or a dynamic `require` fails the
  build.

A build failure is `COMPILER_DIAGNOSTIC`; there is no "warn and continue"
mode.

### 3. npm is copied at build time and the call is rewritten

`packages/miniapp-compiler/src/npm.ts` implements the compatible CommonJS
subset. It walks every `.js` file that will ship, scans it with the lexical
`scanRequires`, and for each bare literal request:

1. resolves the package from the nearest `node_modules`, walking up to the
   project root (so pnpm's symlinks and nested dependencies work);
2. reads its `package.json` `main` (or `index.js`) and resolves a subpath with
   the usual file / `.js` / `index.js` rules;
3. copies the package's allowed files to `npm/<name>/...`;
4. rewrites the call to `require("npm/<name>/<entry>.js")`.

The rewrite is the important part: the Service Runtime already resolves any
package-relative path, so **no runtime resolver, native code or manifest field
changes**. `resolveModulePath` keeps rejecting `node_modules/`, and a bare
request that was not rewritten still fails loudly at runtime.

The scanner records each literal's source span (`RequireCall.start/end`), and
`rewriteRequires` replaces spans right-to-left, so the rest of the file is
byte-identical. Comments, strings and template literals are skipped exactly as
they are for the boundary check.

Rejected with a diagnostic:

| Rejected | Why |
|---|---|
| `fs`, `path`, … and `node:*` | no Node globals in the Service Runtime |
| `binding.gyp`, `.node`, `gypfile: true` | native addons cannot run on the phone |
| `require(expr)` | the build cannot know which file to copy |
| `require("./x.json")`, non-JS extensions | the engine evaluates JavaScript only |
| an unresolved package | a silent omission would fail on the phone |
| two versions of one specifier | `npm/<name>` has one slot; the build fails instead of picking one |

Compatible means: CommonJS, pure JavaScript, no Node built-ins, no native
addon, no JSON module, no dynamic `require`, one version per bare specifier.
A package that reads `process` or `global` is outside the subset; the runtime
does not provide them.

### 4. UniApp and Taro are detected, never compiled from source

`packages/miniapp-compiler/src/source-target.ts` runs before the directory is
read:

- `project.config.json` `miniprogramRoot` wins when present; it must be a safe
  relative directory inside the project.
- Otherwise `package.json` dependencies identify the framework: any
  `@tarojs/*` is Taro, any `@dcloudio/uni-*` is UniApp, and no marker is
  native.
- A framework project is searched in `dist/dev/mp-weixin`,
  `dist/build/mp-weixin`, `unpackage/dist/dev/mp-weixin`,
  `unpackage/dist/build/mp-weixin` and `dist`, in that order. A native project
  must have `app.json` at the root.
- The first directory with `app.json` becomes the build root. Missing output is
  a diagnostic: building the framework's source would ship a tree the runtime
  cannot execute.
- `app.json` keys QChat does not implement (`plugins`, `workers`,
  `functionalPages`) fail the build instead of being ignored.

Tool files (`package.json`, `project.config.json`, `tsconfig.json`, …) are
never shipped. `node_modules`, `build`, `dist`, `unpackage` and
`miniprogram_npm` are never read as package files.

### 5. The Dart installer mirrors the manifest rules

`apps/mobile/lib/features/miniapps_host/miniapp_package.dart` parses
`subPackages` with the same limits and checks that every subpackage route is in
`pages` and that `entry` is a main-package page. `parseMiniAppManifest` is
public for tests but is documented as untrusted until
`verifyMiniAppPackage` has checked the Ed25519 signature. The installer never
writes a file before that check.

## Consequences

- One route table, one validator and one signed grouping. The compiler, the
  manifest, the installer and the tests cannot disagree about what a
  subpackage is.
- Independent subpackages are strict by construction: no `app.wxss`, no
  app-level component, no file or require outside the root. npm is outside the
  root, so an independent package cannot use npm; that is a recorded difference
  from WeChat, not a silent fallback.
- npm support needs no new runtime code and no native change. The cost is a
  build-time copy and a source rewrite, so line numbers in a stack trace refer
  to the rewritten file; the file name and module identity are unchanged.
- UniApp and Taro support builds the generated Mini Program, not the framework
  source. A framework feature that emits an unsupported `app.json` key fails
  the build with the key name.
- The `.qxpkg` fixtures keep their bytes: a package without `subPackages` emits
  the old manifest, and only the new `fixture-subpackages.qxpkg` exercises the
  new field.
- Every behaviour here is Node/Dart-verified only. A real-device run of a
  subpackage, an npm package and a UniApp/Taro output remains `UNVERIFIED`
  until the device checklist is executed.

## Evidence

- `packages/miniapp-contracts/src/subpackages.ts` — `parseSubPackages`,
  `isInsidePackage`, `subPackageForRoute`, the two limits.
- `packages/miniapp-contracts/src/manifest.ts` — `subPackages` field,
  merged-route validation, entry check.
- `packages/miniapp-compiler/src/build.ts` — subpackage routes, independent
  boundary, `ViewBundlePage.package`, `resolveRequireTarget`.
- `packages/miniapp-compiler/src/require-scan.ts` — `RequireCall`,
  `scanRequires`, `rewriteRequires`.
- `packages/miniapp-compiler/src/npm.ts` — `bundleNpmModules`.
- `packages/miniapp-compiler/src/source-target.ts` — `detectSourceTarget`.
- `packages/miniapp-compiler/src/package.ts` — `parseAppJson` merges
  subpackage routes; the signable manifest carries `subPackages`.
- `apps/mobile/lib/features/miniapps_host/miniapp_package.dart` —
  `MiniAppSubPackage`, `parseMiniAppManifest`, `_parseSubPackages`.
- `packages/miniapp-contracts/test/subpackages.test.ts` (9 tests),
  `packages/miniapp-compiler/test/subpackages.test.ts` (10 tests),
  `packages/miniapp-compiler/test/npm.test.ts` (7 tests),
  `packages/miniapp-compiler/test/source-target.test.ts` (6 tests),
  `apps/mobile/test/miniapp_package_test.dart` (6 new tests).
- `apps/mobile/test/fixtures/miniapp/fixture-subpackages.qxpkg` — signed with
  the fixed fixture key.
- ADR 008 (package format), ADR 011 (installed layout), ADR 012 (view bundle),
  ADR 016 (signing), section 6 of the specification.
