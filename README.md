# Evolvia Tech website

The Evolvia Tech website presents the company's software, AI, cloud, project,
team, career, and engineering blog content. It is a client-rendered React single
page application built with Vite.

React and React DOM render the interface; React Router handles navigation; Vite
serves and builds the app; `react-icons` supplies technology marks; GSAP,
ScrollTrigger, and Lenis power the motion and scrolling effects. Oxlint checks
the source code.

## Getting started

Prerequisites: Node.js `^20.19.0` or `>=22.12.0` and npm.

```sh
npm ci
```

Before starting the server, copy `.env.example` to `.env` (`cp .env.example .env`
on macOS/Linux or `Copy-Item .env.example .env` in Windows PowerShell) and fill
in the values below.

Vite reads the file when it starts; restart the dev server after changing it.

```sh
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server. |
| `npm run lint` | Run Oxlint. |
| `npm run test:worker` | Test Worker validation and provider forwarding with mocked services. |
| `npm run build` | Create the production site in `dist/`. |
| `npm run preview` | Serve the production build locally after building. |
| `npm run sitemap` | Regenerate `public/sitemap.xml` from route and content data. |

There is no test script or test suite configured yet. The optional
`scripts/optimize-images.mjs` helper requires `sharp` to be installed separately
and rewrites WebP files in `public/` in place; review its settings before using
it.

## Project structure

```text
src/
  App.jsx                 Route definitions and lazy page imports
  main.jsx                React entry point and BrowserRouter
  components/             Shared layout, navigation, hero, footer, and UI
  context/                Shared Lenis scroll context
  config/                 Contact, Cloudinary, and footer configuration
  data/                   Site content and navigation data
  hooks/                  Form, page metadata, reveal, and scroll hooks
  lib/                    Central GSAP registration
  pages/                  Route-level pages and their styles
  utils/                  Route prefetching and resume upload
worker/                   Cloudflare Worker API and focused tests
public/                   Images, hero video, manifest, robots, and sitemap
scripts/                  Sitemap generation and optional image optimization
```

The design notes live in `Devlopments/design.md`. Vite and Oxlint settings are
in `vite.config.js` and `.oxlintrc.json`; Vercel routing and response headers
are in `vercel.json`.

## How the app is organized

`src/main.jsx` mounts `App` inside `BrowserRouter`. `src/App.jsx` maps URLs to
page components with `React.lazy`; `Layout` provides the shared navigation,
footer, scroll-to-top behavior, and one Lenis instance. Page components render
content from `src/data/` and shared elements from `src/components/`. Global
tokens and base styles are in `src/index.css`; page and component styles sit
beside their JSX files.

Services, projects, team members, career openings and benefits, and blog posts
are maintained in their matching modules in `src/data/`. Technologies,
navigation, testimonials, and contact perks also have dedicated data files.
Company identity and contact details are kept in `src/config/contact.js`, while
footer details and social links are in `src/config/footer.js`.

Route families include `/`, `/about`, `/services` and `/services/:slug`,
`/works` and `/works/:slug`, `/technology` and `/technology/:slug`, `/team` and
`/team/:slug`, `/blog` and `/blog/:slug`, `/careers` and `/careers/:slug` (with
`/careers/:slug/apply`), `/contact`, and the privacy, terms, and cookie pages.
Older route aliases are kept in `App.jsx` for backward compatibility.

GSAP and ScrollTrigger are registered once in `src/lib/gsap.js` and loaded by
the reveal hooks and hero as needed. `src/hooks/useLenis.js` creates the shared
smooth-scroll instance and disables it for reduced-motion preferences; reveal
animations and the hero video also respect reduced motion.

## Forms and environment configuration

The Contact and job application forms submit to the same-origin Cloudflare
Worker endpoint at `/api/submit`. The Worker verifies the Turnstile token with
Cloudflare before forwarding the validated fields to Web3Forms. The Web3Forms
recipient remains configured in its dashboard. Career applications upload a
PDF resume to Cloudinary first, then include its secure URL in the Web3Forms
submission. The site does not send an automatic thank-you email to applicants.

Copy `.env.example` to `.env` locally. The Turnstile site key is public and
belongs in the Vite environment; the Turnstile secret and existing Web3Forms
access key belong only in Cloudflare Worker secrets.

| Variable | Used for |
| --- | --- |
| `VITE_TURNSTILE_SITE_KEY` | Browser-rendered Turnstile widget. |
| `VITE_CLOUDINARY_CLOUD_NAME` | Career resume uploads. |
| `VITE_CLOUDINARY_UPLOAD_PRESET` | The unsigned Cloudinary resume upload preset. |

Configure these Worker secrets without committing their values:

```sh
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put WEB3FORMS_ACCESS_KEY
```

Use the existing Turnstile secret and Web3Forms access key for those prompts.
The Cloudinary preset should remain configured for unsigned resume uploads.
The existing `vercel.json` is preserved, but production form submissions now
require the site to be served by this Worker or to route `/api/*` to it.

For local form development, put `TURNSTILE_SECRET` and
`WEB3FORMS_ACCESS_KEY` in the ignored `.dev.vars` file, start the Worker with
`npm run build` once so Wrangler has a `dist/` directory, then run
`npx wrangler dev --port 8787` and `npm run dev` in separate terminals. Vite
proxies `/api/*` to the local Worker. The Turnstile widget must allow the local
hostname when using a production site key.

Deploy the built SPA and Worker with:

```sh
npm run build
npx wrangler deploy
```

The Wrangler configuration serves `dist/` as static assets, keeps React Router
SPA fallback behavior, and routes `/api/*` through the Worker.

## Common content changes

- **Add content:** edit the matching data module in `src/data/` (`projects.js`,
  `blog.js`, `services.js`, `team.js`, or `careers.js`). Keep the existing
  object shape and use a unique `id` or `slug`; detail routes and sitemap
  entries use those IDs.
- **Add a technology:** edit the `technologies` array in
  `src/data/technologies.js`, including its slug, name, category, and icon.
- **Update navigation:** edit `src/data/navigation.js`. Footer company and
  social links are configured in `src/config/footer.js`.
- **Replace an image:** add the optimized asset to `public/` and update the
  corresponding data entry or component to use its root-relative path, such as
  `/new-project.webp`. Keep useful `alt` text for content images.
- **Change form setup:** update local/deployment environment variables and the
  provider dashboards. Form submission logic is shared in
  `src/hooks/useFormSubmit.js`; resume uploads are handled in
  `src/utils/uploadResume.js`.

After changing content, run `npm run lint` and `npm run build`. Run
`npm run sitemap` when route-backed content changes so the public sitemap stays
in sync.
