# Personal Agent Workbench

A personal, extensible desktop agent application built around a customized T3 Code interface and Oh My Pi (OMP).

The ambition is to own the whole experience: how the agent reasons and works, which models it uses, how tools and skills behave, how results are visualized, and how the system improves over time. The eventual deliverable is our own macOS application distributed as a DMG.

**Status:** initial implementation. T3 source lives in `t3/`, imported from upstream as a Git subtree. The first workbench changes cover typography, a charcoal dark palette, panel motion, side-chat handoff feedback, and a conversation canvas connected to OMP through MCP over ACP. Canvas documents, proposed revisions, and pinned replies are persisted by T3. A scheduler and durable agent execution service are not implemented. Project name is a working title.

## The grand idea

Build a workbench that can:

- Use multiple model providers, beginning with ChatGPT sign-in through OMP; add LiteLLM and GitHub Copilot routes as needed.
- Run coding tasks with tools, skills, subagents, and context compaction.
- Support side conversations and bring useful findings back into the main conversation.
- Let a separate shadow advisor watch the main agent and offer corrections or steering.
- Create editable visual explanations on a canvas, with selection-based questions and edits.
- Recover conversations and eventually unfinished work across interruptions.
- Review daily conversations, identify weaknesses and wasted effort, and generate tested improvements to its own skills, tools, and harness.

We want full extensibility, not a collection of disconnected demos. Start with a useful working system, then improve the parts that matter in real use.

## Architecture and ownership

| Component | Intended responsibility |
| --- | --- |
| T3 Code fork | Desktop interface, chats, side chats, diffs, canvas, agent visibility, and settings |
| OMP | Agent execution, model access, tools, skills, delegation, compaction, and advisor behavior |
| Integration layer | Connect T3 to OMP and translate commands, events, session state, and custom capabilities |
| Custom extensions | Canvas operations, evaluation helpers, and personal workflows |
| Recovery service, later | Checkpoints, interruption detection, reconnection, and safe continuation |
| Daily improvement workflow | Session review, scoring, diagnosis, patch creation, evaluation, and reporting |

The tested starting connection is T3's local ACP provider running `omp acp`. A custom SDK integration remains an option if ACP cannot expose the behavior we need. We have not committed to replacing the working connection.

In the underlying Pi ecosystem, `pi-ai` handles model integration, `pi-agent-core` provides the agent loop and state machinery, and `pi-coding-agent` adds the coding-agent application and integration surface. OMP is the chosen starting distribution; we should not assume upstream Pi extensions or APIs are automatically compatible with OMP.

Durability is a separate design concern. We previously explored pi-durable and pi-durable-t3, but have not selected either as a dependency. Evaluate what they add before introducing another runtime or bridge.

## What we have already tested

Tests were performed through T3's interface in a disposable local project on November 10, 2026, using T3 Code Beta 0.1.8 and OMP 18.18.6. These are observations from that setup, not guarantees for every version or provider.

| Capability | Observed result |
| --- | --- |
| ChatGPT connection | OMP authenticated and completed live chats through T3, including Astra on the correct provider route |
| Side chat and Bring back | User confirmed the context and return-to-main workflow worked |
| Coding tools | Created a calculator and unittest suite; all three tests passed, including an independent run in T3's terminal |
| Diff review | T3 displayed the created files and changes |
| Subagents | Two workers ran concurrently: correctness review and test/coverage review |
| Subagent visibility | Activity appeared as generic tool cards; dedicated controls and visibility need work |
| Worker model selection | Per-call model overrides were disabled in the tested configuration |
| Shadow advisor | Generated actual concern/blocker notes, received by the main agent on the next prompt |
| Immediate advisor interruption | Not demonstrated |
| Quit and reopen T3 | Conversation and files survived |
| Deliberate OMP process crash | T3 reported failure; a subsequent prompt recovered context and ran tests successfully |
| Automatic continuation | Not demonstrated; crash recovery required another prompt |

We also encountered a command-execution error and a stale running-tool indicator after the crash. Record and reproduce these before attributing them to a specific component. The test advisor was disabled after the experiment.

This baseline is sufficient to proceed. Deeper recovery work can come later.

## Canvas mode

### Desired experience

1. Ask the agent to visualize an architecture, process, or explanation.
2. Open an editable diagram beside the conversation.
3. Select a node, connection, label, or region and attach a question or request.
4. Ask the agent to explain, simplify, or improve that specific part.
5. Apply targeted changes with undo and revision history.

The diagram must be stored as structured objects with stable IDs, connections, and revisions. Selection messages should include the selected IDs, relevant context, and the revision the user was looking at. A screenshot alone is insufficient for reliable object-level editing.

### Current integration

- A canvas panel in the T3 fork.
- A persisted canvas document associated with a conversation or project.
- T3 MCP tools exposed to OMP through `omp acp`: `canvas_read`, `canvas_create`, `canvas_propose_update`, and `canvas_reply`.
- Selection-to-chat attachments for questions and requested changes.
- Validation of updates against the expected document revision, plus undo.

These are custom T3 tools, not OMP built-ins. In T3 Settings → Providers, add a Local ACP command with executable `omp` and argument `acp`, then use that provider in the conversation. OMP handles its own model authentication. Choose Illustrate before sending a request; existing diagrams are revised through Apply/Dismiss. Select shapes to attach their context to a main-chat message, or mention `@agent` in a pinned comment.

Canvas persistence survives reopening the client and restarting its server. It does not keep the agent running while the host sleeps. Diagram IDs and source revisions are stable; generated shape IDs may change on replacement, and manual drawing edits are included in selection context rather than rewritten into Mermaid source. Native mobile canvas and PlantUML are not implemented.

**First scope:** editable diagrams, selection-to-chat, targeted edits, persistence, and undo. Interactive charts and executable simulations can follow; they require additional rendering and execution decisions.

## Shadow advisor

A separate agent should observe the main agent's work and interject when it detects a meaningful problem: a missed requirement, an unsupported conclusion, an ineffective approach, or unnecessary cost.

OMP's advisor is the starting point. Extend the T3 interface to show who produced a note, its severity, when it was delivered, and how the main agent responded. Distinguish advisory comments from actual interruption or steering. Test timing and delivery explicitly rather than assuming a generated note reached the main agent immediately.

## Daily evaluation and harness improvement

The agent should be able to improve the system it works in, using evidence from our actual conversations.

### Daily workflow

1. Collect the day's eligible conversations, tool events, failures, retries, corrections, and observable outcomes.
2. Score each conversation using a versioned rubric and supporting evidence.
3. Group recurring problems and identify their likely causes.
4. Generate concrete improvements in an isolated branch or workspace.
5. Evaluate the changes against representative scenarios and the existing baseline.
6. Produce a daily report showing scores, findings, changes, regressions, and unresolved questions.
7. Apply accepted changes with a recorded version and rollback path.

### Initial scoring rubric

| Metric | What to examine |
| --- | --- |
| Task completion | Whether the user's intended outcome was achieved |
| Correctness | Whether outputs and claims were supported and accurate |
| Verification quality | Whether checks were relevant and sufficient |
| User intervention | Corrections, repeated instructions, and avoidable clarification |
| Process efficiency | Redundant reads, retries, delegation, and unnecessary actions |
| Context management | Irrelevant context, poor compaction, and repeated rediscovery |
| Time and token cost | Resources used relative to successful completion |

Unknown outcomes must remain unknown. Start with an explicit scoring scale and weights before comparing scores across days. Separate measured usage from estimates, and record provider/model differences. Scoring is a diagnostic aid, not proof of quality.

### Token waste is a first-class target

Look for repeated full-file reads, irrelevant retrieval, unchanged retries after failures, excessive delegation overhead, expensive models used for routine work, redundant verification, verbose irrelevant skill instructions, and compaction that discards information the agent soon needs again.

For each finding, record the evidence, likely cause, proposed change, expected benefit, and evaluation result. Optimize tokens per successfully completed task while preserving correctness and an acceptable intervention rate. Lower token usage alone is not success.

### What the improvement agent can change

- Skills and workflow instructions.
- Tool descriptions, schemas, defaults, and implementations.
- Context selection and compaction policies.
- Model routing and delegation policies.
- OMP integration and runtime code where necessary.
- T3 interface features that address recurring friction.

Initial rollout should generate reviewable patches. Automatic activation can be added for selected change types after reliable checks exist. This is a proposed policy, not a configured approval or deployment mechanism.

Keep evaluation fixtures separate from candidate modifications so an improvement cannot simply rewrite its own passing criteria. Evaluate replayed tasks in a sandbox without repeating real external side effects. Preserve rollback history. Do not include credentials or permission expansion in automatic optimization.

**Not configured yet:** daily run time, conversation sources (T3/OMP only or also Codex), scoring scale and weights, report destination, data retention, and automatic-activation policy. No scheduled automation has been created.

## Durability and recovery, later

Distinguish persisted chat history from durable execution. Saving a conversation does not guarantee an interrupted tool completed, nor that repeating it is safe.

Future work should cover:

- Durable session and run identifiers, event logs, and checkpoints.
- Detecting interrupted turns and unknown tool outcomes.
- Reconnecting the UI to a runtime and resuming safely.
- Preventing duplicate external actions during retries.
- Explicit paused, failed, recovering, and completed states.
- Tests for UI closure, runtime crashes, network loss, and machine sleep/restart.

A local process cannot continue computing while the laptop is asleep or powered off. Choose between resuming on wake and an independently hosted runtime if uninterrupted execution is required.

## Browser and computer use

OMP browser and native computer tools have been exercised through T3 in the development sandbox. Eval tool events retain their titles and image outputs, screenshot previews open in chat, and new conversations stream without a refresh. Boolean foreground-control requests have readable Yes/No choices.

The project-local `.omp/skills/desktop-use/SKILL.md` guides native desktop tasks: prefer background interaction, retain one foreground grant for a continuous task, release on completion or interruption, and verify the selected window. Other projects need this skill installed separately; computer access and host permissions remain explicit requirements.

Desktop validation (2026-11-12, OMP 18.18.6 on macOS): background Calculator input computed `17 × 23 = 391` with a fresh screenshot while `focused: false`; this is expected for background work. Docker discovery found the helper-owned window independently of its launcher. The [patched runtime](runtime/omp/README.md) now uses live focus reporting and verified activation; a live Calculator test returned `verified` and a fresh `focused: true`. Its `computer.interact` helper manages single control presses or activation and returns permission, target, readiness, delivery, and verification separately. The skill now distinguishes permissions, targeting, delivery, and result verification. No container start/stop actions were tested. See [the repeatable desktop checks](validation/desktop/README.md) and [runtime/source baseline](validation/desktop/baseline.json).

## Roadmap

### Phase 1 — Establish the build

- Create this planning repository and preserve the tested baseline.
- Decide the T3 fork/upstream strategy and pin compatible dependency versions.
- Bring up a development build connected to OMP.
- Document local setup and model authentication without storing secrets.
- Produce a local macOS application build; plan signing and DMG packaging.

### Phase 2 — Canvas

- Choose a diagram editor/rendering library and document format.
- Implement the canvas panel and persistence.
- Add OMP document-read/update tools and selection-to-chat context.
- Verify targeted edits, stale-revision handling, and undo.

### Phase 3 — Evaluation and improvement

- Define the session ingestion boundary and scoring rubric.
- Build a read-only evaluator and daily report first.
- Add patch generation for skills and tools.
- Add baseline comparisons, regression fixtures, and rollback.
- Configure a daily schedule once timing and scope are chosen.

### Phase 4 — Deeper control and recovery

- Improve subagent progress, transcripts, and steering in T3.
- Surface advisor events and verify intervention semantics.
- Validate browser/computer tools in the integrated app.
- Address known failure states and add durable continuation.

## Decisions still open

- Final product name and GitHub repository location/visibility.
- How much of T3 to customize and how to keep up with upstream changes.
- ACP extensions versus a deeper OMP SDK integration.
- Canvas library, document format, and storage ownership.
- Daily evaluation scope, timing, scoring, and activation rules.
- Local-only recovery versus a separately hosted runtime.
- macOS signing and distribution approach.

## References

- [T3 Code](https://github.com/pingdotgg/t3code)
- [Oh My Pi](https://github.com/can1357/oh-my-pi)
- [OMP extensions](https://github.com/can1357/oh-my-pi/blob/main/docs/extensions.md)
- [Pi ecosystem](https://github.com/badlogic/pi-mono)
- [Previously explored pi-durable-t3 bridge](https://github.com/mgabor3141/pi-durable-t3)

These projects evolve quickly. Verify current APIs and capabilities when implementing each phase; this README captures our intentions and observed baseline.

## Developing this build

The `t3/` subtree retains upstream licensing and development instructions.
Read `t3/AGENTS.md` before editing it. Run development commands from `t3/`
with the Node and package-manager versions declared in its `package.json`.

```sh
cd t3
vp i
vp run dev --home-dir /absolute/path/to/isolated-t3-dev-data --no-seed
```

Keep development state separate from your installed T3 app. The canvas uses Excalidraw, with pinned @agent discussions and Mermaid/UML
imports. Agent replies offer diagrams to add to the board. Boards and pins stay
local to this device; agent conversations use T3’s server. Direct canvas tools
and cross-device board persistence remain future work.

Because T3 is nested in this repository, configure `git config diff.relative true`
before running `vp run check:changed HEAD` so changed-file checks resolve paths
relative to `t3/`. The `t3-upstream` remote tracks the upstream source; `origin`
is our private workbench repository.
