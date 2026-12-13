# Creative Studio Quality Audit — Trinity AI

**Scope:** Individual audit of all 8 studios defined in `src/lib/site-content.ts`.

## Summary Finding (HIGH)
Currently, **AI Creative Director** (`/start` via `src/lib/plan.server.ts`) is the only studio with a live AI execution pipeline. The remaining 7 studios exist in the marketing catalog (`studios.tsx`), as recommendations in `PlanResultView.tsx`, and as status checkboxes in `/account` (`customer_projects.studio_progress`), with **no interactive generation UIs or provider-backed asset pipelines**.

## Studio-by-Studio Audit
1. **AI Creative Director**
   - *Implemented:* Brief input, image/text reference upload, strict JSON schema output (`bestFit`, `recommendedStudios`, 3–4 `phases`, `referenceInsights`), saves to `customer_projects`.
   - *Missing:* Persisting uploaded references to private Storage; iterative plan refinement chat.
2. **Cinema Studio**
   - *Implemented:* Catalog entry + Console `demo.generate` n8n contract (`spec_ad` / LTX Studio adapter stub).
   - *Missing:* Customer-facing script/storyboard editor, scene-by-scene prompt builder, continuity reference locking, LTX Studio job polling, video timeline preview, and MP4 export.
3. **Image Studio**
   - *Implemented:* Catalog entry + `runFalModel` adapter stub (`fal-ai/flux-pro/v1.1`).
   - *Missing:* Text-to-image & image-to-image UI, Brand DNA style injection, resolution/aspect-ratio controls, variation grid, and private asset library.
4. **Website Studio**
   - *Implemented:* Catalog entry + `notifyFramerCms` webhook helper.
   - *Missing:* Sitemap & section copy generator, interactive preview, and verified Framer CMS/Plugin sync workflow (note: Framer has no public REST API to create arbitrary sites from scratch; only CMS collection sync / plugin workflows are supported).
5. **Campaign Studio**
   - *Implemented:* Catalog entry + `PlanBuilder` multi-studio plans.
   - *Missing:* Structured campaign package generator (messaging matrix + ad copy + visual briefs + rollout calendar as exportable bundle).
6. **Social Studio**
   - *Implemented:* Catalog entry.
   - *Missing:* Platform-specific formatters (IG Reels 9:16, LinkedIn carousel, TikTok hooks) and scheduled export.
7. **Sound Lab & 3D Studio**
   - *Implemented:* Catalog entries only.
   - *Missing:* Voiceover/music provider adapter (e.g., ElevenLabs/fal audio), 3D mesh/render provider adapter, audio player & GLB viewer.
