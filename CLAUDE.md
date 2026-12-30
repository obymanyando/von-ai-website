# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## What This Is

VonAI website (von-ai.com): the landing site for one offer, an AI Audit in two sizes (1 to 9 people, 10 to 100 people), aimed at professional services firms. Training, coaching and builds are only sold from an audit's findings. Two public pages (single-page Home, Contact), an Insights library that is built but hidden (`INSIGHTS_ENABLED = false`), plus an admin dashboard and a (currently disabled) AI chat assistant. The design source is the handoff in `vonai_redesign/` (README, HTML references, `en.json`); its layout and tokens still apply, but its copy sells the retired 30-day workflow offer. No client case is shown until a client agrees to be named.

---

## Commands

Run from the repo root:

```bash
npm ci --legacy-peer-deps  # Install (vite 8 vs @vitejs/plugin-react-swc 3 peer conflict)
npm run dev                # Dev server at localhost:8080
npm run typecheck          # tsc --noEmit on the app
npm run lint               # ESLint (20 pre-existing errors: Admin, Auth, BrandGuide, src/components/ui, supabase/functions email code)
npm run build              # Production build (Vite) chained with check:copy
npm run check:copy         # i18n keys resolve, _parked unreferenced, no prices shipped (needs dist/)
npm run preview            # Preview production build locally
npm run test:workers       # Node test runner on workers/ and supabase/functions/ *.test.ts (needs Node 22.18+)
npm run typecheck:workers  # tsc on workers/supabase-keepalive
```

The app has no test runner; only `workers/` and `supabase/functions/` have tests (`npm run test:workers`). `check:copy` is the automated copy gate; it runs after every build and fails the build on a violation.

### Commit gate

Activate the hook once per clone (hooks are machine-local; this covers every worktree of the clone):

```bash
git config core.hooksPath .githooks
```

`.githooks/pre-commit` blocks the commit unless all of these pass: Node is 22.18+, `typecheck`, `typecheck:workers`, ESLint on the staged `.ts`/`.tsx` files only, `test:workers`, and `build` (which chains `check:copy`). Lint is staged-only because of the legacy errors above: touching one of those files means fixing its errors. Warnings do not block. `--no-verify` skips the hook.

`.github/workflows/ci.yml` runs the same checks on every PR to `main` and every push to `main`, on Node 22.18+ (below 23), with lint on the PR's changed `.ts`/`.tsx` files blocking and the full-repo lint as a non-blocking report. CI never deploys and holds no secrets; deploys stay manual. `main` has no branch protection, so a red run does not block a merge or a direct push: check it before deploying.

---

## Stack

- **React 18 + TypeScript + Vite** (SWC transpiler)
- **Tailwind CSS 3** with HSL CSS variable tokens + shadcn/ui (Radix UI)
- **React Router v6** (client-side SPA routing)
- **TanStack React Query** for server state
- **Supabase** — PostgreSQL + Auth + Edge Functions (serverless)
- **i18next** — localization; English only for now (see Localization)
- **next-themes** — forced to the light theme (no dark theme is designed)

---

## Architecture

### Routing (`src/App.tsx`)

All routes are client-side. Public pages wrap themselves in `<Layout>` (Navbar + Footer). `<ChatWidget>` is commented out in `App.tsx`; leave it off unless told otherwise.

| Route | Page |
|---|---|
| `/` | Home: one long page with anchors `#offer`, `#process`, `#next`, `#faq` |
| `/contact` | Calendly inline embed + contact form (`send-contact-email`) |
| `/resources` | Insights library (featured banner, type/access filters). Hidden: redirects to `/` while `INSIGHTS_ENABLED` is false |
| `/resources/:slug` | Resource detail; gated ones use `GatedDownloadDialog`. Hidden the same way |
| `/privacy` | Privacy policy |
| `/auth` | Login / signup |
| `/admin` | Admin dashboard (role-gated) |
| `/brand-guide` | Brand guide + PDF export (still documents the old palette) |

`/ai-roi-sprint`, `/services`, `/roi-calculator`, `/30-day-outcome-pilot` and `/about` redirect to `/`: 301s in `public/_redirects` (Workers static assets) plus a client-side fallback (`RETIRED_PATHS` in `App.tsx`). `_redirects` also sends the deleted pilot PDF to `/`, and 302s `/resources` and `/resources/` to `/` while Insights is hidden. Never add a `/resources/*` or `/resources/:slug` rule: `_redirects` wins over assets, and the PDFs under `/resources/` must stay reachable from emails already sent. There is no About page by design.

`ScrollToTop` scrolls to the URL hash target when there is one (instant on page change or cold load, smooth for same-page anchors); section links everywhere are router links to `/#id`.

### Component Conventions

- `src/components/ui/` — shadcn/ui primitives (do not hand-edit; regenerate via CLI)
- `src/components/` — shared components (`Layout`, `Navbar`, `Footer`, `ResourceCard`, `GatedDownloadDialog`, `ChatWidget`, `Section` for Privacy)
- `src/components/site/` — redesign primitives: `Logo` (transparent wordmark), `SectionIntro` (eyebrow + H2 + lead), `ClosingCta` (dark CTA card)
- `src/components/home/` — the Home sections in page order (`Hero` + `AuditReport`, `Problem`, `Offer`, `Process`, `Next`, `Fit`, `Faq`)
- `src/pages/` — one file per route; use `<Layout>` and `<SEO>` at the top

`<Layout closingCta={{ title, subtitle }} footerVariant="full|minimal">`: Home and Insights (when enabled) pass a closing CTA; Contact uses the minimal footer.

Data and helpers:
- `src/lib/site.ts` — `CONTACT_EMAIL`, `CALENDLY_URL`, `INSIGHTS_ENABLED`, `HOME_SECTIONS`, `FAQ_COUNT`. Re-enabling Insights: set the flag to true, restore `/resources` in `sitemap.xml` and `llms.txt`, remove the two `/resources` 302s
- `src/lib/copy.ts` — derives display strings from en.json values (metric chips, "Week 1: Title" splits)
- `src/data/resources.ts` — the Insights library; adding a resource is a data-only change. `featured: true` picks the banner (falls back to newest)
- `src/data/exampleReport.ts` — structure of the hero "Example audit"; its strings and illustrative numbers live in `home.report.*`

### Localization

All user-visible strings live in `src/i18n/locales/en.json`. Use the `useTranslation()` hook and dot-notation keys (`t("home.hero.title")`).

- **English is forced** (`lng: "en"` in `src/i18n/index.ts`) and `fi.json` is not imported, because it still holds the old offer (including a price). Both are marked `TODO: re-enable FI`. Do not edit `fi.json` or machine-translate; add new keys to `en.json` only until the FI translation exists.
- **No prices anywhere.** `en.json` keeps a `_parked` block (pricing, About copy) exactly as delivered, but nothing may reference it, and a Vite plugin (`stripParkedCopy` in `vite.config.ts`) removes it from the bundle. Cost questions are answered with `home.faq.a1`. `npm run check:copy` enforces this.

### Styling

Tailwind utility-first, light theme only (`forcedTheme="light"`). Fonts: Geist and Geist Mono (Google Fonts in `index.html`).

Colour tokens are CSS variables in `src/index.css`: the shadcn set (`background`, `foreground`, `primary` = ink, `secondary`, `muted`, `border`, `input`, `ring`, `destructive`) remapped to the redesign palette, plus the "Redesign palette" block mapped in `tailwind.config.ts` as `ink-*`, `surface-*`, `line-*`, `night-*` and `brand-*` (the accent, kept in oklch). Never use raw hex in components.

Shared component classes in `index.css` (`@layer components`): `site-container`, `eyebrow`, `mono-label`, `h1-home`, `h1-page`, `h2`, `h2-cta`, `lead`, `pill` + `pill-dark|pill-soft|pill-light|pill-lg`, `link-underline`, `ring-deco`. Shadows: `shadow-window`, `shadow-lift`. Reduced motion is respected globally.

### Supabase Integration

Client: `src/integrations/supabase/client.ts`
Types: `src/integrations/supabase/types.ts` (auto-generated — do not hand-edit)

**Tables:** `chat_conversations`, `chat_messages`, `contact_submissions`, `rate_limit_events`, `user_roles`, `leads`, `lead_messages`, `lead_agent_settings` (service role only, holds a secret). `testimonials` (public read, not in migrations) is what `workers/supabase-keepalive` reads every 3 days to stop the free-tier project pausing; see its README. The `keepalive-api` cron job in the database does the same every 4 hours.
**RPC:** `has_role(user_id, role)`, `get_users_with_roles()`
**RLS:** enabled on all tables; admin role required for sensitive reads

### Edge Functions (`supabase/functions/`)

| Function | Purpose |
|---|---|
| `chat/` | AI chat streaming via SSE; called from `ChatWidget.tsx`. Its `VONAI_CONTEXT` prompt mirrors the offer copy and must never quote prices |
| `send-contact-email/` | Contact form handler; called from `Contact.tsx`. Saves the lead, sends the AI agent's first reply and emails a summary to `hello@von-ai.com` |
| `lead-inbound/` | Resend webhook: the AI agent answers a lead's email replies until they book. See its README. Its prompt (`_shared/lead-agent.ts`) mirrors the offer and must never quote prices |
| `og-meta/` | Open Graph meta for `/`, `/contact`, `/resources` (other paths fall back to `/`). The `/resources` entry is kept for re-enabling Insights |

All have `verify_jwt: false`. `chat/` and `send-contact-email/` are rate limited; `lead-inbound/` checks Resend's webhook signature.

### Environment Variables

Frontend (Vite prefix required):
```
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

Backend / Edge Functions:
```
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
SESSION_SECRET
```

`.env` and `.env.local` are gitignored; put the two `VITE_` values in `.env.local` for local dev. Edge function changes need `npx supabase functions deploy <name> --project-ref rqoxgcwicjuphfcwbxka`; they are not deployed by the site build.

---

## Key Files

| File | Purpose |
|---|---|
| `src/App.tsx` | Root: providers, router, all routes |
| `src/pages/Home.tsx` | Single-page Home; sections live in `src/components/home/`, JSON-LD has no price |
| `src/components/ChatWidget.tsx` | AI chat UI with SSE streaming |
| `src/components/Layout.tsx` | Global layout wrapper |
| `src/i18n/locales/en.json` | All English UI strings |
| `vonai_redesign/README.md` | Design handoff: layout, tokens and hard rules for the site |
| `scripts/check-copy.mjs` | Copy guardrail behind `npm run check:copy` |
| `src/integrations/supabase/client.ts` | Supabase client init |
| `supabase/functions/chat/index.ts` | AI chat edge function |
| `tailwind.config.ts` | Colour tokens (shadcn + redesign palette), fonts, shadows |
| `vite.config.ts` | Build config, including the `_parked` stripping plugin |
