# Cinematic redesign and full design pass

The new attachment (Part 3) is a security and architecture audit brief, not a design brief. This plan covers only the design request; the audit can be a separate plan.

## Look and feel
- Keep the brand: near-black, orange used sparingly, condensed uppercase headlines (Anton) and Inter.
- Add a cinematic layer: letterbox framing, slow light sweeps, soft orange glow, film grain, vignettes and a subtle "frame counter" / timecode details.
- Motion: headlines reveal line by line, images ease in and slowly zoom (Ken Burns), sections fade up as you scroll. All motion respects "reduce motion" settings.
- Cleaner rhythm: larger spacing, fewer borders, one focal image per section, consistent card and button styles.

## Home page
- Hero: full-screen moving image feel (slow zoom + light sweep), staggered headline reveal, small timecode and "REC" detail, scroll cue.
- Studios: large image-led cards with hover reveal instead of the plain grid.
- Showcase: wide 2.39:1 cinema frame with letterbox bars and caption overlay.
- New "How it works" timeline styled as a film strip, then industries, plans, FAQ and final banner refreshed to match.
- Generate 4–6 new cinematic images (studio scenes, campaign stills) so every studio and section has real imagery; no placeholders.

## Every other page — complete design check
Bring each page to the same standard, with a cinematic page header image, matching spacing and the final banner:
- Studios, Industries, Pricing, About, FAQ, Contact, Start your project (planner and result view), Privacy, Terms.
- Header: transparent over the hero, solid on scroll, clean mobile menu. Footer: tidied columns.
- A styled "page not found" screen.
- Check every page at desktop and phone widths in the browser and fix anything that clips, overlaps or looks unfinished.

## Technical details
- Tokens and keyframes (sweep, ken-burns, reveal, letterbox) in src/styles.css; small `Reveal` wrapper using IntersectionObserver in src/components/site/.
- Images via lovable-assets pointers in src/assets; studio images mapped in src/lib/site-content.ts.
- No changes to planner logic, analytics or recommendation behaviour.
- Verify with Playwright screenshots of every route at 1280 and 390 widths; lint, tests and build must pass.
