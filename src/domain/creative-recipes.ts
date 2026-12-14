// Reusable Creative Recipe Library across all Trinity Studios (pure, zero I/O).

export interface CreativeRecipe {
  id: string;
  studio: string;
  title: string;
  qualityMode: "FAST" | "PRO" | "CINEMA";
  prompt: string;
}

export const CREATIVE_RECIPES: readonly CreativeRecipe[] = [
  {
    id: "cinema_hero_15s",
    studio: "Cinema Studio",
    title: "15s Hero Brand Commercial",
    qualityMode: "CINEMA",
    prompt:
      "15-second commercial: 3 scenes (Hook reveal -> Product macro hero -> Bold CTA end-card), warm key light, smooth 35mm dolly motion.",
  },
  {
    id: "cinema_founder_story",
    studio: "Cinema Studio",
    title: "30s Brand Origin Film",
    qualityMode: "CINEMA",
    prompt:
      "30-second editorial brand film blending founder craft, studio environment, and signature product close-up with atmospheric pacing.",
  },
  {
    id: "image_luxury_packshot",
    studio: "Image Studio",
    title: "Luxury Obsidian Packshot",
    qualityMode: "PRO",
    prompt:
      "Studio product packshot on dark matte obsidian stone with crisp amber rim light, shallow depth of field, and zero clutter.",
  },
  {
    id: "website_conversion_lp",
    studio: "Website Studio",
    title: "High-Converting Launch Site",
    qualityMode: "PRO",
    prompt:
      "5-section conversion landing page (Hero, Social Proof, Studio/Product Showcase, Offer Tiers, Booking CTA) aligned to Brand DNA.",
  },
  {
    id: "campaign_360_launch",
    studio: "Campaign Studio",
    title: "360° Product Launch Kit",
    qualityMode: "PRO",
    prompt:
      "Unified launch campaign: core positioning, 5 paid-ad hooks, 15s commercial concept, hero image brief, and 7-day rollout calendar.",
  },
  {
    id: "social_reels_sprint",
    studio: "Social Studio",
    title: "Reels & Carousel Campaign",
    qualityMode: "FAST",
    prompt:
      "Produce an Instagram Reel and Instagram carousel for a shared commercial objective, each with a native hook, proof, payoff, and measurable CTA.",
  },
  ...[
    [
      "social_reel",
      "Instagram Reel",
      "Design a cinematic Instagram Reel with an immediate before/after hook, visible proof, cohesive audio and a conversion path.",
    ],
    [
      "social_carousel",
      "Instagram Carousel",
      "Design a premium Instagram carousel with an irresistible cover, progressive insight, one idea per slide and one relevant CTA.",
    ],
    [
      "social_tiktok",
      "TikTok",
      "Design a TikTok with an immediate native spoken and visual hook, a genuine demonstration, fast pacing and clear payoff.",
    ],
    [
      "social_short",
      "YouTube Short",
      "Design a YouTube Short that delivers the title promise quickly and ends with a satisfying payoff.",
    ],
    [
      "social_story",
      "Instagram Story",
      "Design an Instagram Story with immediate context, safe areas and one measurable next action.",
    ],
    [
      "social_ad",
      "Paid Vertical Ad",
      "Design a paid vertical ad with early product proof, substantiated benefit, confirmed offer and matching destination.",
    ],
  ].map(([id, title, prompt]) => ({
    id: id!,
    title: title!,
    prompt: prompt!,
    studio: "Social Studio",
    qualityMode: "PRO" as const,
  })),
];

export function getRecipesForStudio(studioName: string): CreativeRecipe[] {
  return CREATIVE_RECIPES.filter((r) => r.studio === studioName);
}
