import { describe, expect, it } from "vitest";
import { readTextWithFallback } from "@/services/model-router.server";

const interruptedPrimary = async () =>
  (async function* () {
    yield { type: "response.output_text.delta", delta: "partial primary answer" };
    throw new Error("primary stream interrupted");
  })();

const completePrimary = async () =>
  (async function* () {
    yield { type: "response.output_text.delta", delta: "primary answer" };
  })();

const completeFallback = async () =>
  (async function* () {
    yield { type: "response.output_text.delta", delta: "complete fallback answer" };
  })();

describe("model router fallback", () => {
  it("discards partial primary output before returning the fallback response", async () => {
    const result = await readTextWithFallback(interruptedPrimary, completeFallback);

    expect(result).toEqual({
      text: "complete fallback answer",
      usedFallback: true,
    });
  });

  it("does not call the fallback when the primary stream completes", async () => {
    let fallbackCalls = 0;
    const fallback = async () => {
      fallbackCalls += 1;
      return completeFallback();
    };

    const result = await readTextWithFallback(completePrimary, fallback);

    expect(result).toEqual({ text: "primary answer", usedFallback: false });
    expect(fallbackCalls).toBe(0);
  });
});
