# PHASE 0 — inventory baseline

Date: 2026-12-03
Pinned base library: **v3.18.1** (ADR 005)

## Purpose

PHASE 0 turns `wechat_miniprogram_runtime_functions_full.md` into a tracked,
regenerable inventory. It writes no runtime behaviour; it makes coverage
countable so later phases can prove progress instead of claiming it.

## Generator

`scripts/build-wechat-inventory.mjs`:

- Parses 928 entries from the source list: the section-0 framework globals and
  lifecycle names plus every bullet under sections 1–12.
- Assigns each entry a stable ID (`RUNTIME-0001` …), its section and subsection,
  and a source class:
  - `OFFICIAL_VERIFIED` for official sections,
  - `UNVERIFIED` for sections marked "(bổ sung)",
  - `INTERNAL_RUNTIME_MECHANISM` for framework globals, lifecycle and instance
    methods.
- Derives a conservative status baseline:
  - `VERIFIED` when a test file mentions the name,
  - `IMPLEMENTED` when runtime code mentions it,
  - `PARTIAL` when only the API registry declares it,
  - `MISSING` otherwise.
- Writes:
  - `docs/compatibility/wechat-runtime-implementation-inventory.json`
    (canonical, one record per source entry),
  - `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md`
    (generated tables; never edited by hand).

Payment entries stay official but are marked `DEFERRED` by policy; no entry is
merged or deleted.

## Baseline at the end of PHASE 0

| Status | Entries |
| --- | ---: |
| VERIFIED | 106 |
| IMPLEMENTED | 59 |
| PARTIAL | 9 |
| MISSING | 740 |
| DEFERRED | 14 |
| **Total** | **928** |

## Known limits of the baseline

The status is textual evidence, not behaviour. A name mentioned in a test can
still be a `typeof` check, and a runtime mention can be a facade that fails at
call time. Later phases replace the baseline through behavioural tests and
`docs/compatibility/wechat-runtime-overrides.json`; the matrix stays generated.
