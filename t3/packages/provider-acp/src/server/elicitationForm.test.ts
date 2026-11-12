import { assert, describe, it } from "@effect/vitest";

import { OrchestrationV2UserInputQuestion } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { parseElicitationForm } from "./elicitationForm.ts";

describe("parseElicitationForm", () => {
  it("shows readable confirmation labels while sending boolean answers", () => {
    const form = parseElicitationForm(
      {
        type: "object",
        properties: { value: { type: "boolean" } },
        required: ["value"],
      },
      "Allow foreground computer control?",
    );
    assert.deepEqual(
      form?.questions[0]?.options.map(({ label }) => label),
      ["Yes", "No"],
    );
    assert.isTrue(form?.questions.every(Schema.is(OrchestrationV2UserInputQuestion)));
    assert.deepEqual(form?.content({ value: "true" }), { value: true });
    assert.deepEqual(form?.content({ value: "false" }), { value: false });
    assert.isUndefined(form?.content({ value: "yes" }));
  });
  for (const type of ["string", "array"] as const) {
    it.each([
      { values: [" padded ", "", "plain"], labels: ["padded", '""', "plain"] },
      { values: [" a", "a", "b"], labels: ['" a"', '"a"', "b"] },
      { values: [" a", "a", '"a"'], labels: ['" a"', '"a"', '"\\"a\\""'] },
    ])(
      `preserves ${type} enum values with distinct readable labels: $values`,
      ({ values, labels }) => {
        const form = parseElicitationForm(
          {
            type: "object",
            properties: {
              answer:
                type === "array"
                  ? { type, items: { type: "string", enum: values } }
                  : { type, enum: values },
            },
            required: ["answer"],
          },
          "Choose",
        );
        assert(form !== undefined);
        const question = form.questions[0];
        assert(question !== undefined);
        assert.deepStrictEqual(
          question.options.map((option) => option.label),
          labels,
        );
        assert.deepStrictEqual(
          question.options.map((option) => option.value),
          values,
        );
        assert.strictEqual(question.allowCustomAnswer, false);
        assert.strictEqual(question.multiSelect, type === "array" ? true : undefined);
        for (const value of values) {
          const answer = type === "array" ? [value] : value;
          assert.deepStrictEqual(form.content({ answer }), { answer });
        }
      },
    );
  }
});
