import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { ShadowError } from "@t3tools/contracts";
import { runReview, captureSnapshot, type ReviewResult } from "./review.ts";
export class ShadowReviewer extends Context.Service<
  ShadowReviewer,
  {
    readonly snapshot: (
      cwd: string,
      baseHead: string,
    ) => Effect.Effect<Awaited<ReturnType<typeof captureSnapshot>>, ShadowError>;
    readonly run: (
      input: Omit<Parameters<typeof runReview>[0], "signal">,
    ) => Effect.Effect<ReviewResult, ShadowError>;
  }
>()("t3/shadow/ShadowReviewer") {}
export const layer = Layer.succeed(ShadowReviewer, {
  snapshot: Effect.fn("ShadowReviewer.snapshot")((cwd, baseHead) =>
    Effect.tryPromise({
      try: () => captureSnapshot(cwd, baseHead),
      catch: () =>
        new ShadowError({
          message: "Shadow needs a Git repository with a commit and readable changes.",
        }),
    }),
  ),
  run: Effect.fn("ShadowReviewer.run")((input) =>
    Effect.tryPromise({
      try: (signal) => runReview({ ...input, signal }),
      catch: () =>
        new ShadowError({
          message:
            "OMP could not finish the review. Check its sign-in and selected model, then try again.",
        }),
    }),
  ),
});
