import { describe, expect, it } from "vitest";
import {
  classifyTask,
  estimateModelCostCents,
  mapCustomerModeToRouting,
  redactSensitiveContext,
  selectFallbackModel,
  selectModelForTask,
  type RegistryModel,
} from "@/domain/ai-router";
import { getNeokensConfig, maskApiKey } from "@/services/neokens.server";

const SAMPLE_MODELS: RegistryModel[] = [
  {
    provider: "neokens",
    modelId: "gpt-4o-mini",
    displayName: "GPT-4o Mini",
    modelFamily: "openai",
    supportsTools: true,
    supportsStreaming: true,
    supportsImage: false,
    supportsAudio: false,
    supportsStructuredOutput: true,
    available: true,
    enabled: true,
    designation: "economy",
    inputPricePer1mCents: 15,
    outputPricePer1mCents: 60,
    qualityScore: 0.72,
  },
  {
    provider: "neokens",
    modelId: "claude-sonnet-4",
    displayName: "Claude Sonnet 4",
    modelFamily: "anthropic",
    supportsTools: true,
    supportsStreaming: true,
    supportsImage: true,
    supportsAudio: false,
    supportsStructuredOutput: true,
    available: true,
    enabled: true,
    designation: "premium",
    inputPricePer1mCents: 300,
    outputPricePer1mCents: 1500,
    qualityScore: 0.96,
  },
  {
    provider: "neokens",
    modelId: "gpt-4o",
    displayName: "GPT-4o",
    modelFamily: "openai",
    supportsTools: true,
    supportsStreaming: true,
    supportsImage: true,
    supportsAudio: false,
    supportsStructuredOutput: true,
    available: true,
    enabled: true,
    designation: "backup",
    inputPricePer1mCents: 250,
    outputPricePer1mCents: 1000,
    qualityScore: 0.89,
  },
  {
    provider: "neokens",
    modelId: "restricted-legacy",
    displayName: "Restricted",
    modelFamily: "legacy",
    supportsTools: false,
    supportsStreaming: false,
    supportsImage: false,
    supportsAudio: false,
    supportsStructuredOutput: false,
    available: true,
    enabled: true,
    designation: "restricted",
    inputPricePer1mCents: 5,
    outputPricePer1mCents: 10,
    qualityScore: 0.3,
  },
];

describe("Neokens Master Integration & AI Router", () => {
  it("1-2. masks API keys and reports CONFIGURATION REQUIRED when NEOKENS_API_KEY is absent", () => {
    expect(maskApiKey("nk_live_1234567890abcdef")).toBe("nk_l****cdef");
    const prev = process.env["NEOKENS_API_KEY"];
    delete process.env["NEOKENS_API_KEY"];
    const cfg = getNeokensConfig();
    expect(cfg.configured).toBe(false);
    expect(cfg.apiKey).toBeNull();
    if (prev) process.env["NEOKENS_API_KEY"] = prev;
  });

  it("3-4. classifies tasks and selects models without silently downgrading premium tasks", () => {
    const simple = classifyTask("Hello, how are you?", "simple_conversation");
    expect(selectModelForTask({ models: SAMPLE_MODELS, requirements: simple, mode: "economy" })?.modelId).toBe(
      "gpt-4o-mini",
    );

    const strategic = classifyTask("Create a Q1 CEO revenue strategy", "strategic_reasoning");
    expect(strategic.requiresPremiumQuality).toBe(true);
    const chosen = selectModelForTask({
      models: SAMPLE_MODELS,
      requirements: strategic,
      mode: "economy",
    });
    // Never downgraded to economy-only when balanced/premium is required
    expect(chosen?.modelId).not.toBe("gpt-4o-mini");
  });

  it("5-6. respects manual mode, structured output capability, and excludes restricted models", () => {
    const req = classifyTask("Extract JSON fields", "structured_data");
    const manual = selectModelForTask({
      models: SAMPLE_MODELS,
      requirements: req,
      mode: "manual",
      manualModelId: "gpt-4o",
    });
    expect(manual?.modelId).toBe("gpt-4o");
    expect(
      selectModelForTask({
        models: SAMPLE_MODELS,
        requirements: req,
        mode: "manual",
        manualModelId: "restricted-legacy",
      })?.modelId,
    ).not.toBe("restricted-legacy");
  });

  it("7-8. maps customer FAST/PRO/CINEMA modes and selects capable fallback models", () => {
    expect(mapCustomerModeToRouting("FAST")).toBe("economy");
    expect(mapCustomerModeToRouting("PRO")).toBe("balanced");
    expect(mapCustomerModeToRouting("CINEMA")).toBe("premium");

    const req = classifyTask("Write a commercial script", "scriptwriting");
    const backup = selectFallbackModel(SAMPLE_MODELS, req, "claude-sonnet-4");
    expect(backup?.modelId).toBe("gpt-4o");
  });

  it("9-10. estimates costs only with verified pricing and redacts secrets before gateway calls", () => {
    expect(
      estimateModelCostCents(1_000_000, 1_000_000, {
        inputPricePer1mCents: 15,
        outputPricePer1mCents: 60,
      }),
    ).toBe(75);
    expect(
      estimateModelCostCents(1000, 1000, {
        inputPricePer1mCents: null,
        outputPricePer1mCents: null,
      }),
    ).toBeNull();

    const cleaned = redactSensitiveContext(
      "Use Bearer abcdefghijklmnop and nk_live_secret12345678 and password=supersecret",
    );
    expect(cleaned).not.toContain("abcdefghijklmnop");
    expect(cleaned).not.toContain("secret12345678");
    expect(cleaned).not.toContain("supersecret");
  });
});
