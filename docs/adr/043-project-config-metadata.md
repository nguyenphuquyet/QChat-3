# ADR 043 — Studio metadata lives in `project.config.json`

- **Status:** ACCEPTED
- **Date:** 2026-12-02
- **Supersedes:** the `.qchat/project.json` part of ADR 037 §7
- **Related:** ADR 011 (installed layout), ADR 014 (source targets), ADR 037
  (desktop IDE), ADR 039 (device service host)

## Context

ADR 037 put the Studio's binding — `appId`, `projectId` and the permission
declarations for the next build — in `.qchat/project.json`, a hidden folder the
Studio also used for build output and simulator storage. The owner asked why a
project could not look like the WeChat project he already has: a folder of
`app.json`/pages plus `project.config.json` and `sitemap.json`.

Two facts decided the split:

- `project.config.json` is the file WeChat tooling reads and writes, and the
  compiler already reads its `miniprogramRoot` to detect a UniApp/Taro output
  (ADR 014). It is a natural home for a tool's own non-secret metadata, and the
  package builder already excludes it from a `.qxpkg` (`SKIP_ROOT_FILES`), so
  nothing it holds can leak into a release.
- `sitemap.json` is a WeChat search-index file with a fixed shape (`desc`,
  `rules`). QChat has no search index, the compiler never reads it, and the
  package builder would ship it verbatim — so it stays a WeChat-only file and
  the Studio neither creates nor writes it.

Build output, the simulator's storage and the source ZIP are not project
metadata: they are a cache that is regenerated from the sources. Moving them out
of the project would need the build, simulator and source commands to pass an
output directory on every call and would orphan the cache when a folder is
renamed, for no gain the owner asked for.

## Decision

1. The Studio binding moves into the `qchat` object of `project.config.json`:

   ```json
   {
     "compileType": "miniprogram",
     "libVersion": "latest",
     "qchat": { "appId": "qchat.demo", "projectId": "p_123", "permissions": ["storage"] }
   }
   ```

2. Every key the Studio does not own is preserved on write. WeChat DevTools
   writes the same file, so a save merges into the existing document and only
   replaces `qchat`; a malformed file is rebuilt from scratch rather than merged
   into garbage.
3. Only `qchat` is read. WeChat's lowercase `appid` is a WeChat app id, not a
   QChat app id, so it is never used as a binding.
4. A new project writes one `project.config.json` and no `.qchat/` folder.
5. An existing project keeps working: the binding is read from
   `project.config.json` first, then from the legacy `.qchat/project.json`; the
   first save writes the values into `project.config.json` and deletes the
   legacy file, so there is one source of truth. The rest of `.qchat/`
   (`build/`, `simulator/`, `source.zip`) is unchanged and remains a cache.
6. `sitemap.json` is not created or written.

## Consequences

- A project folder is `app.json`, `app.js`, `app.wxss`, `pages/`, plus
  `project.config.json`; the same folder opens in WeChat DevTools with its
  `compileType`/`libVersion` intact and the Studio's keys preserved.
- `project.config.json` is part of the deterministic source archive, so a build
  worker sees the same `miniprogramRoot` the Studio does; it is never part of an
  installed `.qxpkg`.
- The `.qchat/` folder is now purely a cache. Deleting it loses no metadata:
  the next build recreates `build/` and the simulator recreates its storage.
- A folder copied from an older Studio version migrates on the next save, not on
  open, so opening a project never writes to it.
