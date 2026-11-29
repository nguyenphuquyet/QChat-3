# ADR 025 — Projects and private source upload

- **Status:** ACCEPTED (implemented in M9 task 4, projects half)
- **Date:** 2026-11-29
- **Milestone:** M9 (apps and projects)
- **Implements:** the project routes in the `/api/v1` route map (`STATUS.md` §20).

## Context

An app is a public identity. The developer's work happens in one or more
source trees under that app: a WeChat-style `app.json` plus `wxml`/`wxss`/`ts`
files, or a framework project that the compiler adapts. Builds compile a source
tree into a package; they do not take a ZIP from the request body themselves.

Three questions had to be answered: what a project is, where its source lives,
and who may replace it. The source is the most sensitive artifact a developer
uploads — it contains unfinished code, internal names and possibly secrets — so
it must never share a public path with a published package.

## Decision

### 1. A project is a private source tree, not a package

`MiniAppProject` hangs off `MiniApp` with a cascading foreign key:

| Field | Meaning |
|---|---|
| `id` | Immutable identity used by builds and routes |
| `miniAppId` | Owning app; a transfer moves the project with the app |
| `name`, `description` | Developer-facing labels |
| `slug` | Local, lowercase identifier, unique per app, immutable |
| `storageKey`, `sourceSha256`, `sourceBytes`, `sourceRevision` | The current source revision, all zero/empty until the first upload |
| `createdBy` | QChat user id of the creator |

`slug` is immutable for the same reason `appId` is: builds and uploads
reference the project by id, and renaming the slug would make two checkouts
disagree about which project they are pointing at. A rename changes `name`.

`(miniAppId, slug)` is unique, so two projects in one app cannot collide; a
duplicate is `ALREADY_EXISTS` (409), like a duplicate `appId`.

### 2. Visibility follows the app

| Action | Who |
|---|---|
| List and read projects | every member of the owning developer account |
| Create, edit, delete, upload source | every role except `VIEWER` |

Every query is scoped through `MiniApp.developerId`. Another account's project
is a 404, never a 403, so the route does not confirm that a project id exists.
The handler and the store both check the role.

### 3. Source is an immutable, revisioned object

`PUT /projects/:id/source` is the only binary route in `/api/v1`. The router
accepts exactly one media type (`application/zip`), at most 8 MB, and returns
the raw bytes to the handler; every other route keeps the 128 KB JSON parser.
A wrong type is `UNSUPPORTED_MEDIA_TYPE` (415), an oversized body is
`BODY_TOO_LARGE` (413), and an empty body is `BODY_REQUIRED` (400).

The archive is stored under

```
sources/<appId>/<projectId>/r<revision>-<nonce>.zip
```

with a key validator separate from the build prefix (`miniapps/...`), so a
build key can never read or overwrite a source object and vice versa. The nonce
makes each upload a new immutable object: a failed or conflicting write never
overwrites the revision a build is reading.

The row moves to revision `n + 1` with a scoped `updateMany` on
`sourceRevision = n`. Two concurrent uploads cannot both win: the loser gets
`SOURCE_CONFLICT` (409) and its object is deleted. After a successful update the
previous object is deleted best-effort — an orphan is a storage-sweep problem,
not a request failure.

### 4. What upload validates, and what it does not

Upload is a structural gate, not a compiler:

- the archive is a readable ZIP with safe names, no encryption, no symlinks, no
  executables, and only known source extensions;
- exactly one `app.json`, at the root or inside one top-level folder, and every
  other file lives under that same folder;
- `pages` is a non-empty list of unique safe routes;
- `subPackages`/`subpackages`, when present, use safe, non-reserved,
  non-overlapping roots and safe routes.

The shared route and path rules come from the contracts package's
dependency-free `validate.ts`, so the server cannot drift from the installer.
The full manifest contract (`entry`, `permissions`, `qxColorScheme`, `files`,
signature) is validated by the compiler in task 5, where the whole contracts
package is importable outside the Next build. The Turbopack limitation recorded
in ADR 024 is why the server does not import `manifest.ts` or `subpackages.ts`
directly.

An upload that fails validation stores nothing and does not bump the revision.
The error code is specific (`SOURCE_MANIFEST_MISSING`, `SOURCE_ZIP_FILE_TYPE`,
`SOURCE_MANIFEST_INVALID`, …) so the Developer Center can point at the file.

### 5. Delete

Deleting a project deletes its row and then removes the source object
best-effort. A project with builds is refused with `PROJECT_HAS_BUILDS` (409)
instead of cascading them away; the cascade in the schema exists for account
deletion, not as a way to lose history. The rule arrived with the builds table
in task 5.

## Consequences

- Source never shares a bucket prefix, a key shape or a route with a package.
- A build can pin `(projectId, sourceRevision)` and the object it names cannot
  be mutated afterwards.
- An upload is O(1) extra storage: one new object per revision, the previous
  one removed.
- The Developer Center gets precise, file-oriented errors without the server
  compiling anything.
- A source archive with no `app.json`, or with a flat/extra layout, is refused
  before storage; the compiler still owns everything semantic.

## Tests

`tests/v1-projects.test.ts` — 14 tests: create and audit, slug rule, duplicate
slug, per-developer scoping, viewer read-only (read, edit, delete, upload),
developer edit with empty and immutable patch, uuid and foreign-id handling,
delete and audit, upload with revision and SHA-256, upload rejection (media
type, empty, not a ZIP, missing manifest, executable, unsafe page), session
requirement, `inspectSource` (flat/nested root, ambiguous manifest, reserved
subpackage root, duplicate page) and the storage adapter (source round-trip,
build/source key separation, traversal refusal, delete).

`tests/v1-router.test.ts` — 5 new tests for the binary body mode: raw bytes,
media type, cap, empty body and a JSON route refusing a ZIP.
