# Architecture for Kiro Crew

A [Kiro Crew](https://github.com/kirodotdev/KiroCrew) app that brings zoom-in-architecture into the Crew dashboard:

- **Architecture page**: the repositories you have mapped, newest first. Per map: the commit it was built from, its counts, its features, its landscape with the parts of each app, and the zoomable map itself, framed from the viewer (or opened in a tab of its own). When the viewer is not running, the page lists the stored maps and can start it.
- **`zoom-architect` agent** with the **`zoom-architecture` skill**: maps a repository from Crew chat by following the repository's own [map-repo skill](../../skills/map-repo/SKILL.md), read from the checkout each time rather than copied, and answers architecture questions from a published map with `file:line` evidence. **Ask the architect** on a map opens a drafted chat about it; **Map a repository** opens one for a new map.

## How it fits together

```
dashboard page ──/apps/zoom-architecture/api/*──▶ gateway proxy (signs HMAC)
      │                                               │
      │ iframe ?model=<name>                          ▼
      │                               backend/server.py (stdlib, gateway's Python)
      ▼                                    │ GET /models/index.json, /models/<name>.json
 viewer service (spike/, Vite) ◀───────────┤
                                           └─ or, when no viewer answers, the stored
                                              copies: <checkout>/spike/public/models/
```

The backend never reads a mapped project; it reads only what zoom-in-architecture already serves. It rejects any `/api` request without a valid gateway proxy signature (`X-KiroCrew-Proxy`); only `/health` is unsigned.

| Route | What it does |
|---|---|
| `GET /api/config`, `PUT /api/config` | The two settings below. A write must be `application/json`. |
| `GET /api/maps` | Mapped repositories (the viewer's imports; samples left out), and whether they came from the viewer or the store. |
| `GET /api/maps/<name>` | One map's summary. A name follows the viewer's own rule (letters, digits, `.`, `-`, `_`, not only dots), so it can never be a path. |
| `GET /api/viewer`, `POST /api/viewer/start` | Whether the viewer answers; start it in the background. |

## Settings

Both live in `data/config.json` inside the installed app, which survives app updates. Neither has a default: set them in the page's Settings.

- **Viewer URL**: where the viewer runs, such as `http://localhost:5181`. Any free port works; 5180 (the `npm run dev` default) is often taken.
- **Checkout**: the zoom-in-architecture folder (the one holding `spike/`). It lists the stored maps while the viewer is down, lets the page start the viewer, and tells the architect where `zoom.mjs` and the map-repo skill are.

**Start viewer** runs what `npm run dev` runs (the sample extract, then Vite), on the viewer URL's port, only for an `http://localhost:<port>` or `http://127.0.0.1:<port>` URL with the checkout set and `npm install` done in `spike/`. The viewer is tied to the app's backend: it stops when the backend stops, however it stops. Vite runs one dev server per checkout, so when a viewer from the same checkout already runs on another port, the start fails and the page shows Vite's message: point the viewer URL at that one instead. The dashboard can frame only a viewer on this machine (its CSP admits loopback origins); a viewer elsewhere opens in its own tab.

## Install

1. In the checkout, `cd spike && npm install`.
2. Trust the app's code: its name in both `agent.apps_trusted` and `agent.apps_trusted_local`
   (see `INSTALL.md`, step 2). The backend is executable code; without both, the install
   reports `app_execution_denied` or "execution trust predates repository binding".
3. Build the page bundle, then install and enable the app:

   ```bash
   cd apps/kiro-crew/ui && npm ci && npm run build && cd ..
   kirocrew app install "$PWD"
   kirocrew app enable zoom-architecture
   ```

   On Windows the CLI records the enable for the next gateway start; restart the gateway, or enable it from the dashboard's Library.
4. Open **Architecture** in the sidebar and fill in Settings.

The architect needs a Kiro Crew agent runtime (`kiro-cli`) on the gateway's PATH, like every Crew agent. After changing the page, rebuild `ui/dist` and use the app's **Update** action in the App Store, or reinstall it.

## Tests

```bash
python -m unittest discover apps/kiro-crew/tests
```

`tests/test_backend.py` starts the real backend process the way the gateway does (an installed-app layout, `PORT` and `KIROCREW_PROXY_SECRET` in its environment) and drives it with signed requests: the signature checks, settings, listing from the store and from a stand-in viewer, path-traversal names, and the start refusals. `LiveViewerTest` starts this checkout's real viewer through the backend, so it needs `npm install` in `spike/`, and proves the viewer stops when the backend is killed.
