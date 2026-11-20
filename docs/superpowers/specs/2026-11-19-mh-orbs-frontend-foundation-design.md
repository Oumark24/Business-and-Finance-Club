# MH Orbs Frontend Foundation — Design

## Intent

Turn the existing Supabase-backed MH Orbs portal into the canonical, maintainable application without rebuilding its backend or replacing its server-validated behavior. The public GitHub Pages root currently serves a temporary no-login fictional preview; that site stays unchanged while this work is built and reviewed in `feat/mh-orbs-frontend-foundation`.

## Goals

- Make the authenticated product the canonical root application in the feature branch, with one source for its pages and design system.
- Use Svelte 5 components and Vite with plain JavaScript and CSS, following the user's preferred stack.
- Preserve the existing Supabase auth, data, role-gating, RPC, and security behavior; do not change schema, migrations, database policies, RPCs, or the Firebase scaffold.
- Integrate Look Studio as a real authenticated-product appearance editor with local-only persistence.
- Preserve the existing standalone fictional preview as a separate static route and keep its no-network/no-backend guard.
- Improve mobile/desktop usability, accessibility, route refresh, icon consistency, build performance, and deployment packaging.

## Non-goals

- No production deployment, merge to `main`, or change to the existing public GitHub Pages experience during this task.
- No Supabase/database redesign, backend rewrite, live-money feature, real securities/price feed, fake account data, fake member roster, or fixture data in the actual app.
- No Cloudflare Pages/Netlify migration in this task; the current GitHub Pages host remains the build target.
- No Look Studio sync through Supabase, account creation, or changing the product's access policy.
- No frontend-only access hiding as a substitute for server-side authorization.
- No deletion of Firebase, preview, migrations, or other files without a separate dependency review.

## Confirmed constraints

- The authenticated portal controller in root `app.js` is 1,618 lines and depends on exact element IDs and `data-*` attributes. Its feature and auth logic is the existing behavior source of truth.
- The current root entry is an 18-line redirect; the complete compatible portal shell exists in the reviewed sibling Look Studio checkout. The preview remains isolated in `business-finance-public/`.
- Existing Supabase auth callbacks inspect `type` and tokens in the URL hash. The app router must not use the hash for page state.
- The current Pages URL is a project site at `/Business-and-Finance-Club/`; the site is publicly readable. Repository privacy and `noindex` do not make it private.
- The owner intends to be the only authenticated user during development. However, the existing `app.js` presents self-service student registration, and the project includes verified-email member provisioning; owner-only access is not established by the current frontend.
- Use the locally bundled DM Sans font as the default. The current default visual identity is dark/navy with a warm gold accent and restrained glass surfaces; extend, do not discard, that identity.
- The real product must not display “demo” or “sample” marketing language. The separate preview retains a visible fictional-data disclosure.

## Architecture decisions

### Frontend stack and boundaries

- **Svelte 5 + Vite + JavaScript + CSS.** Svelte owns reusable shell/page markup; Vite builds a static `dist/` artifact. The official [Svelte lifecycle documentation](https://svelte.dev/docs/svelte/lifecycle-hooks) states `onMount` runs after DOM mount; use it to dynamically import the existing root `app.js` only after all selector contracts are present.
- Keep the Supabase feature/auth controller as the behavior source of truth. Do not port data calls or rewrite feature logic into Svelte stores. A required bundler import adjustment may replace the CDN module specifier with the official npm package without changing Supabase calls.
- Use the official [Lucide Svelte package](https://lucide.dev/guide/packages/lucide-svelte) with direct imports for the icons used; do not import the full icon pack or mix icon families.
- Organize approximately 25–35 meaningful source files across shared shell components, eight product pages, Look Studio feature modules, and focused style sheets; avoid one all-in-one Svelte page.

### Routes and entrypoints

- The root entry renders the authenticated MH Orbs application in the feature branch. Preserve the current main-branch no-login preview until the owner reviews the feature branch; do not deploy this refactor in this task.
- Use `?page=<id>` for direct page selection and refresh, preserving other query parameters and the auth hash. Do not use hash routes, because Supabase auth uses the fragment.
- Preserve every DOM ID and `data-*` target required by `app.js`; add a contract test and browser smoke test.
- Keep `business-finance-public/` unchanged as the existing isolated fictional preview. Copy only its runtime files under `dist/business-finance-public/` so it remains reachable without exposing repository-only files in the Pages artifact.

### Look Studio 2.0

- Provide global style, color, mode, typography, icon appearance, radius, border, shadow, spacing/density, background art, and motion controls.
- Implement the exact 14-style catalog from the user brief: **Minimalism, Flat Design, Material Design, Fluent Design, Glassmorphism, Liquid Glass, Neumorphism, Claymorphism, Neo-Brutalism, Cyberpunk, Y2K / Retro-Futurism, Bento Grid, Aurora UI, and Isometric / Soft 3D**. Skeuomorphism is optional and can be deferred if it would compromise accessibility or clarity.
- Keep light, dark, and system mode independent of style. Preserve the current dark look as the product default unless the implementation reveals an accessibility defect.
- Support optional per-page overrides. A global change applies to pages without an override; reset-page removes one override, and reset-all returns the whole app to the default.
- Support custom primary/secondary/accent colors, locally available font choices, Lucide size/stroke options, background art/lighting, border/radius/shadow/spacing controls, and reduced/standard/expressive motion.
- Save, duplicate, apply, and delete named presets locally. Use a versioned storage key separate from the public preview. Validate loaded data; on malformed or unavailable storage, show a safe default and non-blocking message.
- Use CSS custom properties and shared tokens rather than per-theme stylesheet copies. Customization must not compromise text contrast or keyboard focus.

### Visual and interaction direction

- This is an **Operate** surface. Keep conventional navigation and controls; liquid glass contributes palette, surface treatment, density, and restrained background art, not a new navigation metaphor.
- The former authenticated shell's linked `styles.css` is a light transit-wayfinding palette that overrides older inline dark styling; the separate Look Studio already contains the liquid-glass system. The owner explicitly prefers Liquid Glass, so use Look Studio as the visual source rather than treating the transit theme as the target.
- Start from the existing Look Studio night/orbital/aurora default, retain local DM Sans and its day/dusk modes, editable palettes and abstract art, and drive those choices through shared CSS variables. Avoid remote imagery and fonts; backgrounds use recolorable CSS gradients/orbits rather than large unlicensed assets.
- Use a desktop side navigation and a five-item mobile bottom navigation with an accessible “More” path for secondary routes; retain the existing mobile drawer/focus behavior as the fallback for member/admin links.
- Use tabular numbers for financial values. Never optimistically mark a balance or transaction successful; server reconciliation remains authoritative.
- Provide visible focus, clear field labels/errors, semantically correct status messages, safe-area padding, reduced-motion and reduced-transparency support, and no horizontal scrolling for ordinary page content.

### Deployment and safety

- Configure Vite's `base` for `/Business-and-Finance-Club/`, following [Vite's static deployment guide](https://vite.dev/guide/static-deploy), output to `dist`, run tests and build in the existing GitHub Pages workflow, and upload only `dist`. Retain the workflow's `main`-only trigger; do not push or deploy this refactor during the task.
- Keep `noindex` as a discovery discouragement only. The current public URL is not access-controlled; only fictional local preview data may be exposed there.
- Do not expose the authenticated app publicly until server-side access restrictions explicitly enforce the owner's owner-only requirement and have been verified. Hiding sign-up in the UI, a private repo, an unlisted URL, or `noindex` is not authorization.
- Do not add service-role keys to client code. The existing Supabase publishable key remains browser-public; do not treat Vite `VITE_` variables as secrets.
- Do not claim that GitHub Pages enforces the current `_headers` CSP. Record the missing response-header capability as a deployment limitation; do not silently migrate hosts.
- The README documents the current Supabase Auth confirmation/recovery redirect on the former Netlify origin. Verify the live Auth settings and add the exact chosen production origin before a future host change; do not change Supabase configuration in this frontend task.

## Verification requirements

- Preserve and run the existing preview and legacy Functions test suites; add tests for the 14-style catalog, local storage validation, global/page overrides, custom color safety, preset operations, and query-route preservation of Supabase auth fragments.
- Build a static production artifact and verify its root, relative/project-base assets, and isolated preview subpath.
- Run browser checks at phone and desktop viewports for route selection/refresh, navigation, keyboard focus, overflow, Look Studio controls, and no fabricated account data.
- Do not test real sign-up, transactions, or admin changes. Do not run SQL integration tests against production; they require an approved disposable/local database.
- No public deployment claim until the owner reviews and approves the feature branch.

## Remaining decisions and release gates

- The owner has decided to remain the only authenticated user during development. The server-side mechanism for enforcing that policy remains a separate backend task and a release blocker; this frontend work does not change it.
- Whether and when to replace the current public no-login preview with the authenticated product remains undecided; the current preview stays public during this task.
- Whether the hosting provider should later move from GitHub Pages to Cloudflare Pages remains undecided; this task keeps GitHub Pages.
