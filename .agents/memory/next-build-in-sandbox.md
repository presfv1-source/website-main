---
name: Running next build alongside the dev workflow
description: How to run a production build in this repl without colliding with the always-on dev server
---

Running `npm run build` (next build) while the `Start application` dev workflow is
running fails with `Unable to acquire lock at .next/lock`. The dev server is a
custom `tsx server.ts` process; the workflow auto-restarts if killed, so you cannot
simply stop it to build.

**How to apply:** build into a separate dist dir. `next.config.ts` supports
`distDir: process.env.NEXT_DIST_DIR || ".next"` (add temporarily, revert after).
Run e.g. `NEXT_DIST_DIR=.next-build npm run build`.

**Why detached background builds look "stuck":** the sandbox reaps long-lived
detached/background build processes during the post-static trace-finalization step,
so the `echo BUILD_DONE_EXIT=$?` marker often never gets written even though the
build succeeded. Turbopack progress uses control chars that `strings` filters out,
so a `strings` tail can look frozen mid-compile.

**Most reliable way to run a full build to completion:** neither foreground bash
(reaped at the 2-min tool timeout) nor `setsid`/`nohup`/`disown` survive — the
sandbox kills orphaned processes when the launching tool shell exits. Instead
configure a *temporary console workflow* (Replit keeps it alive across tool calls):
`configureWorkflow({ name:"verify-build", command:"rm -rf .next-verify && env
NEXT_DIST_DIR=.next-verify npx next build; echo SENTINEL_EXIT=$?",
outputType:"console" })`, poll `getWorkflowStatus` until `state==="finished"`, read
`SENTINEL_EXIT=0` in its output, then `removeWorkflow`. Run heavy typecheck/build
*sequentially* — two at once starves CPU and the second gets reaped.
