# MH Orbs standalone guest preview

This folder is a self-contained, static preview of the Business & Finance Club portal. It opens in a fictional Student view and offers a Student/Admin selector. Interactions use browser-local sample data; the preview does not show a login wall, initialize a Supabase client, or change real club records, accounts, or permissions. The repository-root Pages entry directs visitors here, while the authenticated app and backend configuration remain preserved separately in the repository.

Serve this directory with any static HTTP server, for example:

```sh
cd business-finance-public
python3 -m http.server 4080
```

Then open `http://localhost:4080/`. The preview has no build step or runtime package dependencies. To run its behavior tests from this directory:

```sh
npm test
```

The GitHub Pages root redirects here while the mock demo is the active testing experience. The preview loads only its own relative assets and fictional data; it does not load the authenticated app or Supabase client. To choose a different Pages entry later, update the repository-root `index.html`; the sign-in and backend source files remain available for future work.
