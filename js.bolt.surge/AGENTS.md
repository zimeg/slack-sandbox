# AGENTS.md

Instructions for AI agents working on this project. Learnings and patterns for
the surge email app.

## Architecture

- **Vercel + Nitro**: Builds to a single `__fallback.func` serverless function. Internal routing is handled within Nitro — all routes live under `server/`.
- **`@vercel/slack-bolt`**: The `createHandler` calls `app.init()` internally. Do not call `app.init()` again or initialization will fail.
- **OAuth flow**: `authorize` function handles bot token lookup for incoming events. `InstallProvider` handles the install/callback flow. These are separate concerns and should not be mixed.
- **Preview deployments**: Disable Vercel Authentication or use `x-vercel-protection-bypass` query parameter for webhook URLs in staging manifests.

## Code Patterns

- **Block Kit**: Write each Slack payload inline where it is sent or built. Keep modal blocks, inputs, channel filters, options, defaults, buttons, and text objects explicit, even when repeated. Do not extract UI literals into constants or helper functions. Check all changed views and actions for this before review.
- **Listeners**: Register callbacks in the existing `actions`, `events`, and `views` indexes. Keep each list alphabetical by Slack action ID, event name, or view callback ID, not by handler name. Extract shared behavior such as routing and forwarding into `server/lib`, not UI fragments.
- **`jsconfig.json`**: The `types` array is an allowlist — if specified, only listed type packages are included. Use `skipLibCheck: true` for node_modules type issues.
- **Database**: Neon Postgres serverless driver (`@neondatabase/serverless`). Tables are created in the database plugin on startup. Local dev drops and recreates tables.
- **Manifests**: Per-environment files (`manifest.development.json`, `manifest.staging.json`, `manifest.production.json`). Staging uses `x-vercel-protection-bypass` params in request URLs.
- **Logging**: Use `@slack/logger` via shared `server/lib/logger.js` for server-side code. In Bolt listener callbacks, use the `logger` argument provided to the handler.

## Commands

```sh
npm install          # install dependencies
npm run dev          # run the nitro dev server
npm run build        # build with nitro
npm test             # lint + run tests
npm run lint         # check with Biome
npm run lint:fix     # fix linting issues
```
