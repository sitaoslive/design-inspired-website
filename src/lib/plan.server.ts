import { GatewayError, PaymentRequiredError, RateLimitError, streamResponse } from "@lovable.dev/ai-gateway";
import { IMAGE_TYPES, planJsonSchema, planSchema, studioNames, type PlanInput, type ProjectPlan } from "./plan-schema";

export type PlanResult = { plan: ProjectPlan; error: null } | { plan: null; error: string };

const instructions = `You are the AI Creative Director of Trinity AI, a premium AI creative production platform by the agency Trinity AD.
Studios available: ${studioNames.join(", ")}.
Write a tailored, concrete project plan for a prospective creator. Lead with their preferred studio, add other studios only where they genuinely help.
Use 3-4 phases with specific deliverables. In referenceInsights, describe what you take from each uploaded reference (style, palette, mood, content); if none were uploaded, return an empty array.
Be confident, premium and specific. No prices, no timelines in days, no promises of features.`;

export async function createPlan(input: PlanInput): Promise<PlanResult> {
  const content: Array<{ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "auto" }> = [
    { type: "input_text", text: `Brand/project: ${input.brand}\nPreferred studio: ${input.studio}\nGoals:\n${input.goals}` },
  ];
  for (const ref of input.references) {
    if (IMAGE_TYPES.includes(ref.type)) {
      content.push({ type: "input_text", text: `Reference image: ${ref.name}` });
      content.push({ type: "input_image", image_url: ref.content, detail: "auto" });
    } else {
      content.push({ type: "input_text", text: `Reference document "${ref.name}":\n${ref.content.slice(0, 20000)}` });
    }
  }

  try {
    const stream = await streamResponse({
      model: "openai/gpt-6.1-sol",
      instructions,
      input: [{ role: "user", content }],
      text: { format: { type: "json_schema", name: "project_plan", schema: planJsonSchema, strict: true } },
    });
    let text = "";
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") text += event.delta;
    }
    const parsed = planSchema.safeParse(JSON.parse(text));
    if (!parsed.success) return { plan: null, error: "The plan came back incomplete. Please try again." };
    return { plan: parsed.data, error: null };
  } catch (err) {
    console.error("plan generation failed", err);
    if (err instanceof PaymentRequiredError) return { plan: null, error: "AI planning is paused right now. Please try again later." };
    if (err instanceof RateLimitError) return { plan: null, error: "Lots of creators are planning right now. Please wait a minute and try again." };
    if (err instanceof GatewayError) return { plan: null, error: "We couldn't create your plan. Please try again." };
    return { plan: null, error: "Something went wrong creating your plan. Please try again." };
  }
}
