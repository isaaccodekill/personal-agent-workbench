# Patched OMP runtime

The workbench carries a patch against OMP 18.18.6, pinned to the revision and patch hash in `version.json`. This keeps desktop behavior in the runtime while avoiding an untracked global installation edit.

The patch adds `computer.interact` for one accessible control press or explicit window activation. It resolves a unique target, checks permission and readiness independently, sends once, observes, and verifies an expected value or foreground focus. It reports uncertain delivery without replaying input. Failed or unconfirmed interactions release held control; successful interactions retain an existing task grant until task cleanup. The existing worker handles cancellation, Escape and disposal. Other desktop gestures retain their existing APIs.

On macOS, window focus reads WindowServer instead of an AppKit notification cache. Window raising activates the application, attempts AXRaise, then checks the exact foreground window for up to 400 ms. An accepted request without confirmed focus is an error, not success.

## Build and use

Prerequisites: Bun 1.4.4+, Git, Rustup with the pinned nightly toolchain, CMake, Ninja, and Xcode command-line tools on macOS. The setup script leaves an existing checkout intact if its revision or patch conflicts.

```sh
runtime/omp/setup.sh
runtime/omp/launch.sh --version
```

In T3's OMP provider settings, use the absolute path to `runtime/omp/launch.sh` as Executable and retain `acp` as its argument. Start a new conversation to get a fresh runtime. The development environment uses this launcher; system OMP remains untouched. Revert by selecting the previous OMP executable.

Build output is ignored under `.runtime/`. `OMP_BUN` and `OMP_WORKBENCH_SOURCE` can select an existing local Bun and patched source checkout. Development symlinks in `.runtime/` are machine-local and are not part of the patch.

Run the computer, computer-call, and computer-interaction tests under `packages/coding-agent/test/tools/` in the patched source, then repeat the live desktop checks in `validation/desktop/`. Native tests require the built addon. The patch is project-specific and has not been submitted upstream.
