import { z } from "zod";

export const QUICK_PRODUCTS = [
  {
    code: "social_starter",
    name: "Brand Content Starter",
    proposedCents: 2700,
    costCeilingCents: 400,
    scope: "10 tailored posts, hooks, captions and 7-day calendar",
  },
  {
    code: "campaign_starter",
    name: "Campaign in a Box",
    proposedCents: 7900,
    costCeilingCents: 1200,
    scope: "One campaign concept, three ads, email and landing-page copy",
  },
  {
    code: "website_express",
    name: "Website Express",
    proposedCents: 19700,
    costCeilingCents: 3500,
    scope:
      "Responsive one-page downloadable HTML website; one design direction; hosting, domain and revisions excluded",
  },
  {
    code: "website_growth",
    name: "Website Growth",
    proposedCents: 39700,
    costCeilingCents: 6500,
    scope:
      "One-page website plus tailored offer copy, FAQ and lead CTA; hosting and domain excluded",
  },
] as const;

export const customerBriefSchema = z.object({
  business: z.string().trim().min(2).max(120),
  niche: z.string().trim().min(2).max(100),
  audience: z.string().trim().min(2).max(400),
  goal: z.string().trim().min(2).max(400),
  language: z.enum(["en", "es"]),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  contactEmail: z.string().email().max(254),
});
export type CustomerBrief = z.infer<typeof customerBriefSchema>;

export const siteCopySchema = z
  .object({
    headline: z.string().min(5).max(100),
    subheadline: z.string().min(5).max(260),
    cta: z.string().min(3).max(45),
    benefits: z
      .array(z.object({ title: z.string().min(3).max(65), body: z.string().min(10).max(260) }))
      .length(3),
    faq: z
      .array(z.object({ question: z.string().min(5).max(120), answer: z.string().min(5).max(260) }))
      .min(2)
      .max(4),
  })
  .strict();
export const marketingKitSchema = z
  .object({
    positioning: z.string().min(10).max(400),
    posts: z
      .array(
        z.object({
          day: z.number().int().min(1).max(7),
          format: z.enum(["reel", "carousel", "story"]),
          hook: z.string().min(3).max(120),
          caption: z.string().min(20).max(800),
          visualDirection: z.string().min(10).max(700),
          cta: z.string().min(3).max(100),
        }),
      )
      .length(10),
  })
  .strict();

const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export function renderExpressWebsite(
  briefInput: CustomerBrief,
  copyInput: z.infer<typeof siteCopySchema>,
) {
  const b = customerBriefSchema.parse(briefInput),
    c = siteCopySchema.parse(copyInput);
  const e = escape;
  return `<!doctype html><html lang="${b.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="${e(c.subheadline)}"><title>${e(b.business)}</title><style>
  *{box-sizing:border-box}body{margin:0;background:#101014;color:#f7f6f2;font-family:system-ui,sans-serif;line-height:1.6}a{color:inherit}.wrap{max-width:1120px;margin:auto;padding:0 6vw}header{padding:26px 0;border-bottom:1px solid #333}header .wrap{display:flex;justify-content:space-between;align-items:center;gap:16px}header strong{letter-spacing:.08em}header a{font-size:.85rem}main{overflow:hidden}.hero{padding:clamp(70px,12vw,170px) 0;background:radial-gradient(ellipse at 85% 20%,${b.accent}38,transparent 62%)}.tag{font-size:.78rem;letter-spacing:.18em;text-transform:uppercase;color:#ccc}.hero h1{font-size:clamp(2.8rem,7.5vw,7rem);line-height:.98;letter-spacing:-.065em;max-width:950px;margin:22px 0}.hero p{max-width:620px;font-size:clamp(1rem,2vw,1.35rem);color:#ddd}.cta{display:inline-block;margin-top:20px;padding:16px 25px;border-radius:8px;background:#fff;color:#141414;text-decoration:none;font-weight:750;border-left:6px solid ${b.accent}}section{padding:70px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px}.card{padding:28px;border:1px solid #414145;border-radius:16px;background:#1c1c21}.card h2{font-size:1.4rem}.card span{display:block;width:30px;height:4px;background:${b.accent}}details{border-bottom:1px solid #3a3a40;padding:18px 0}summary{cursor:pointer;font-weight:700}footer{padding:32px 0;border-top:1px solid #333;color:#ccc}a:focus-visible,summary:focus-visible{outline:3px solid white;outline-offset:4px}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
  </style></head><body><header><div class="wrap"><strong>${e(b.business)}</strong><a href="mailto:${e(b.contactEmail)}">${e(c.cta)}</a></div></header><main><div class="hero"><div class="wrap"><div class="tag">${e(b.niche)}</div><h1>${e(c.headline)}</h1><p>${e(c.subheadline)}</p><a class="cta" href="mailto:${e(b.contactEmail)}">${e(c.cta)} →</a></div></div><section><div class="wrap grid">${c.benefits.map((x) => `<article class="card"><span></span><h2>${e(x.title)}</h2><p>${e(x.body)}</p></article>`).join("")}</div></section><section><div class="wrap"><h2>FAQ</h2>${c.faq.map((x) => `<details><summary>${e(x.question)}</summary><p>${e(x.answer)}</p></details>`).join("")}<a class="cta" href="mailto:${e(b.contactEmail)}">${e(c.cta)} →</a></div></section></main><footer><div class="wrap">${e(b.business)} · <a href="mailto:${e(b.contactEmail)}">${e(b.contactEmail)}</a></div></footer></body></html>`;
}

export function negotiationFloor(
  priceCents: number,
  costCents: number,
  minimumMarginPct: number,
  maximumDiscountPct: number,
) {
  if (
    ![priceCents, costCents, minimumMarginPct, maximumDiscountPct].every(Number.isSafeInteger) ||
    priceCents <= 0 ||
    costCents < 0 ||
    minimumMarginPct < 0 ||
    minimumMarginPct >= 100 ||
    maximumDiscountPct < 0 ||
    maximumDiscountPct >= 100
  )
    throw new Error("Invalid commercial policy");
  return Math.max(
    Math.ceil((priceCents * (100 - maximumDiscountPct)) / 100),
    Math.ceil((costCents * 100) / (100 - minimumMarginPct)),
  );
}
export function recommendQuote(input: {
  priceCents: number;
  costCents: number;
  budgetCents: number;
  minimumMarginPct: number;
  maximumDiscountPct: number;
}) {
  const floor = negotiationFloor(
    input.priceCents,
    input.costCents,
    input.minimumMarginPct,
    input.maximumDiscountPct,
  );
  if (
    !Number.isSafeInteger(input.budgetCents) ||
    input.budgetCents < floor ||
    floor > input.priceCents
  )
    return { action: "reduce_scope_or_escalate" as const, floorCents: floor, quoteCents: null };
  return {
    action: "offer" as const,
    floorCents: floor,
    quoteCents: Math.min(input.priceCents, input.budgetCents),
  };
}
