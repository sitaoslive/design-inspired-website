// Pure deterministic industry personalisation & universal creative request router (zero I/O).

export interface IndustryRecommendation {
  title: string;
  studio: string;
  promptTemplate: string;
}

export interface IndustryTemplate {
  id: string;
  label: string;
  recommendations: readonly IndustryRecommendation[];
}

export const INDUSTRY_TEMPLATES: readonly IndustryTemplate[] = [
  {
    id: "general",
    label: "Other businesses",
    recommendations: [
      {
        title: "Brand strategy",
        studio: "AI Creative Director",
        promptTemplate:
          "Develop a creative strategy around my confirmed business goals, audience and offer. Ask for missing information rather than inventing facts.",
      },
      {
        title: "Business campaign",
        studio: "Campaign Studio",
        promptTemplate:
          "Prepare a campaign for my business using my brand profile and conversion objective.",
      },
    ],
  },
  {
    id: "restaurants",
    label: "Restaurants & Fine Dining",
    recommendations: [
      {
        title: "Signature Dish Commercial",
        studio: "Cinema Studio",
        promptTemplate:
          "15-second luxury commercial highlighting our signature dish, warm candlelight, slow-motion plating, and reservation CTA.",
      },
      {
        title: "Menu Photography",
        studio: "Image Studio",
        promptTemplate:
          "Editorial overhead and 45-degree hero photography of our seasonal tasting menu with dark moody table styling.",
      },
      {
        title: "Restaurant Website",
        studio: "Website Studio",
        promptTemplate:
          "Conversion-focused restaurant website with story, interactive seasonal menu, private dining inquiry, and OpenTable/Resy booking.",
      },
      {
        title: "Seasonal Reservation Campaign",
        studio: "Campaign Studio",
        promptTemplate:
          "Full multi-channel campaign to drive weekend dinner reservations and private dining bookings.",
      },
    ],
  },
  {
    id: "hotels",
    label: "Hotels & Hospitality",
    recommendations: [
      {
        title: "Destination Film",
        studio: "Cinema Studio",
        promptTemplate:
          "30-second atmospheric destination film showcasing suite interiors, sunrise terrace views, and spa serenity.",
      },
      {
        title: "Room & Suite Showcase",
        studio: "Image Studio",
        promptTemplate:
          "Architectural interior photography of flagship suites with natural golden-hour light.",
      },
      {
        title: "Direct Booking Website",
        studio: "Website Studio",
        promptTemplate:
          "Luxury boutique hotel website designed to maximize direct suite bookings and experience packages.",
      },
    ],
  },
  {
    id: "real_estate",
    label: "Real Estate & Architecture",
    recommendations: [
      {
        title: "Property Showcase Film",
        studio: "Cinema Studio",
        promptTemplate:
          "Smooth architectural walkthrough commercial highlighting indoor-outdoor flow, twilight pool lighting, and neighbourhood prestige.",
      },
      {
        title: "Listing Landing Website",
        studio: "Website Studio",
        promptTemplate:
          "Dedicated luxury property listing website with floorplans, gallery, neighbourhood highlights, and private viewing form.",
      },
      {
        title: "Lead-Gen Launch Campaign",
        studio: "Campaign Studio",
        promptTemplate:
          "High-intent buyer lead generation campaign for flagship residential listings.",
      },
    ],
  },
  {
    id: "fashion",
    label: "Fashion, Beauty & Luxury",
    recommendations: [
      {
        title: "Editorial Collection Film",
        studio: "Cinema Studio",
        promptTemplate:
          "High-fashion 20-second lookbook film with crisp fabric motion, dramatic rim lighting, and minimalist typography.",
      },
      {
        title: "Product Studio Photography",
        studio: "Image Studio",
        promptTemplate:
          "Studio product photography on obsidian stone and brushed metal surfaces with sharp specular highlights.",
      },
      {
        title: "Collection Launch Campaign",
        studio: "Campaign Studio",
        promptTemplate:
          "Complete seasonal drop campaign with ad hooks, social captions, video concepts, and VIP early-access landing copy.",
      },
    ],
  },
  {
    id: "ecommerce",
    label: "E-Commerce & Retail",
    recommendations: [
      {
        title: "Product Hero Photography",
        studio: "Image Studio",
        promptTemplate:
          "Clean conversion-tested product hero and lifestyle packshots tailored to our brand colors.",
      },
      {
        title: "Product Launch Campaign",
        studio: "Campaign Studio",
        promptTemplate:
          "Full product launch ad package with 5 scroll-stopping hooks, UGC video scripts, and landing page headlines.",
      },
      {
        title: "Social Reel Pack",
        studio: "Social Studio",
        promptTemplate:
          "7-day high-retention social content pack for Instagram Reels, TikTok, and YouTube Shorts.",
      },
    ],
  },
];

function pickIndustryById(id: string): IndustryTemplate {
  const found = INDUSTRY_TEMPLATES.find((t) => t.id === id);
  if (found) return found;
  return { id: "general", label: "Other businesses", recommendations: [] };
}

export function matchIndustryTemplate(industryOrNiche: string): IndustryTemplate {
  const lower = industryOrNiche.trim().toLowerCase();
  const exact = INDUSTRY_TEMPLATES.find((t) => t.id === lower);
  if (exact) return exact;
  if (/restaurant|dining|food|cafe|bistro|culinary/.test(lower)) {
    return pickIndustryById("restaurants");
  }
  if (/hotel|resort|hospitality|spa|villa/.test(lower)) {
    return pickIndustryById("hotels");
  }
  if (/real estate|property|architect|listing|realtor/.test(lower)) {
    return pickIndustryById("real_estate");
  }
  if (/fashion|beauty|cosmetic|skincare|jewelry|luxury|apparel/.test(lower)) {
    return pickIndustryById("fashion");
  }
  if (/e.?commerce|retail|shop|store|product/.test(lower)) return pickIndustryById("ecommerce");
  return pickIndustryById("general");
}

export interface UniversalCreativeRouteResult {
  studio: string;
  qualityMode: "FAST" | "PRO" | "CINEMA";
  title: string;
  reason: string;
}

export function routeUniversalCreativeRequest(requestText: string): UniversalCreativeRouteResult {
  const lower = requestText.toLowerCase();

  if (/\b(video|commercial|film|cinema|reel|trailer|ad spot|motion)\b/.test(lower)) {
    return {
      studio: "Cinema Studio",
      qualityMode: "CINEMA",
      title: requestText.trim().slice(0, 60) || "Commercial Video Production",
      reason: "Routed to Cinema Studio for commercial script, storyboard, and LTX continuity.",
    };
  }
  if (/\b(website|landing page|site|sitemap|framer|web)\b/.test(lower)) {
    return {
      studio: "Website Studio",
      qualityMode: "PRO",
      title: requestText.trim().slice(0, 60) || "Website Production",
      reason: "Routed to Website Studio for sitemap, conversion copy, and Framer specification.",
    };
  }
  if (/\b(campaign|launch|funnel|ads|advertising|go-to-market)\b/.test(lower)) {
    return {
      studio: "Campaign Studio",
      qualityMode: "PRO",
      title: requestText.trim().slice(0, 60) || "Full Launch Campaign",
      reason: "Routed to Campaign Studio for unified strategy, hooks, scripts, and rollout plan.",
    };
  }
  if (/\b(photo|photography|image|shoot|packshot|visual|poster|banner)\b/.test(lower)) {
    return {
      studio: "Image Studio",
      qualityMode: "PRO",
      title: requestText.trim().slice(0, 60) || "Brand Imagery",
      reason: "Routed to Image Studio for Brand DNA-aligned photography and visual concepts.",
    };
  }
  if (/\b(social|instagram|tiktok|linkedin|captions|carousel)\b/.test(lower)) {
    return {
      studio: "Social Studio",
      qualityMode: "FAST",
      title: requestText.trim().slice(0, 60) || "Social Content Pack",
      reason: "Routed to Social Studio for platform-native posts and captions.",
    };
  }
  if (/\b(audio|sound|music|voice|jingle|podcast|sfx)\b/.test(lower)) {
    return {
      studio: "Sound Lab",
      qualityMode: "PRO",
      title: requestText.trim().slice(0, 60) || "Audio & Sound Design",
      reason: "Routed to Sound Lab for sonic identity and voiceover direction.",
    };
  }
  if (/\b(3d|render|model|cgi|packaging)\b/.test(lower)) {
    return {
      studio: "3D Studio",
      qualityMode: "PRO",
      title: requestText.trim().slice(0, 60) || "3D Asset Production",
      reason: "Routed to 3D Studio for spatial, lighting, and material specifications.",
    };
  }

  return {
    studio: "Campaign Studio",
    qualityMode: "PRO",
    title: requestText.trim().slice(0, 60) || "Creative Deliverable",
    reason: "Routed to Campaign Studio as the unified multi-channel creative starting point.",
  };
}
