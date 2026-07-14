# Source of Truth Report

_Last updated: 2026-05-29_

## TL;DR

**The running Replit workspace at the repository root is the single canonical
source of truth.** It is the only copy that builds, typechecks, runs the test
suite, and is deployed. Every `.zip`, `.txt`, and `attached_assets/` archive in
the repo is a historical snapshot or export — **none of them should be merged
back in**. They are kept only as point-in-time references and can be ignored (or
deleted) for launch purposes.

## What "canonical" means here

- It is what `npm run dev`, `npm run build`, and `npm run typecheck` operate on.
- It is what the deployment publishes.
- It contains the latest fixes (consent gating, commitment pursuit cron,
  handoff observability, security route gating, etc.).
- The archives below are *older* than the live tree and contain no code that is
  missing from the workspace.

## Inventory of non-canonical exports/snapshots

These are exports produced over the project's life (for sharing with ChatGPT,
sending to reviewers, diagnostics, etc.). They are **all stale relative to the
live workspace** and must not be treated as source.

### Root-level archives

| File | Size | Date | What it is | Action |
| --- | --- | --- | --- | --- |
| `leadhandler-web.zip` | ~6.7 MB | 2026-05-29 | Most recent full export of the workspace | Ignore (export, not source) |
| `leadhandler-source.zip` | ~2.8 MB | 2026-04-30 | Older source export | Ignore |
| `leadhandler-chatgpt.zip` | ~1.2 MB | 2026-04-30 | Trimmed bundle for ChatGPT review | Ignore |
| `leadhandler-grok-source.txt` | ~2.6 MB | 2026-03-23 | Flattened source dump for an LLM | Ignore |
| `leadhandler-grok-core.txt` | ~0.5 MB | 2026-03-23 | Flattened core dump for an LLM | Ignore |
| `LeadHandler.ai source for ChatGPT` | 0 bytes | 2026-04-30 | Empty placeholder | Delete (junk) |
| `LeadHandler.ai source (post-audit)` | 0 bytes | 2026-04-30 | Empty placeholder | Delete (junk) |

### `exports/`

| File | Notes |
| --- | --- |
| `leadhandler.zip` (~95 MB) | Oldest, largest full export (2026-04-30) — ignore |
| `leadhandler-web.zip` (~58 MB) | Large export with build artifacts (2026-05-21) — ignore |
| `leadhandler-project.zip` (~8.9 MB) | Project export (2026-05-24) — ignore |
| `leadhandler-25mb.zip`, `leadhandler-for-chatgpt.zip`, `leadhandler-source.zip` | Sharing bundles — ignore |
| `fub-sync-diagnostic.zip` / `.tar.gz` | FUB sync diagnostic snapshot — ignore |
| `logos/` | Brand asset folder (in use elsewhere) — keep |

### `dist/`

| File | Notes |
| --- | --- |
| `leadhandler-web.zip` (~150 MB) | Includes `node_modules`/`.next` — ignore |
| `leadhandler-1-config-and-lib.zip`, `-2-app-routes.zip`, `-3-tests-and-scripts.zip` | Split bundles for upload size limits — ignore |
| `leadhandler-source-bundle.txt` (~5 MB) | Flattened source dump — ignore |

### `artifacts/`

| File | Notes |
| --- | --- |
| `leadhandler-source.zip` (~1.9 MB) | Older source export — ignore |
| `mockup-sandbox/` | Mockup sandbox artifact — keep (separate tooling) |

### `attached_assets/`

| File | Notes |
| --- | --- |
| `leadhandler-web-optimized-2026-05-19_*.zip` (~8.9 MB) | User-attached workspace snapshot — ignore |
| `leadhandler-final-pilot-hardening_*.zip` (~43 KB) | User-attached patch bundle (the "Cursor" hardening patch) — its changes are already in the live tree; ignore | 
| `*.png` (many) | Screenshots from prior sessions — keep as references |

### `.local/exports/`

| File | Notes |
| --- | --- |
| `leadhandler-for-chatgpt.zip` | Sharing bundle — ignore |

## Merge / ignore decision

- **Merge:** nothing. No archive contains code that is newer than, or missing
  from, the live workspace.
- **Ignore:** every archive listed above for the purposes of launch.
- **Safe to delete (optional cleanup, not required for launch):** the two 0-byte
  placeholder files at the repo root, and the large `dist/` / `exports/`
  archives that bloat the repo. Deleting them has no functional impact because
  nothing imports from them. This report does not delete them (this task is
  documentation-only); it only records that they are non-canonical.

## How to confirm canonical-ness yourself

```bash
npm run typecheck   # operates on the live tree
npm run build       # operates on the live tree
npm run test        # operates on the live tree
```

If you ever need to compare an archive against the live tree, unzip it to a
scratch directory and `diff -r` — but expect the live tree to be ahead.
