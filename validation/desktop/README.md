# Desktop regression checks

Run these checks through the T3 OMP provider in a disposable project with computer use enabled and the workbench desktop-use skill installed. `baseline.json` contains reusable prompts, pass criteria, and the exact runtime/source pairing. This is a supervised live test specification, not an unattended desktop runner.

## Procedure

1. Verify `omp --version` matches the baseline. Use source from the recorded commit when investigating native behavior. A source checkout does not replace the installed binary.
2. Start a fresh T3 conversation in the sandbox. Read the common rules and run each case separately. Preserve the conversation as evidence.
3. For a strict background-only run, set `computer.backgroundFallback: refuse` in the sandbox config before starting a fresh session. Restore the prior value before the foreground case. Otherwise report any fallback and do not label a fallback a background pass.
4. Approve only the explicit foreground case when requested. Do not change global approval settings. Release control afterwards.
5. For CANCEL, wait until the tool has printed the start marker, then click T3's Stop button. Wait beyond the original 45-second deadline before checking for a late end marker. In a new human turn, inspect `computer.control.state()`. This checks worker cancellation, not physical Escape or interruption during native input; those remain distinct tests.
6. Save results with runtime, case, status, evidence, error, and limitations. Do not include unrelated desktop contents. Server restarts invalidate a live case; rerun it rather than attributing it to native input.

## Diagnostic boundaries

- **Permission:** capture, AX, or input unavailable. Report the missing capability.
- **Target:** no unique matching window. Discover actual window ownership; helper PID need not match launcher PID.
- **Delivery:** action was rejected. Preserve the native error; observe before retrying uncertain actions.
- **Verification:** action returned but expected state is absent or unconfirmed. Report that distinction.

Background success is a visible result with no takeover fallback, not `focused: true`. Foreground success requires fresh focus evidence. Capturing a screenshot alone does not demonstrate input works. Never retry input just to obtain a more reassuring focus flag.
