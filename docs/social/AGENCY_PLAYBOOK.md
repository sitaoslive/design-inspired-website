# TRINITY Agency operating playbook
Version 2026-12-14.1 | Research reviewed December 14, 2026

This is a decision handbook, not a guarantee of virality or $40k in revenue. The compact runtime subset is src/domain/agency-playbook.ts, injected by socialProductionInstructions. The full handbook is deliberately NOT inserted into every model call.

## Evidence register

| Source | Evidence | Decision | Limit |
| --- | --- | --- | --- |
| https://buffer.com/resources/how-often-to-post-on-instagram/ | Analysis of >2M posts from >100k accounts; 3–5 feed posts/week suggested | Start with five posts/week | Observational; not a causal optimum for Trinity |
| https://www.socialinsider.io/social-media-benchmarks/instagram-engagement-report | 21.3M posts across 405k brands, Oct 2025–Mar 2026; reels led median comments/shares, carousels saves | Pair transformation reels with educational and objection-handling carousels | Brand sample; performance depends on account/creative |
| https://www.socialinsider.io/social-media-benchmarks/instagram | Q3 2026 carousels led tracked follower-based engagement | Measure carousel saves/sends, compare within format | Do not compare rates with different denominators |
| https://eden.so/blog/instagram-carousel-study/ | 655,385 carousels, Aug 2025–Aug 2026; longer decks correlated with engagement | Test longer decks where substance merits | Vendor index, selection effects; no causal rule; publishing limits vary by integration |
| https://buffer.com/resources/instagram-algorithms/ | Reports watch time, likes/reach, sends/reach as prominent Instagram signals | Optimize first frame, payoff, send-worthiness | Ranking evolves; no universal winning hook |
| https://ads.tiktok.com/business/en-US/creative-codes | Platform-native ad guidance: hook/body/close, refresh creative | Make native edits rather than generic ads | Paid creative guidance; not organic guarantee |
| https://blog.youtube/creator-and-artist-stories/youtube-shorts-deep-dive/ | Creator advises immediate first-second hook and satisfying payoff | First frame must carry the premise | Creator guidance, not experimental universal optimum |
| https://developers.facebook.com/docs/insights/overview/ | Authorized Insights APIs supply platform metrics | Use permitted account data with real identifiers | Availability varies by account, metric and API |
| https://v2.neokens.com/docs | OpenAI-compatible Neokens V2 gateway | Use Neokens for social text inference | Actual model availability, output limits, cached-token billing require live verification |

## Brand and commercial logic

For Trinity's own channels: black #000000, graphite #161616, orange #FF6A00, white #FCFCFC, bold Archivo headline and Inter body. Use real brand reference imagery and verified offer/price data. For client brands, use their own selected brand DNA instead of these defaults.

Prioritize buyers' desired outcomes: recognizable premium brand, differentiated product, memorable advertising, faster campaign creation, stronger customer experience. Show actual work; never invent customer ROI, spend savings, reviews or revenue. Demonstrations and fictional redesigns must be labeled when needed. Measure qualified preview requests, opportunities, paid invoices, net collected revenue, contribution margin and retention.

Recurring series: Ordinary → Iconic; Reinvent Everything; The $50K Look (aesthetic descriptor, not actual spend); If I Owned This Brand (spec concept); Websites That Feel Alive; Your New AI Employee; Behind the WOW; founder lessons; Trinity Dog (disclose synthetic content as required).

## Hooks and creative writing

Build hooks as visual + spoken + overlay combinations. Choose a specific buyer and a visible payoff; start with the reveal, physical action, contrast or a credible specific claim. No greeting, generic motivational slogan, unexplained logo intro, bait-and-switch, or guaranteed income. Hooks are hypotheses. Use the rubric in the runtime playbook: relevance 25%, specificity 15%, clarity 20%, visual payoff 15%, originality 10%, commercial intent 15%. This is a subjective planning rubric, not a predictor of actual engagement.

Examples for Trinity (adapt to real proof):
- Same product. Different perception. — split-screen before/after.
- This started with one ordinary photo. — original photo then result.
- Your product is good. Does your advertising show it? — contrast.
- What if coffee wasn't something you drank? — conceptual reinvention.
- Before you commission another product shoot, see this. — show actual workflow, not unproven savings.
- Can a phone photo become a campaign? — visual demonstration.
- Why does this identical package look more expensive? — reveal light/composition.
- A prettier logo won't fix an invisible product. — show actual positioning.
- Three lighting choices that make packaging look premium. — reproducible lesson.
- Make your brand look like the category leader. — aspirational visual, no status guarantee.
- The first thing I check in a product campaign. — founder insight.
- This website is not a brochure. — show interactive experience.

## Format and publishing experiments

Initial cadence: Mon Reel (discovery), Tue carousel (education), Wed Reel (demonstration), Thu carousel (objection/consideration), Fri Reel (offer proof). One or two Stories daily if substance exists. Recut winning topics into TikTok and Shorts with independent openings, pacing, cover, captions and metadata. Test seven feed posts/week only if marginal qualified outcomes justify spend and quality remains consistent. Carousel starting deck 6–8 slides; test 9–10, shorter 4–5 for focused stories. Longer editorial decks are a future platform-specific experiment; the current schema caps at 10. Do not pad. These are initial hypotheses.

Carousel: slide 1 hook; slide 2 second independent hook/context; slides 3–5 proof or teachable insight; slides 6–7 payoff; last single CTA. 1080×1350 editorial output. Separate typography from generated imagery; keep copy short and high contrast. Export exact raster with ordered names and alt text.

Reel: immediate visual action, clear promise before 3s; proof early, tension/reveal, useful or satisfying payoff, final CTA; use 9:16; length justified by story, not filler. TikTok: native hook/body/close, conversational action, no imported watermark. Shorts: first-second premise, standalone payoff and title alignment. Stories: immediate context + single sticker/reply or link action, preserve safe UI regions. Paid ads: show product and benefit early; verified offer, proof, objection, CTA/destination match; approvals, spend cap, disclosure.

## Commercial production stages

1. Brief and confirmed brand knowledge; determine buyer and objective.
2. Concept and hook shortlist; select visual and narrative mechanism.
3. Generate native production contract; validate schema, hook continuity, proof, timing and CTA. One bounded correction; invalid output is not delivery.
4. Export render manifest. For each unit: generate or source approved background/keyframes; reuse identical frame keys, maintain product identity, lock camera and lighting, create motion clips, VO and sound independently.
5. Compose typography separately; verify dimensions, contrast, safe areas, continuity and physical plausibility. Inspect actual images and sampled video frames for labels, identity, object count, deformities, reflection, crop, exposure, and text. Human review needed if no calibrated visual model; never claim a structural check is visual quality.
6. Approve actual media, rights, captions, verified claims, landing destination and cost. Publish only through an authorized account and record external media ID, status, URL and UTC publish time. Unknown submissions require reconciliation; never replay blind.
7. Collect comparable metrics at 24h, 72h and 7d as available; keep raw numerator and denominator, source, observation time, format, goal, variant ID and paid/organic split. Use UTM campaign/content and verified payment outcomes. Do not confuse platform clicks with qualified leads or collected revenue.
8. Learn: compare same objective, format and age. Initial 500-reach gate is only a noise heuristic, not statistical significance. Test one variable, account for seasonality and audience; do not automatically scale spending from observational lift.

## Token and cache operations

- Neokens only for social production. Set TRINITY_NEOKENS_ONLY=true to restrict the broader registered intelligence path. Other legacy paths must be audited separately.
- Run deterministic validation, manifests, calendar, comparisons and PNG composition locally (zero inference calls).
- Hash cache key including user/workspace, prompt, instructions, version, mode, and model selection configuration supplied to the caller. Only reuse valid output and only within scope. 30-minute TTL in existing persistent cache. Exact caching is not provider prompt caching.
- Production max input estimate 18k; output up to 4.2k per explicitly requested format (16k overall). At most one corrective generation in customer Studio, not an unbounded agent chain. Provider rejection fallback may attempt another registered Neokens model; actual upstream charges and token behavior need verification.
- Use stable system instructions, compact facts, exact brand revision, limited approved references. Never resend the full research handbook. Record provider usage, including reported cache reads. Avoid assuming a provider discount; model rates are administrator-verified.
- Existing workspace spend checks and customer credit reservations remain. A separate atomic per-inference dollar reservation and global customer budget are still required to enforce a hard currency ceiling. No new media spend or publishing in this change.
- Optional paid image/keyframe submission uses fal-ai/flux-2-pro via the existing Fal adapter; set TRINITY_SOCIAL_RENDER_ENABLED=true only after pricing and credentials are verified. Each approved unit uses an atomic customer credit reservation and a stable job ID. Motion rendering still requires a separately configured and verified provider. Neokens text routing does not prove media model availability. Review estimates before authorizing rendering; reuse existing approved frames, fix one failed unit, never regenerate the entire campaign unnecessarily.

## Status and release gates

Code implements planning, native formats, bounded text inference, cache, manifest, manual local raster composition, optional approval-gated single-image/keyframe submission and comparative-metric calculation. Automatic generation of every final media unit, pixel/temporal quality assessment, authorized multi-platform publishing, scheduled insights ingestion, automatic revenue attribution and persistent experiment learning are NOT delivered by the playbook alone. Require provider contract tests, durable idempotency, atomic spend reservations, real credentials, account permissions, integration tests and verified production outputs before enabling. Do not merge without green CI and visual review of exports.
