# surge

An email reader that converts incoming messages into markdown, delivered to channels around. Powered with [Bolt for JavaScript](https://docs.slack.dev/tools/bolt-js/) on [Vercel](https://vercel.com/) and [Anthropic](https://www.anthropic.com/).

> [**https://surgem.ai/**](https://surgem.ai/)

<img src="./assets/icon.png" title="surge scans signals" alt="a satellite in orbit" width="400" height="400" />

## Getting started

Development with the [Slack CLI](https://docs.slack.dev/tools/slack-cli/) is encouraged but requires customization:

```sh
$ slack create surge -t zimeg/slacks -b surge
$ cd surge
$ npm install
$ npm run dev         # Local development
$ npm run build       # Build for production
```

### Configuring stages

Different apps use credentials that change and app manifests might not be the same.

Learn about different environments from the `.env.*.example` files and `manifest.*.json` files.

## Forwarding Markdown

Update the Slack manifest and reauthorize for `channels:read` and `groups:read`
(channel metadata and membership, not history). Invite Surge to the inbox and
its destinations. The workspace installer can add or remove up to 12 rules in
App Home. Workspace OAuth installs only for rules; not org installs or local
Socket Mode. A rule names an inbox, destination, exact From address and/or an
interest, and Suggest or Auto. The address is a filter, not authentication.

- Sender-only rules take precedence. Conflicting automatic destinations need
  review. Otherwise one extra call to the conversion model compares eligible
  interests against the subject and Markdown. If the subject exceeds 300 characters
  or Markdown exceeds 8,000, the model sees only a prefix and matches are
  suggestions only. No additional stamp. AI can be wrong; start with Suggest
  for sensitive inboxes.
- One automatic destination per message. Suggestions open a prefilled picker;
  Forward Markdown works without a match. Both upload a separate `.md`, never
  the original email, attachments or a link requiring inbox access. Removing
  the original does not recall the copy.
- Both Surge and the acting user (installer for Auto) must be members of both
  channels at delivery. No external/shared channels or private to public routes.
  Two info calls and two paginated membership checks per send; monitor Slack
  rate limits in busy inboxes. If these fail, use the inbox copy.
- Settings live in `installations.rules` (JSONB, cleared on installer change or
  installation deletion). Before upload, one zero-value `forwarded` stamp
  reserves the original file and destination in that workspace. The existing
  `user_id` records who clicked Send, or is null for unattended delivery.
  One partial unique index prevents duplicate copies; a second prevents
  unattended retries from choosing a different destination.
  Manual forwarding to a new destination is still allowed. Reservations follow stamp retention;
  deleting them allows repeats. A reservation is not proof of delivery. If an
  upload times out check Slack before manually sharing the file; Surge will not
  blindly replay it. This does not deduplicate the original conversion.

Before enabling an existing route, turn off any independent forwarder for the
same pair. In staging, try a synthetic email in Suggest, switch to Auto by
replacing the rule, then remove Surge from the destination and repeat with a
fresh email. Confirm the Markdown matches, only one copy arrives per destination
and the last email stays in the inbox.

## Project structure

### `server/app.js`

The Bolt application configured for Vercel serverless with multi-workspace OAuth.

### `server/api/slack/events.post.js`

HTTP event handler that receives Slack events via the Events API.

### `server/lib/database/index.js`

Database operations using Neon Postgres for installations and tracking usage stamps.

### `server/lib/logger.js`

Shared logger using `@slack/logger` with environment-aware log levels.

### `manifest.*.json`

The coded configurations and subtle settings of a Slack app per environment. Updates to these files are applied to an app installation when using the Slack CLI.

### `nitro.config.js`

Configuration for the Nitro server framework that powers the serverless runtime.
