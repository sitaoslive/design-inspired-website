# Public site parity audit — source review

Compared the current canonical generated route tree and the independent Trinity Ad source home, root and generated routes. This is a source audit, not visual regression or a full security review.

## Preserve the original Trinity Ad experience

The original HomePage imports a responsive hero (portrait and landscape assets), HeroOffer, BrandShowcase, WowCompare, Services, CaseStudies, FeaturedWork, AiAgents, AdvertisingShowcase, HowItWorks, Founder, Pricing, HomeHelper, Faq, FinalCta and MobileProjectBar. Retain the exact artwork and interaction semantics in the Ad division. Do not replace them with generic product cards. The original root contains language-aware layout, consent initialization, structured data and font preloads.

The canonical route tree contains /ad, /ai, /agents, /create, /contact, /privacy, /terms, /pricing and the authenticated customer and console routes. The following original route families have no direct counterpart in that generated tree:

- /es and the optional-locale routes: preserve Spanish and old ?lang=es redirects.
- /{-$locale}/work/$slug: preserve case-study deep links, metadata and media.
- /{-$locale}/book and /booked: preserve booking and confirmation behavior.
- /{-$locale}/welcome: preserve onboarding flow after reviewing identity and ownership.
- /{-$locale}/license and /policy: preserve legal content and stable URLs.
- /robots.txt and /sitemap.xml: check server/static handling and canonical indexing.
- /api/home-helper: preserve the public assistant only after rate-limit, data and spending review.

The original /api/upload, /api/public/stripe-webhook, /api/workflows/$workflowId/steps and /{-$locale}/admin/files are privileged or integration endpoints, not public visual features. Do not blindly copy or redirect them. Inventory caller identities, signatures, storage rules and merchant binding; move only required reviewed functions. Never duplicate payment processing across two webhooks without explicit event ownership and deduplication.

## Cutover checks

Retain the existing Ad deployment until responsive screenshots and videos match approved behavior; verify every historical public link, localization, SEO and consent. Replay only synthetic signed enquiry fixtures in staging and verify one HQ record. No raw source history, production data or environment secrets should be imported into Factory. Both source repositories remain unchanged on main.

No UI parity or runtime endpoint parity is certified from this audit. The generated route tree does not enumerate all static files or server-handled endpoints.

## Staged media migration

The unified /ad route now has an opt-in responsive hero, three original product comparisons and five original website video projects. The source manifest preserves 18 original asset paths, byte counts, media types and Git descriptor blob IDs. Descriptor IDs are not hashes of the actual media. The importer requires the verified original Ad deployment origin, refuses redirects or mismatched media sizes/types, stages the collection, and never replaces an existing destination. Run from the repository root:

```bash
TRINITY_AD_SOURCE_ORIGIN=https://your-verified-original-ad-host.example node scripts/import-legacy-ad-media.mjs
node scripts/import-legacy-ad-media.mjs --verify
```

The example host is a placeholder, not a live website. Transfer the verified asset collection with the reviewed HQ deployment and enable VITE_TRINITY_AD_MEDIA_READY=true only after inspection. Vite rejects startup/build with missing or wrong-size files when enabled. Keep disabled until the original bytes and visual playback are confirmed. The new UI uses native range and video controls instead of the original autoplay/swipe choreography. Complete parity (case studies, original navigation, language, booking and legal routes) remains outstanding. Both original source histories and live deployments are preserved.

The destination repositories must be private under `trinityaishop`, the connected Trinity AIM account. No private target was accessible at the time of this change; the connector cannot create repositories. This remains a staged integration in the original source branch, not a cross-repository merge or production cutover.
