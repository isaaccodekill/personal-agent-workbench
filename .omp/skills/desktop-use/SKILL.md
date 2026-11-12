---
name: desktop-use
description: Use for native computer tasks in T3, including opening apps, switching windows, reading controls, and showing screenshots. Manages one foreground grant for the continuous task and handles app launchers that return no window.
---

Use OMP's Eval computer prelude. Read `omp://computer-use.md` with Eval's `read()` helper when the API is not already in context. Check capabilities before interaction; missing permissions are a blocker, not permission to use shell automation.

Prefer background window and accessibility operations. Acquire foreground control only when the task needs it. Reuse an active grant for the same continuous task; do not acquire/release around each step. Release in a final cleanup after the task completes or stops. Respect host interruption, Escape, denial, and cancellation. Never automatically reacquire a revoked grant or retry a timed-out action without checking its effects. A grant does not authorize unrelated external actions.

With the patched workbench runtime, use `computer.interact` for a single accessible control press or explicit activation. Read its guide for selectors and expected-value verification. Runtime code handles target resolution, readiness, action, observation, and failure classification. Do not duplicate those mechanics with manual retries. For activation, acquire one task grant first; the helper never requests one automatically. A failed or unconfirmed result releases control and must not be replayed automatically. Other gestures use the existing native helpers.

Discover app identifiers and paths with `computer.apps.list()`. A launcher's returned `window` may be null while its helper owns an existing UI (Docker is one example). Enumerate `computer.windows()` after opening and match the intended app and title. Inspect candidate metadata; if there are multiple plausible windows, resolve the ambiguity rather than picking the first. A null launch result alone is not proof the application failed to open.

Decide the success condition before acting. For background work, verify the requested visible result (for example Calculator displays 391); `focused: false` is normal and must not stop otherwise successful work. Report any automatic takeover fallback separately; it does not count as a pure background pass. For an explicit request to bring an app forward, verify foreground focus separately from whether input or capture works.

Only for explicit foreground switching: await the selected window's `observe()`, then enumerate `computer.windows()` again and match its ID to read a fresh `focused` state. Do not use the launch result's potentially stale `window.focused` field. Do not claim a switch succeeded merely because an activation request returned. At most two additional read-only observation checks may confirm a settling transition; do not repeat activation or acquire another grant. If focus remains unconfirmed, stop and report the limitation.

Capture only the relevant app window. Return the screenshot as image content through the documented computer/Eval API so T3 can display it; a local path in text is not a displayed screenshot. Verify the requested visible result and report any incomplete step plainly.

When reporting a failure, identify its stage: permission/capability, target discovery, input delivery, or result verification. Distinguish a rejected action from an accepted action with an unconfirmed result. Observe after an AX confirmation error before retrying, because the action may already have happened. A screenshot proves capture, not successful input. Preserve actual error details for diagnosis.

For regression checks, use `validation/desktop/baseline.json` in the workbench repository. Record the OMP runtime version alongside results and compare against matching source. Never treat a test interrupted by a server restart as a native input failure.
