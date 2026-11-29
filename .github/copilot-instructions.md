# temperedpixel.com — project context

Ryan's portfolio site, built with Astro. Public repo: `github.com/rgclayton/temperedpixel`.

## Running the dev server

Node must be **>=22.12.0**. The system default Node (20) breaks the project — use Node 24 via nvm:

```bash
source ~/.nvm/nvm.sh && nvm use 24
npm run dev -- --port 4321
```

Dev server runs at `http://localhost:4321`. (`nvm alias default 24` would make this permanent, but hasn't been set yet.)

## Tech stack

Astro 6.4.2, vanilla JS (no framework), scoped CSS per-component, Content Collections for projects.

- `npm run dev` — start dev server (use Node 24, see above)
- `npm run build` — production build to `dist/`
- `npm run preview` — serve the production build locally

## Content Collections — projects

- Files: `src/content/projects/*.md`
- Schema: `src/content.config.ts` — defines all frontmatter fields; validate here when adding new fields
- Each project renders at `/work/<slug>` via `src/pages/work/[slug].astro`

Frontmatter fields:

```yaml
title: string
type: engineering | design
summary: string           # shown on card
year: string
role: string
tags: string[]
order: number             # global sort order (can be decimal, e.g. 1.5)
size: normal | wide | tall | large   # bento grid span
tabletSize: normal | wide | tall | large   # optional tablet override
desktopOrder: number      # optional per-breakpoint visual order
tabletOrder: number
image: /projects/<slug>/cover/<filename>.png   # optional card background
featured: boolean
placeholder: boolean
github: url               # optional
```

Bento grid sizes: `normal` = 1×1, `wide` = 2×1, `tall` = 1×2, `large` = 2×2.

Adding a new project:
1. Create `src/content/projects/<slug>.md` with frontmatter
2. Drop a cover image in `public/projects/<slug>/cover/<filename>.png`
3. Set `image: /projects/<slug>/cover/<filename>.png` in frontmatter
4. Add detail page images anywhere under `public/projects/<slug>/` and reference them in the markdown body as `![alt text](/projects/<slug>/filename.png)`

## Images on detail pages

- Clicking a prose image opens a lightbox (`window.__lightboxOpen`)
- Lightbox component is `src/components/Lightbox.astro`, already imported in `[slug].astro`

## Card background images

- Full-bleed with a top-down gradient scrim (dark behind the text, lighter at the bottom so the image shows)
- When `image` is set, text switches to white overrides (`.has-image` class)
- Hover effect: `.card-bg` zooms to `scale(1.05)`, only when reduced motion isn't requested
- `background-position: left bottom`
- The card label shows the year (prefixed with "Design" for design projects), not a repeated "Engineering"
- Detail pages reuse the cover as a soft wash behind the header (`.cover-glow`), and the "Next project" link is a cover tile

## CSS scoping

- All component styles are scoped by default in Astro (`:global()` needed for child elements not in the component template)
- The `.prose` styles in `[slug].astro` use `:global()` wrappers for markdown-rendered content

## Current project layout (desktop, 3-column grid)

```
[ Site Redesign 2×1       ] [ Milo     ]
[ Forge 1×2 ] [ AI Tooling 2×1        ]
[ Forge     ] [ Dexter ] [ Otto 1×2  ]
[ TechComm 2×1            ] [ Otto     ]
```

Order values: Site Redesign=1 (wide), Milo=2 (normal), Forge=3 (tall; tabletSize normal so tablet has no gap), AI-Assisted Tooling=4 (wide), Dexter=5 (normal), Otto=6 (tall), Technical Communication=7 (wide). Top row is content-height (no 2-row spans) so it sizes to the card text. Keep the desktop grid filled when adding cards; total occupied cells should be a multiple of 3. Preserve this order across breakpoints unless intentionally changed.

Tablet uses two columns: Adobe.com, Milo, Forge, AI-Assisted Tooling, Dexter, and Otto are normal tiles; Technical Communication spans both columns at the end.

## Content framing & writing style

Core framing across all project copy: *Senior/Staff-level engineer functioning as the technical lead for several layers of a major platform redesign — high-volume production engineering, tool ownership, and cross-org technical liaison.*

This framing isn't aspirational marketing — it came from an evidence-based
analysis (Claude reviewed Ryan's Otto task history, Slack, email, Teams
calendar, and GitHub activity and reported back what the data actually
showed). The evidence behind it, for reference when writing new copy or
extending existing project pages:

1. **De facto tech lead for one specific slice, not a generalist
   contributor.** ~85% of tracked work (94/149 Otto tasks + 34/44 PRs
   tagged Site Redesign; another 21 tasks + 5 PRs tagged Forge) points at
   one program, not spread thin across Milo generally.
2. **Built and owns an internal tool, not just product code.**
   `libs/c2/tools/page-animator/` (Forge) — a bookmarklet + Sidekick-launched
   panel letting production/content people author scroll and hover
   animations without filing an engineering ticket. Recurring "Forge
   Standup" (2–3x/week) plus a separate "Forge AUS Standup" for the
   Australia-hours team confirm a team actually depends on the tool and on
   Ryan, not just a side contribution.
3. **Pulled in as the expert, not assigned as the implementer.** Slack
   loops are people bringing things *to* Ryan (accessibility issues flagged
   for his opinion, design asking if something should route into his
   queue). Meeting list is full of *Handoff to Eng* / *Handoff to Authors*
   sessions bridging Design, Creator, and Global Web Production — Ryan is
   the translation layer — plus intake/process-review meetings (shaping how
   work flows in) and named seats on the Performance Tiger Team and
   accessibility review sessions.

Explicitly **not** engineering management — no 1:1s or headcount signal in
the data — but clearly past "just write the code you're assigned."

**Tone, derived from the shipped copy (see `milo.md` etc.):**
- First-person, confident, understated — no résumé buzzword inflation.
- Consistent structure per project: `## Overview` → `## What I do` (bolded
  bullet-style sub-headers, one theme per bullet) → `## What I've learned`.
- Long, clause-dense sentences that fold technical + organizational context
  together, followed by a short, punchy closing sentence per section.
- Impact framed matter-of-factly ("the value shows up in what doesn't go
  wrong") rather than self-congratulatory.
- Specificity over generality: named tools, named teams, named numbers
  (PR counts, vulnerability counts, standup cadence) instead of vague
  claims.

Projects: Milo, Adobe.com Site Redesign, Forge, Otto, Dexter/AEM, Technical Communication, AI-Assisted Tooling — all written through this lens (see `src/content/projects/*.md`). Resume-aligned wording and claim boundaries: OneDrive KB `AI testing/temperedpixel-context/resume-positioning-handoff.md`.

## Accessibility baseline (audited 2026-11-28)

- Text must meet WCAG AA: 4.5:1 (3:1 for ≥24px or ≥18.66px bold). `--text-dim` is #9a9aa3 for this reason; don't darken it.
- Use `--accent-text` (not `--accent`) for purple **text**; `--accent` is 4.4:1 on cards. `--accent` stays for borders, glows and large display text.
- Type scale: 12px for interactive text (nav, links, buttons, meta); 11px weight 500 with em tracking for scanned labels (eyebrows, card/detail type, section and footer labels); 10px weight 500 `--text-tag` for tags (Ryan's design call). Body weight is 350; never use weight 300 under 14px.
- Letter-spacing is always in `em`, never `px`.
- Balance accessibility fixes against the visual design; review changes critically for hierarchy and balance, not just audit scores.
- Links inside prose are underlined, not color-only.
- The global `:focus-visible` ring is in `global.css`; don't remove outlines without replacing them.

## Layout tokens

Defined in `global.css`: `--page-max` (1280px), `--measure` (720px reading column), `--measure-wide` (960px), `--gutter`, and `--page-inline`. Full-width sections (nav, hero, grid, footer, Studio, 404) pad with `--page-inline` so every left edge lines up with the nav. Reading pages use a `--measure` column. `--page-inline` uses `%`, so only apply it to full-width elements.

Placeholder projects (`placeholder: true`) get no card and no detail page; their URLs show the branded `src/pages/404.astro`.

## Page transitions and performance

- **Design bar:** refine every change with a critical design eye. Motion should feel smooth and intentional, never glitchy, and must keep readability and accessibility intact.
- Hero photos are resized copies in `public/photos/hero/` (landscape 2560px, portrait 1800px, ~quality 72). Originals in `public/photos/` stay untouched. Only the chosen photo loads (hidden CSS backgrounds still download); it stays the same while browsing and changes on refresh.
- Easing token `--ease-smooth` (`cubic-bezier(0.32, 0.72, 0, 1)`). The morph runs 0.45s; the incoming page 0.35s.
- Only the clicked card gets `view-transition-name` (`cover-<slug>`, `title-<slug>`), set in `ProjectGrid.astro`. Naming every card puts all covers above the page and hides their text during the transition.
- Coming back from a project, the origin card is scrolled into view (only if needed) in `astro:after-swap`, and card text fades in, rippling out from it.
- No global `scroll-behavior: smooth`, and no scroll-to-hash script: Astro handles `#hash` links and back-scroll restore. Same-page anchor links scroll smoothly via `Nav.astro`.
- Script listeners belong at module level, not inside `astro:page-load`; module scripts run once, so listeners added in page-load accumulate.
- Videos swapped in by the router fail to load (they're parsed in an inert document). `Base.astro` calls `video.load()` on `astro:after-swap` to retry them.

## Motion and effects (Phase 3)

- Temper colours: `--temper-straw` → `--temper-bronze` → `--accent` (purple), like heated steel.
- Hero name intro: letters fade in place (opacity only, no movement), then "Pixel" heats letter by letter. It plays once per session (`html[data-tempered]` is set on swap), so refreshing replays it.
- Cards: cursor glow (`--mx`/`--my`) on mouse devices instead of a zoom. A time-based rise (`.reveal-pending` → `.revealing`) runs when a card enters from below. A card re-arms only once it's fully off-screen below, so scrolling down replays the rise and scrolling up never does.
- `DiffSlider` takes a `changes` prop (`label`, `note`, `box` in %, `pos`). Chips spotlight the region and glide the split. After the first sweep they glow once as a click hint. Chips are styled unlike static tags (sentence case, filled, icon) so they read as buttons.
- Hover uses colour, light and border only. Save movement (lift, shift) for when it means something.
- Project cards are `<article>`s. The title link (`.card-link`) is stretched over the card (`::after`, inset 0), so the whole card is clickable while screen readers get the full content. The card is `isolation: isolate`; its photo and glow layers use negative z-index. Don't add `aria-label` to the card or make it a single link again.
- `DiffSlider` `mobileCrop` (0–1) shows only the left part of the image at ≤640px. Sweep and chip `pos` values stay in image %; `glide` converts them to stage %.
- Every effect is skipped under `prefers-reduced-motion`.

## Studio

The "Studio" link in `src/components/Nav.astro` is live again (re-enabled 2026-11-28 alongside the first experiment, the visual diff slider). It's marked active on `/studio` and its sub-pages.

The Photography section on `/studio` is hidden (`showPhotography = false` in `studio.astro`) until a new WebGL gallery is ready. Don't re-enable it without checking with Ryan.

Experiments in `src/content/experiments/` link either to an internal page (`page: /studio/...`, same tab) or to an external `url` (new tab).

## Custom domain / DNS (temperedpixel.com)

GitHub Pages is enabled (source: GitHub Actions), deploy workflow succeeds, and `temperedpixel.com` is set as the custom domain in GitHub's Pages config (done via `gh api`, not visible in git history).

Correct DNS records at the registrar (GoDaddy):
- `A @` → 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153
- `AAAA @` (optional) → 2606:50c0:8000::153, 2606:50c0:8001::153, 2606:50c0:8002::153, 2606:50c0:8003::153
- `CNAME www` (optional) → rgclayton.github.io.

**2026-09-28 fix:** HTTPS wasn't enabling because a leftover GoDaddy "parked domain" A record (3.33.130.190 / 15.197.148.33) was mixed in alongside the correct GitHub A records, blocking domain verification/cert issuance. Ryan found and deleted the parked record in GoDaddy's DNS panel. After removal, DNS resolved cleanly (verified via 8.8.8.8/1.1.1.1) and plain HTTP served the site correctly. HTTPS cert issuance was still pending immediately after — check `gh api repos/rgclayton/temperedpixel/pages --jq .https_enforced` and toggle "Enforce HTTPS" in repo Settings → Pages once the cert is issued (this can't be flipped via API until the cert exists).

## Remaining work

**High priority**
- Placeholder covers: AI Tooling, Dexter/AEM, and Technical Communication reuse copies of the Forge, Site Redesign, and Milo covers (placed so matching backgrounds aren't adjacent on desktop). Replace with dedicated art when available.
- Confirm HTTPS cert issued for temperedpixel.com and enable "Enforce HTTPS".

**Medium priority**
- 404 page background photo: add a full-bleed photo with a dark scrim behind `src/pages/404.astro`, like the homepage hero. Ryan is choosing the image.
- More live page links: Adobe.com Site Redesign has a "Live pages" section — add more URLs as redesign waves launch.
- Forge/Milo detail screenshots: could add inline screenshots the way Otto has them.

**Low priority**
- `nvm alias default 24` — set Node 24 as default so the dev server starts without manual version switching.
- Milo detail page: could add specific block names or PR count once comfortable with public detail level.

## Key files

| File | Purpose |
|---|---|
| `src/content/projects/*.md` | All project content |
| `src/content.config.ts` | Frontmatter schema |
| `src/pages/work/[slug].astro` | Detail page template |
| `src/pages/index.astro` | Homepage (imports ProjectGrid) |
| `src/pages/about.astro` | About page |
| `src/components/ProjectGrid.astro` | Bento grid layout + ordering script |
| `src/components/ProjectCard.astro` | Card component (background image, hover, tags) |
| `src/components/Lightbox.astro` | Image lightbox (used on detail pages + studio) |
| `src/layouts/BaseLayout.astro` | Site shell, nav, fonts, global CSS |
| `public/projects/` | All project images |
