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

describe('parseElicitationForm folds an agent\'s "Other" companion into its choice', () => {
  // The shape OMP's ask tool sends for a radio group: the choice plus an optional "<title> — Other" text property.
  const schema = (required: string[]) => ({
    type: "object",
    properties: {
      decision: {
        type: "string",
        title: "Approve this design?",
        oneOf: [
          { const: "approve", title: "Proceed with this scope." },
          { const: "revise", title: "Revise the design." },
        ],
      },
      decision_other: {
        type: "string",
        title: "Approve this design? — Other",
        description: "Your own answer instead",
      },
    },
    required,
  });

  it("asks one question, which accepts a typed answer, instead of a blocking second step", () => {
    const form = parseElicitationForm(schema([]), "Approve");
    assert(form !== undefined);
    assert.deepStrictEqual(
      form.questions.map((question) => question.id),
      ["decision"],
    );
    assert.strictEqual(form.questions[0]?.allowCustomAnswer, undefined);
    assert.isTrue(form.questions.every(Schema.is(OrchestrationV2UserInputQuestion)));
  });

  it("sends a picked option as the choice and a typed answer as the Other text", () => {
    const form = parseElicitationForm(schema(["decision"]), "Approve");
    assert(form !== undefined);
    assert.deepStrictEqual(form.content({ decision: "approve" }), { decision: "approve" });
    assert.deepStrictEqual(form.content({ decision: "  only the slash command " }), {
      decision_other: "only the slash command",
    });
    assert.isUndefined(form.content({}));
  });

  it("leaves a required or unrelated text property as its own question", () => {
    const required = parseElicitationForm(schema(["decision_other"]), "Approve");
    assert.deepStrictEqual(
      required?.questions.map((question) => question.id),
      ["decision", "decision_other"],
    );
    const unrelated = parseElicitationForm(
      {
        type: "object",
        properties: {
          decision: { type: "string", title: "Pick", enum: ["a", "b"] },
          note: { type: "string", title: "Notes — Other" },
        },
      },
      "Pick",
    );
    assert.deepStrictEqual(
      unrelated?.questions.map((question) => question.id),
      ["decision", "note"],
    );
  });

  it("routes a typed answer for a multi-select choice to its Other text", () => {
    const form = parseElicitationForm(
      {
        type: "object",
        properties: {
          areas: { type: "array", title: "Areas", items: { type: "string", enum: ["api", "ui"] } },
          areas_other: { type: "string", title: "Areas — Other" },
        },
      },
      "Areas",
    );
    assert(form !== undefined);
    assert.deepStrictEqual(form.content({ areas: ["api", "ui"] }), { areas: ["api", "ui"] });
    assert.deepStrictEqual(form.content({ areas: "docs" }), { areas_other: "docs" });
  });
});
