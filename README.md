# MH Orbs standalone guest preview

This folder is a self-contained, static preview of the Business & Finance Club portal. It uses fictional Student/Admin views and browser-local sample interactions; it does not authenticate, connect to Supabase, or change real club records or permissions. The repository root app, its authentication flow, and its backend are unchanged by this preview.

Serve this directory with any static HTTP server, for example:

```sh
cd business-finance-public
python3 -m http.server 4080
```

Then open `http://localhost:4080/`. The preview has no build step or runtime package dependencies. To run its behavior tests from this directory:

```sh
npm test
```

The GitHub Pages root temporarily redirects here while member sign-in is paused. The preview loads only its own local assets and fictional data; it does not load the authenticated root app. To restore the login page later, update the repository-root `index.html`; the underlying sign-in and backend code remain unchanged.
