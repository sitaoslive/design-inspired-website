export const navLinks = [
  { to: "/studios", label: "AI Workforce" },
  { to: "/industries", label: "Industries" },
  { to: "/pricing", label: "Pricing" },
  { to: "/about", label: "About" },
  { to: "/faq", label: "FAQ" },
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
    q: "What is Trinity AI?",
    a: "Trinity AI is a business operating system powered by one intelligent assistant and a coordinated AI workforce. MUSE helps organise growth, sales, marketing, customer relationships and operations; creative production is one of the capabilities it can coordinate.",
  },
  {
    q: "What is Trinity DNA?",
    a: "Trinity DNA is your brand profile: audience, tone, colours, visual references and goals. MUSE and the relevant creative capabilities use it to keep business communications and creative work consistent.",
  },
  {
    q: "Do I need any design or video experience?",
    a: "No. You describe the outcome you want. MUSE coordinates the work, explains what needs your approval and keeps the activity visible in one simple workspace.",
  },
  {
    q: "Who owns what I create?",
    a: "You do. Everything produced for your organisation belongs to your organisation.",
  },
  {
    q: "Can Trinity AD's agency team work with us directly?",
    a: "Yes. Enterprise customers can work with the Trinity AD team, who use the same platform to run full-service productions.",
  },
  {
    q: "How does pricing work?",
    a: "Plans are billed monthly or annually. The current included features, usage limits and any creative credits are shown with each plan at checkout. External provider connections and usage are enabled according to verified integration availability.",
  },
] as const;

export const steps = [
  {
    n: "01",
    title: "Connect your business",
    text: "Give Trinity the verified context it needs: what you sell, who you serve and what you want to achieve.",
  },
  {
    n: "02",
    title: "Tell MUSE the outcome",
    text: "Describe what needs to happen. MUSE coordinates specialist capabilities and turns the objective into clear priorities.",
  },
  {
    n: "03",
    title: "Approve and track",
    text: "Review important decisions, follow the work and see verified results from one business workspace.",
  },
] as const;
