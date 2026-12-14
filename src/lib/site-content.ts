export const navLinks = [
  { to: "/ai", label: "Trinity AI" },
  { to: "/ad", label: "Trinity Ad" },
  { to: "/agents", label: "AI Agents" },
  { to: "/studios", label: "Creative Studios" },
  { to: "/pricing", label: "Pricing" },
] as const;

export const studioMatchCopy = {
  automaticChoice: "Recommend for me",
  automaticTag: "AI match",
  help: "Not sure where to start? Let AI recommend the best fit for your brief.",
  resultLabel: "Best-fit studio",
  description:
    "Describe your creative project and get an AI studio recommendation with a tailored project plan.",
  introduction:
    "Describe your creative project. AI will recommend your best-fit studio, explain why it suits your goals and create a tailored project plan. References are optional.",
} as const;

export const studios = [
  {
    name: "AI Creative Director",
    tag: "Strategy",
    text: "Turns a brief into a creative concept, a script and a shot list, grounded in your Trinity DNA.",
  },
  {
    name: "Cinema Studio",
    tag: "Video",
    text: "Cinematic commercials, product films and brand stories planned scene by scene.",
  },
  {
    name: "Image Studio",
    tag: "Stills",
    text: "Campaign key visuals, product photography and editorial imagery in your brand language.",
  },
  {
    name: "Website Studio",
    tag: "Web",
    text: "Interactive, conversion-focused websites designed around your story.",
  },
  {
    name: "Campaign Studio",
    tag: "Marketing",
    text: "Complete multi-channel campaigns: concept, copy, assets and rollout plan.",
  },
  {
    name: "Social Studio",
    tag: "Social",
    text: "Scroll-stopping posts, reels and stories sized for every platform.",
  },
  {
    name: "Sound Lab",
    tag: "Audio",
    text: "Voiceovers, sonic logos and music beds that make the picture land.",
  },
  {
    name: "3D Studio",
    tag: "3D",
    text: "Product renders and immersive 3D experiences for launches and the web.",
  },
] as const;

export const industries = [
  {
    name: "Food & Beverage",
    text: "Packaging films, menu imagery and launch campaigns that make people hungry.",
  },
  {
    name: "Beauty & Fragrance",
    text: "Luxury visuals and sensory storytelling for skincare, cosmetics and perfume.",
  },
  {
    name: "Automotive",
    text: "High-octane commercials and configurator-ready 3D for vehicles and dealers.",
  },
  {
    name: "Fashion & Retail",
    text: "Lookbooks, drops and e-commerce imagery produced at the speed of trends.",
  },
  {
    name: "Real Estate & Hospitality",
    text: "Property films, virtual tours and destination websites.",
  },
  {
    name: "Technology & SaaS",
    text: "Product explainers, launch films and websites that make complexity simple.",
  },
] as const;

export const plans = [
  {
    name: "Starter",
    for: "Creators and small brands getting started",
    features: [
      "Image & Social Studios",
      "Trinity DNA brand profile",
      "Monthly creative credits",
      "Email support",
    ],
  },
  {
    name: "Pro",
    for: "Growing brands producing every week",
    features: [
      "Everything in Starter",
      "Cinema & Website Studios",
      "Campaign Studio",
      "Priority rendering",
    ],
    featured: true,
  },
  {
    name: "Business",
    for: "Marketing teams and multi-brand companies",
    features: [
      "Everything in Pro",
      "Sound Lab & 3D Studio",
      "Team seats & roles",
      "Industry Intelligence",
    ],
  },
  {
    name: "Enterprise",
    for: "Agencies and global organisations",
    features: [
      "Everything in Business",
      "Dedicated creative strategist",
      "Custom models & integrations",
      "SLA & security review",
    ],
  },
] as const;

export const faqs = [
  {
    q: "What is Trinity?",
    a: "Trinity is one connected company with two complementary divisions. Trinity AI builds business-specific agents and intelligent systems. Trinity Ad brings strategy, branding, advertising, websites and creative production.",
  },
  {
    q: "What is the difference between Trinity AI and Trinity Ad?",
    a: "Trinity AI is the technology division: AI agents, automation, integrations and intelligent systems. Trinity Ad is the human-led creative intelligence studio: brand strategy, product reinvention, advertising, websites and campaigns.",
  },
  {
    q: "Can I work with only one division?",
    a: "Yes. You can subscribe to or commission a Trinity AI solution independently, hire Trinity Ad for a creative project, or combine both for a complete brand-to-agent transformation.",
  },
  {
    q: "How are your AI agents different from generic chatbots?",
    a: "We define each agent around your business, knowledge, audience, workflows, permissions and brand voice. Agents have clear roles, approved actions, human handoffs and test scenarios.",
  },
  {
    q: "How do AI agent subscriptions work?",
    a: "Subscriptions are scoped around the number of agents, channels, monthly usage, integrations and support required. We confirm the included limits and price before activation rather than promising unlimited usage.",
  },
  {
    q: "What are the creative production subscriptions?",
    a: "Trinity's creative production plans provide access to AI studios, monthly credits and brand context for creating imagery, video, websites and campaigns. These are separate from business AI agent subscriptions.",
  },
  {
    q: "Who owns the creative work and business data?",
    a: "Ownership, licensing, data handling and retention are defined in the applicable agreement and service terms. We agree the scope and permissions before work begins.",
  },
  {
    q: "Does an AI agent replace my team?",
    a: "Agents can handle approved routine work and help your team respond faster. They should escalate exceptions, sensitive decisions and situations requiring human judgement.",
  },
] as const;

export const steps = [
  {
    n: "01",
    title: "Share your brand",
    text: "Build your Trinity DNA in minutes: who you are, who you speak to and how you want to look.",
  },
  {
    n: "02",
    title: "Brief the Creative Director",
    text: "Describe the goal. Get a concept, script and production plan back, ready for your approval.",
  },
  {
    n: "03",
    title: "Produce & launch",
    text: "Generate the assets across studios, refine them together and publish everywhere.",
  },
] as const;
