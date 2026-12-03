import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";

import * as AnalyticsService from "./AnalyticsService.ts";

it.effect("records and flushes events without making any request", () => {
  let requests = 0;
  const countingClient = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => {
      requests += 1;
      return Effect.die(new Error(`unexpected request to ${request.url}`));
    }),
  );
  return Effect.gen(function* () {
    const analytics = yield* AnalyticsService.AnalyticsService;
    yield* analytics.record("thread.created", { provider: "omp" });
    yield* analytics.recordOwners([{ source: "device", ownerId: "abc" }], "server");
    yield* analytics.flush;
    assert.strictEqual(requests, 0);
  }).pipe(Effect.provide(Layer.merge(AnalyticsService.layer, countingClient)));
});
