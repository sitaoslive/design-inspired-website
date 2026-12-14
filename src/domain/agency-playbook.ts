// Versioned compact runtime playbook. Full evidence register: docs/social/AGENCY_PLAYBOOK.md.
export const AGENCY_PLAYBOOK_VERSION = "2026-12-14.1";
export const HOOK_PLAYBOOK = [
  {
    id: "visual_contrast",
    mechanism: "Show an unmistakable before/after in frame one; delay only the explanation.",
    example: "Same product. Different perception.",
  },
  {
    id: "live_demonstration",
    mechanism: "Open on the action or end result, not a logo; reveal how it was done.",
    example: "This started with one ordinary photo.",
  },
  {
    id: "buyer_identity",
    mechanism: "Name the buyer and their desired status in a tangible situation.",
    example: "Make your brand look like the category leader.",
  },
  {
    id: "economics",
    mechanism: "Offer a concrete, substantiated time or cost comparison; disclose conditions.",
    example: "Before you commission another product shoot, see this.",
  },
  {
    id: "counterintuitive",
    mechanism: "Challenge a specific belief and demonstrate the alternative.",
    example: "A prettier logo won't fix an invisible product.",
  },
  {
    id: "curiosity",
    mechanism: "Open an honest information gap; deliver an answer early.",
    example: "Why does this identical package look more expensive?",
  },
  {
    id: "reinvention",
    mechanism: "Reveal one unexpected new use or product concept; label concepts.",
    example: "What if coffee wasn't something you drank?",
  },
  {
    id: "micro_tutorial",
    mechanism: "Promise a narrow reproducible result and show steps.",
    example: "Three lighting choices that make packaging look premium.",
  },
  {
    id: "founder_expertise",
    mechanism: "Share a real lesson or process; use only substantiated experience.",
    example: "The first thing I check in a product campaign.",
  },
  {
    id: "buyer_objection",
    mechanism: "Answer a real purchase objection with a demonstration.",
    example: "Can a phone photo become a campaign?",
  },
  {
    id: "shareable_insight",
    mechanism: "Make a useful observation someone would send to a colleague.",
    example: "Send this to the person approving your next campaign.",
  },
  {
    id: "story_in_motion",
    mechanism: "Start in the middle of a real action, show change and finish the story.",
    example: "The brief was simple. The result wasn't.",
  },
] as const;

export const PRODUCTION_STANDARD = [
  "Premium commercial art direction, not a claim about actual production spend. Match the format, buyer and offer; avoid ornamental spectacle.",
  "Choose art direction, product geometry/material/label references, background, palette, focal hierarchy, lens/focal length, camera height, key/fill/rim lighting, physically plausible shadows/reflections, color grade, composition and negative space. Maintain those choices across every frame or slide unless an intentional transition changes them.",
  "For image generation: one subject, one decisive visual idea, full prompt for each shot; keep text/logos as separate exact vector overlays whenever possible; use brand-approved reference imagery, do not invent packaging. No distorted type, duplicate products, broken anatomy, impossible reflections, floating objects, watermarks or uncontrolled clutter.",
  "For video: distinguish generated stills, start/end references, motion clips, VO, captions, music and final edit. Specify realistic movement, matching screen direction, lens and exposure; do not add random effects. A transition must serve narrative. No unlicensed media or synthetic endorsements.",
  "For carousel: cover and second slide independently earn the swipe; one idea per slide, strong contrast, legible type on mobile, consistent margins, deliberate visual rhythm, final takeaway and a single action. Prefer 6–8 slides initially; test 9–10 for genuinely deeper stories, never pad.",
  "Optimize for a first-frame visual and short on-screen line together; silent viewing must make sense. Shorts target an immediate first-second hook; TikTok paid creatives reveal value early in a native hook/body/close sequence.",
  "Keep factual proof distinct from illustration. If data is missing use an honest demonstration or label a concept; do not manufacture revenue claims, savings or testimonials.",
  "At planning stage score relevance, specificity, instant comprehension, visual payoff, distinctiveness and purchase intent before selecting a hook. Do not mistake a structural score for audience performance.",
  "Initial calendar: 3 reels + 2 carousels per week, 1–2 stories per day, repurpose winning ideas as native TikTok/Shorts; treat this as a test, not an algorithm rule.",
  "Compare equivalent formats/objectives/windows; awareness uses qualified reach/sends and watch behavior, education uses saves/sends, conversion uses qualified leads and verified net collected revenue. Never claim causality from observational metrics.",
].join("\n");

export type HookRubric = {
  relevance: number;
  specificity: number;
  clarity: number;
  visualPayoff: number;
  originality: number;
  commercialIntent: number;
};
export function hookRubricScore(r: HookRubric): number {
  const values = Object.values(r);
  if (values.length !== 6 || values.some((v) => !Number.isFinite(v) || v < 0 || v > 5))
    throw new Error("Invalid hook rubric");
  return Math.round(
    (r.relevance * 25 +
      r.specificity * 15 +
      r.clarity * 20 +
      r.visualPayoff * 15 +
      r.originality * 10 +
      r.commercialIntent * 15) /
      5,
  );
}
export const WEEKLY_SOCIAL_TEST = [
  { day: "Mon", format: "instagram_reel", pillar: "transformation", goal: "discovery" },
  { day: "Tue", format: "instagram_carousel", pillar: "education", goal: "saves_and_sends" },
  { day: "Wed", format: "instagram_reel", pillar: "demonstration", goal: "qualified_visits" },
  { day: "Thu", format: "instagram_carousel", pillar: "buyer_objection", goal: "qualified_leads" },
  { day: "Fri", format: "instagram_reel", pillar: "offer_proof", goal: "qualified_leads" },
] as const;
export function agencyPromptContext(): string {
  return (
    "AGENCY PLAYBOOK " +
    AGENCY_PLAYBOOK_VERSION +
    "\n" +
    PRODUCTION_STANDARD +
    "\nHook patterns (adapt, never blindly copy): " +
    HOOK_PLAYBOOK.map((h) => h.id + ": " + h.mechanism).join(" | ")
  );
}
