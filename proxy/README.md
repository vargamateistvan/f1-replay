# f1-replay — OpenF1 Proxy (Cloudflare Worker)

A Cloudflare Worker that proxies the [OpenF1 REST API](https://openf1.org/) and caches JSON responses in **Cloudflare KV**, eliminating browser-side rate-limit pressure (3 req/s, 30 req/min) and making historical sessions load instantly for every user.

## Browser origins

Browser requests are allowed from `https://f1replay.app` and HTTP or HTTPS
`localhost` and `127.0.0.1` origins on any port. Other `Origin` headers are
rejected with 403. Responses vary by origin, including when served from cache.
Requests without an `Origin` still work for the cache warmer and the
secret-protected GitHub backup trigger.

This is a browser restriction, not authentication: non-browser clients can
omit or forge an `Origin` header. Use separate authentication or Cloudflare
security rules if access must be restricted against direct requests.

## Shared live MQTT history (opt-in, disabled by default)

`src/worker.ts` exports the existing proxy and `LiveHistoryCollector`, a single
globally named, SQLite-backed Durable Object. The existing minute cron uses the
discovery calendar to start it **without any viewers**. It subscribes to exactly:

```
v1/laps v1/pit v1/stints v1/race_control v1/team_radio
v1/overtakes v1/weather v1/position v1/intervals
```

There are no wildcard, GPS/location or `car_data` subscriptions. Only JSON
objects for configured session keys are accepted; updates to an existing
`_key` are preserved as separate events, not overwritten. Radio records contain
URLs; audio is not downloaded or stored.

### Setup and REST authentication boundary

1. Confirm upstream redistribution rights and live MQTT access for the account.
2. From `proxy/`, install with `yarn install --frozen-lockfile`. Deploying applies
   the `live-history-v1` SQLite Durable Object migration in `wrangler.toml`.
   Keep that migration and binding on later deployments; there is no new D1
   migration for history.
3. Store renewable credentials **only as Worker secrets**:

   ```bash
   yarn wrangler secret put OPENF1_USERNAME
   yarn wrangler secret put OPENF1_PASSWORD
   ```

4. The existing `NOTIFICATIONS` database must have its discovery migrations
   applied, and `PUSH_DISCOVERY_ENABLED` and `PUSH_PREFERENCES_ENABLED` must remain
   enabled so the minute cron refreshes `push_alert_state.calendar`. No separate
   calendar polling is added. A missing, invalid or >15-minute-old calendar
   fails discovery rather than inventing session coverage.
5. Set `LIVE_HISTORY_ENABLED = "true"` and deploy. Disabled deployments make no
   collector/OAuth requests and return **404** from `/live-history`. Missing
   credentials or binding while enabled return **503**. To stop collection,
   set the flag back to `"false"` and redeploy; the next alarm closes the
   connection, while stored history still expires.
6. Observe a real live session before relying on this feature. Credentials were
   not available during implementation; authenticated upstream collection has
   **not** been production-verified.

### GitHub Actions backup trigger

The `live-history-backup.yml` workflow requests collector discovery every five
minutes and can also be run manually. It supplements, rather than replaces,
the Worker's minute cron; the Worker remains responsible for MQTT and storage.
GitHub schedules can be delayed, so neither the backup nor this best-effort
collector guarantees capturing every event from the session start.

To enable the backup, create a separate strong random `LIVE_HISTORY_TRIGGER_SECRET`
as both a Worker secret (`yarn wrangler secret put LIVE_HISTORY_TRIGGER_SECRET`)
and a GitHub Actions repository secret of the same name. The existing live-history
flag, OAuth credentials and discovery prerequisites above are still required.
Deploy the Worker and add the workflow to the default branch. The workflow fails
if the secret, configuration or calendar is unavailable. It reuses a fresh
calendar and asks the existing discovery process to refresh a stale one; that
refresh can still fail if OpenF1 access is unavailable.

The authenticated POST `/live-history/trigger` accepts only the secret in the
`X-Live-History-Secret` header and cannot configure arbitrary sessions. A
successful trigger means discovery was accepted, **not** that MQTT connected or
that coverage is complete. Consult Worker logs and the incomplete-history
warning for coverage issues. The workflow does not use or change the finished
session warmer and never requests GPS or car telemetry.

The collector posts username/password to `https://api.openf1.org/token` and uses
the access token as the MQTT password. Tokens stay in memory, are renewed before
expiry and after reconnect, and are never returned by the API, stored in the
history, or logged. Redirects are rejected. MQTT.js handles the protocol over
`cloudflare:sockets` TLS to `mqtt.openf1.org:8883`; WSS is not used.

**This does not change REST authentication.** Existing `/v1/*` proxy requests,
calendar discovery, push discovery and cache warming continue using the
pre-existing optional `OPENF1_API_KEY` bearer secret. Collector OAuth tokens are
not shared with those paths or with browsers. `/live-history` contains neither
drivers nor session/meeting metadata, and does not backfill REST responses.
If live REST drivers/positions are 401/403, frontend replay access gates can
still block replay even while history is being collected successfully.
Provision/maintain existing REST access separately; this feature alone is not
a replacement for that access.

### HTTP contract

`GET /live-history?session_key=12345&after=0` (at the Worker origin, not `/v1`):

```json
{
  "events": [
    { "sequence": 1, "topic": "v1/laps", "payload": { "session_key": 12345 } }
  ],
  "nextCursor": 1,
  "incomplete": true,
  "hasMore": false
}
```

- `after` defaults to `0`; explicitly passing `after=0` is supported. Keys must
  be positive safe integers; cursors must be nonnegative safe integers.
  Malformed or repeated key/cursor parameters return **400**.
- Every accepted, durably flushed event gets its **own** increasing sequence
  within its session, starting at 1. This is collector arrival order, **not**
  source timestamps or OpenF1 `_id`; `_id` and `_key` remain in the payload.
  Retransmissions may be duplicated. Sequences survive restarts and capacity
  eviction; they are never reused while the session is retained.
- Results are ascending and strictly after the cursor, at most **200 events**
  and approximately **256 KB** per page. `nextCursor` is the last returned
  sequence (or the input cursor for an empty page). `hasMore` describes the
  currently committed log; drain pages before polling again. An empty caught-up
  page is successful and keeps its cursor. A cursor beyond the committed tail
  returns **409**, never a false empty/full-coverage response.
- Disabled is **404**. Enabled but unconfigured, unknown/uncollected sessions,
  storage errors or not-yet-established subscriptions are **503**. An expired
  session can return **410** until cleanup deletes its metadata, then **503**.
  Unsupported methods return **405**. No successful empty response is used to
  represent unavailable coverage.
- Responses and errors use the browser origin policy above and
  `Cache-Control: no-store`; `OPTIONS` is supported when enabled. No OAuth or
  device credential is required to read. Traffic is public: restrict/rate-limit
  at Cloudflare if necessary to protect the shared free-plan request/read quota.

### Coverage, bounds and retention

**Clients must show an explicit irrecoverable-gap warning whenever
`incomplete` is true. It is conservatively always true in this implementation.**
The broker offers no replay/contiguous per-topic acknowledgement proving a
complete log. QoS 0 cannot guarantee delivery, even without a detected
disconnect. Late startup, deploys/eviction/restarts, disconnects, token rotation,
upstream outages, rejected payloads, capacity drops and messages received before
a crash but not flushed are unrecoverable here. A later successful reconnect
or empty page never clears the warning. No REST backfill is claimed, and data
before the first collector subscription is not reconstructed.

Collection starts up to five minutes before the scheduled start, stops thirty
minutes after the scheduled end, and automatically retries with exponential
10-second-to-five-minute backoff (honoring longer OAuth `Retry-After`).
A 30-second connection/subscription deadline also recovers stalled handshakes.
The alarm, not incoming HTTP traffic, drives renewal, reconnect and cleanup.
Calendar updates can extend session end times or stop cancelled sessions.

- Flush every **10 seconds** into ~100 KB SQLite JSON batches, with atomic batch
  and per-session cursor updates; reads do not force writes. Visibility lags up
  to the flush interval. Pending memory is capped at **1 MB** and individual
  MQTT payloads at **32 KB**; overflow/malformed/wrong-session packets are
  discarded, never allowed to grow memory indefinitely.
- At most **12 retained sessions**, each with **32 MB** of JSON batches.
  Capacity pressure removes oldest whole batches without renumbering surviving
  events. A reader starting before an evicted range still receives available
  rows with `incomplete: true`; the cursor can jump. Additional sessions beyond
  the limit fail configuration until expiry frees space.
- Data expires **six hours after the calendar session end**, not six hours
  after each message or last reader. Scheduled alarms delete expired batches
  and metadata even without users or subsequent crons; connections close once
  nothing needs collection. Reads reject expired data even if cleanup has been
  delayed. Disabled deployments retain the same cleanup behavior. Platform
  outages/quota exhaustion can delay physical deletion until alarms recover.

SQLite Durable Objects are available on Workers Free. One shared connection
avoids per-user MQTT sessions, ten-second batches avoid a write per event, and
the JSON ceiling is below the free 1 GB SQLite storage allocation (plus SQLite
overhead). Active non-hibernating TCP connections do accrue Durable Object
duration, including idle time during a session. Alarms, requests, indexed-row
writes and public pagination reads consume free allocations; they are **not**
unlimited and free-plan exhaustion can interrupt collection. Check the current
[Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
and [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).
This is bounded best-effort shared history, not a guaranteed archival service.

### Validation

From the repository root:

```bash
node_modules/.bin/vitest run --config proxy/vitest.config.ts proxy/tests/liveHistory-runtime.test.ts proxy/tests/liveHistory.test.ts
cd proxy
yarn type-check
yarn wrangler deploy --dry-run
```

Runtime tests use real workerd SQLite/Durable Objects, the TLS-stream adapter
and MQTT.js framing with an in-process fixture broker and mocked OAuth endpoint.
They cover subscriptions, collection, pagination, durable restart, reconnect,
renewal/backoff, eviction and cleanup. They do **not** verify the remote
broker/account, production alarm timing, Cloudflare quotas, or upstream delivery
completeness. `skipLibCheck` is used because MQTT.js's Node/browser declarations
overlap the Worker globals; application sources remain strictly type-checked.

## Device notifications

The Worker supports encrypted test pushes and implements opt-in automatic
reminders, confirmed starts and results. The checked-in `wrangler.toml` enables
automatic alerts and binds the required queues; create the queues and apply the
migrations before deploying. Existing subscriptions do not opt in automatically.
Automatic notification titles include the year, race weekend and session, for
example `2026 Qatar Grand Prix Qualifying results`.

The frontend manifest allows Home Screen installation. The root service worker
handles only push and notification clicks; it does not intercept requests,
cache bundles, or force updates.

### Provisioning

The checked-in configuration already binds the existing D1 database and test
push keys. Do not recreate the database or rotate keys if test pushes work.
For a new installation, provision D1 and a VAPID key pair in the intended
Cloudflare account:

```bash
cd proxy
yarn install --frozen-lockfile
yarn wrangler d1 create f1-replay-notifications
yarn push:keys
```

1. Configure the `NOTIFICATIONS` D1 binding in `wrangler.toml`, using the actual
   database ID. Keep `PUSH_ENABLED = "false"` until provisioning is complete.
2. Set `VAPID_PUBLIC_KEY` and a valid `VAPID_SUBJECT` contact (`mailto:` or HTTPS)
   under `[vars]`. Store only the private key as a secret:
   `yarn wrangler secret put VAPID_PRIVATE_KEY`. Never commit generated private keys.
3. Configure `PUSH_ORIGINS` as a comma-separated exact origin allowlist.
   The default is `https://f1replay.app`; local development origins are also
   allowed. This setting cannot expand the browser origin policy above.
4. Apply the schema: `yarn push:migrate` (remote), or
   `yarn wrangler d1 migrations apply NOTIFICATIONS --local` for local tests.
5. Configure the daily cron for 180-day inactive subscription retention and
   registration-counter cleanup.
6. Deploy the backend before enabling frontend tests. Change
   `PUSH_ENABLED = "true"` only after the database, schema, keys, origins and
   cleanup trigger are configured, then redeploy.

The Deploy Proxy workflow type-checks, runs D1-backed integration tests and
applies pending notification migrations before every deployment, including
push-triggered deployments. A migration failure stops deployment.

### Enabling automatic alerts

1. Check Cloudflare Queues availability and pricing for the intended account.
   The one-minute cron adds roughly 43,200 scheduled invocations per 30 days;
   Queue operations and D1 reads/writes scale with enabled devices. Review
   current Cloudflare limits and charges before enabling.
2. From `proxy/`, run `yarn push:migrate` to apply **all** pending migrations,
   including `0002_push_preferences.sql` and `0003_push_outbox.sql`, before
   deploying the configuration with `PUSH_PREFERENCES_ENABLED = "true"`.
3. Create both queues with a 24-hour retention period:

   ```bash
   yarn wrangler queues create f1-replay-push --message-retention-period-secs 86400
   yarn wrangler queues create f1-replay-push-dead --message-retention-period-secs 86400
   ```

   This works within the Workers Free plan's 24-hour retention limit; Wrangler 3
   otherwise sends a four-day default, which may be rejected on that plan.
   The producer and consumer bindings are already configured in `wrangler.toml`.
   The second queue stores queue-message failures after the configured retries;
   failed provider deliveries are stored in D1 as `failed` until retention
   cleanup, not placed on the dead-letter queue.
4. Configure server-side OpenF1 access if required:
   `yarn wrangler secret put OPENF1_API_KEY`. Live OpenF1 access may require a
   paid credential. Unauthorized or unavailable data is not treated as an
   event; alerts can be missed while data or the schedule is unavailable.
5. After creating the queues and applying migrations, deploy the Worker.
   The one-minute cron refreshes the schedule and wakes the queue.
   Users must explicitly choose each alert type on each device.
6. Observe Worker logs and the dead-letter queue; test on an installed iPhone
   through a controlled session before wider rollout. Do not log endpoints,
   keys, credentials, or provider response bodies.

For an incident, set `PUSH_DISCOVERY_ENABLED = "false"` to stop creating new
events, or `PUSH_DELIVERY_ENABLED = "false"` to stop sending. Keep
`PUSH_PREFERENCES_ENABLED = "true"` after migrating so unsubscribe and cleanup
continue to remove stored preferences and pending deliveries. Re-enable only
after checking the cause; expired events are skipped, not replayed.

Discovery fetches the current calendar directly, up to eight OpenF1 requests
per locked cron run, and honors upstream `Retry-After`. This budget is separate
from normal proxy traffic; monitor account-wide OpenF1 limits. Event fan-out
uses D1 cursor checkpoints, and delivery uses D1 leases and unique event/device
keys. Queue messages are wake-ups; the D1 outbox survives an enqueue failure.
Providers can accept a push immediately before a crash, so retries are
at-least-once, not exactly-once. A notification tag reduces visible duplicates.
Fan-out processes 100 devices and each queue invocation sends at most eight;
queue throughput, Workers limits and provider latency constrain capacity.

Reminders expire two minutes after the ten-minute threshold. Starts expire
after five minutes and require an explicit initial start message; qualifying
requires a Q1 phase tag. Results require a chequered flag (Q3 for qualifying)
and a classification covering the reported driver list; incomplete source
data, early ends, missing phase tags or a stale calendar may suppress alerts.
These checks do not prove the driver list itself is complete. Preferences
updated after an event cause that event to be skipped for that device.

The frontend defaults to `https://proxy.f1replay.app`. Set `VITE_PUSH_API_BASE`
(a Worker origin without `/v1`) for local or alternative deployments. The Pages
workflow accepts this through the repository variable of the same name.
For local development use `http://localhost:8787`; ensure Wrangler supplies
`CF-Connecting-IP`, which registration requires for throttling.

### API and ownership

| Route | Behavior |
| --- | --- |
| `GET /notifications/config` | Enabled state, public VAPID key and automatic alert availability |
| `POST /notifications/subscriptions` | Register/refresh this device's browser subscription |
| `GET /notifications/subscription` | Reconcile subscription state and refresh last-seen timestamp |
| `DELETE /notifications/subscription` | Delete this device's subscription, including while sending is disabled |
| `POST /notifications/test` | Send a test, at most once per minute per device |
| `GET/PATCH /notifications/preferences` | Read or replace device-owned alert preferences when enabled |

All routes require an allowed `Origin`; management routes also require a
high-entropy device bearer credential. The browser generates and persists it
**before** registration, and D1 stores only its hash. Retrying registration
cannot transfer an existing endpoint to another credential. A changed browser
endpoint replaces the same device's previous endpoint.

Device credentials, permission and subscription material are separate from
portable settings and never exported. If local storage is lost while the
browser subscription remains, disable it locally and enable again rather than
trying to take ownership of an endpoint without its credential.

Responses are `no-store` with notification-specific methods and headers; the
browser origin policy applies across the proxy. Registration is limited to 10 attempts per
minute per secret-salted network-address hash. Expired buckets are deleted by
daily cleanup. Tests are atomically limited per device, with no automatic
retry. Provider `404`/`410` removes the subscription; other provider/network
failures surface explicitly. Outbound push destinations are restricted to
supported Apple, Google, Mozilla and Microsoft HTTPS hosts; redirects are
handled manually and rejected without following them. Provider response bodies,
endpoint URLs and device keys are not logged.
Test preparation and provider connection failures are reported separately.
Worker logs include only a failure stage and a sanitized error type, never raw
exception messages. For `prepare_test`, verify that the VAPID public and private
keys are the same pair and that only the private value was stored in the secret.
For `send_test`, check Worker outbound connectivity to the device's push provider.

The maintained `@block65/webcrypto-web-push` v2 dependency uses `aes128gcm`
encryption and RFC 8292 VAPID authorization required by Apple. Rotating VAPID
keys requires existing devices to disable and re-enable their subscriptions;
do not casually replace the private key.

### Verification and rollback

```bash
# From the repository root, after installing both root and proxy dependencies:
yarn --cwd proxy type-check
yarn vitest run --config proxy/vitest.config.ts
```

Then verify on a real iPhone/iPad with iOS/iPadOS 16.4+:

1. Add the site to the Home Screen and launch it from its icon.
2. Open Settings -> Alerts -> Device notifications and explicitly enable.
3. Send a test; verify delivery while the app is closed, including Lock Screen.
4. Tap it and verify the Home page opens in the installed app.
5. Disable notifications and confirm the server record is removed. Partial
   deletion failures must remain retryable.

An accepted push request is **not** proof that a device displayed it; OS
settings and delivery delays apply. Real-device validation is still required.
To pause delivery, set `PUSH_ENABLED = "false"` and redeploy. Keep the D1 binding
and cleanup cron so existing users can still delete subscriptions and stale
records are removed. A missing required binding/key with sending enabled
produces an explicit 503 rather than silently pretending to be configured.

## How it works

```
Browser (f1-replay SPA)
    │  GET /v1/location?session_key=…
    ▼
Cloudflare Worker  (this project, runs at the edge nearest the user)
    │  KV HIT  → return cached JSON, ~1–5 ms
    │  KV MISS → fetch from api.openf1.org, store in KV, return
    ▼
Cloudflare KV  (globally replicated, shared across all users)
    │  (on MISS only)
    ▼
api.openf1.org
```

### Cache TTL strategy

| Bucket | Endpoints | TTL |
|--------|-----------|-----|
| Static metadata | `meetings`, `sessions`, `drivers`, `starting_grid` | 90 days in KV; 30-day browser cache |
| `latest` aliases | any request with `meeting_key=latest` / `session_key=latest` | 5 min |
| Session results & standings snapshots | `session_result`, `championship_drivers`, `championship_teams` with a numeric `session_key` | **Forever** in KV (no expiry); 1-day edge/browser cache so corrections propagate |
| Other championship queries | `championship_drivers`, `championship_teams` without a concrete `session_key` | 60 s TTL |
| Historical date-window | `location`, `car_data` where `date<` is in the past | 90 days in KV; 30-day browser cache |
| Live date-window | `location`, `car_data` where `date<` is recent | 5 s |
| Live fast feeds | `position`, `intervals`, `laps` | 20 s |
| Live slow feeds | `weather`, `race_control`, `team_radio`, `pit`, `stints`, `overtakes` | 60 s |

Empty `[]` responses are **never cached** — live data may not exist yet.

Historical KV entries expire after 90 days so old race weekends don't accumulate in storage; an expired entry is transparently re-fetched from OpenF1 on the next request. `session_result` and per-session `championship_*` snapshots are the exception: the Standings page requests them for every round of a season, so they are kept forever to avoid a 429 burst whenever an old season is opened. They are small (≈20 rows per session).

Entries written before the 90-day TTL was introduced have no expiration. Backfill them once (values are preserved, only the expiry is added; `session_result` / `championship_*` keys are skipped):

```bash
cd proxy
export CLOUDFLARE_API_TOKEN=...   # needs "Workers KV Storage: Edit"
export CLOUDFLARE_ACCOUNT_ID=...
yarn kv:expire-legacy             # dry run — lists keys without an expiration
yarn kv:expire-legacy --apply     # re-writes them with a 90-day TTL
```

### Cache warming

The Worker's one-minute cron begins warming a session after its scheduled
`date_end` plus the 30-minute live buffer. It uses the calendar maintained by
push discovery and the same canonical URLs as the GitHub warmer: session
feeds, 2-minute location chunks and 5-minute all-driver car-data chunks.
Progress and a lease are stored in D1, so a failed run retries its current URL
and overlapping cron runs do not duplicate work. Each invocation makes at most
eight requests, spaced 600 ms apart, and respects a 429 `Retry-After`. Data
becomes available incrementally; a full session takes multiple minutes and
OpenF1 limits, other traffic and upstream availability can delay it.

This fast path requires `CACHE_WARM_ENABLED = "true"`, `WARM_SECRET`, the D1
binding and enabled push discovery with a calendar less than 15 minutes old.
It only selects sessions ending within the last six hours. If discovery is
disabled or the calendar or credentials are unavailable, the Worker logs an
error and cannot warm; the GitHub workflow remains the fallback. Empty or 404
responses are not cached and are retried by later workflow runs.

The GitHub workflow `.github/workflows/warm-cache.yml` runs hourly on race-weekend days (Thu–Sun UTC, plus an early-Monday catch-up) and once a day on Tuesday/Wednesday, detects sessions that ended 40 min – 52 h ago, and replays the same URLs through the proxy (`scripts/warm-proxy-cache.mjs`). It also refreshes mutable data after initial warming. Rate limits apply across the fast warmer, push discovery, the workflow and real user requests; their separate budgets do not coordinate.

Every run also **backfills season results**: it lists each season's sessions (2023 → now) through the proxy and requests `session_result` for every finished Race, Sprint and main Qualifying, plus `championship_drivers` / `championship_teams` for every Race and Sprint — exactly what the Standings page (wins/podiums, points progression, teammate head-to-heads) fetches. Results are cached forever, so only missing ones reach OpenF1; a fully-warmed run takes under a second. Tune with `RESULTS_BACKFILL=0` (disable) or `RESULTS_BACKFILL_FROM_YEAR`.

Freshly-finished sessions' mutable data — `session_result`, `championship_*`, `starting_grid`, `laps`, `pit`, `stints`, `race_control`, `team_radio`, `overtakes`, `drivers` — is warmed with `X-Warm-Refresh: 1` on every run inside the lookback window (52 h in the workflow), so a provisional classification, a late stewards' penalty or late-published data replaces the cached copy. The Worker compares the refetched body with the KV copy and only rewrites KV when the data changed, reporting `X-Warm-Updated: 1` (changed) or `0` (unchanged); the run summary counts both.

Run logs are grouped into collapsible sections (configuration, session discovery with why each nearby session was or wasn't picked, one section per warmed session and per backfilled season). Each request logs its cache state, HTTP status, size, latency and refresh outcome. Changed entries are raised as `notice` annotations and failures as `warning` annotations, and both are listed in the job summary. Disable the per-request lines with the `log_requests` workflow input (`WARM_LOG_REQUESTS=0`).

Two request headers enhance warm runs when the `WARM_SECRET` Worker secret is set:

| Header | Effect |
|--------|--------|
| `X-Warm-Secret: <secret>` | Response is cached as historical (**90 days** in KV), even for endpoints whose URL alone can't prove they're historical (`laps`, `position`, `intervals`, `weather`, …) |
| `X-Warm-Refresh: 1` | Bypasses the cache read and re-fetches from OpenF1 — used to keep the long-cached `meetings`/`sessions` lists current mid-season, and to re-fetch a recently-finished session's results and other mutable data. KV is only rewritten when the body changed (`X-Warm-Updated: 1\|0` in the response) |

Setup:

```bash
# 1 — create the shared secret on the Worker
cd proxy
wrangler secret put WARM_SECRET     # paste a long random string

# 2 — add the same value as a GitHub Actions secret named WARM_SECRET
```

Without `WARM_SECRET` the workflow still warms location/car_data windows and static endpoints (they cache as historical on their own); the live-feed endpoints just keep their short TTLs and session lists aren't refreshed.

You can also warm a specific session manually:

```bash
# via GitHub → Actions → "Warm Proxy Cache" → Run workflow → session_key
# or locally:
PROXY_BASE=https://proxy.f1replay.app/v1 SESSION_KEY=11353 \
  node scripts/warm-proxy-cache.mjs
```

---

## One-time setup

### 1 — Install Wrangler

```bash
npm install -g wrangler   # or: yarn global add wrangler
wrangler login            # opens browser → Cloudflare OAuth
```

### 2 — Create the KV namespace

```bash
cd proxy

# Production namespace
wrangler kv namespace create CACHE
# → 📦 Created namespace "f1-replay-proxy-CACHE"
# → id = "abc123…"  ← copy this

# Preview namespace (used by `wrangler dev`)
wrangler kv namespace create CACHE --preview
# → preview_id = "def456…"  ← copy this
```

Open [`wrangler.toml`](./wrangler.toml) and replace the placeholder IDs:

```toml
[[kv_namespaces]]
binding = "CACHE"
id = "abc123…"          # ← production id
preview_id = "def456…"  # ← preview id
```

### 3 — (Optional) Set your OpenF1 API key

Only needed if you have a paid OpenF1 tier:

```bash
wrangler secret put OPENF1_API_KEY
# Paste your token when prompted
```

### 4 — Deploy

```bash
yarn install
yarn deploy
# → Deployed to https://f1-replay-proxy.<your-subdomain>.workers.dev
```

### 5 — Point the SPA at the proxy

In the main app's `.env.local`:

```env
VITE_OPENF1_API_BASE=https://f1-replay-proxy.<your-subdomain>.workers.dev/v1
```

That's the **only** change needed in the app — `src/api/client.ts` already reads `VITE_OPENF1_API_BASE` and falls back to the public API when unset.

For the GitHub Pages deployment add `VITE_OPENF1_API_BASE` as a secret in the repo settings and pass it in the build step of `.github/workflows/deploy.yml`:

```yaml
- name: Build
  env:
    VITE_APP_VERSION: ${{ github.sha }}
    VITE_OPENF1_API_BASE: ${{ secrets.VITE_OPENF1_API_BASE }}
  run: yarn build
```

---

## Local development

```bash
cd proxy
yarn install
yarn dev          # wrangler dev → http://localhost:8787
```

Then in the app's `.env.local`:

```env
VITE_OPENF1_API_BASE=http://localhost:8787/v1
```

`wrangler dev` uses the `preview_id` KV namespace for local reads/writes so you don't pollute production cache during development.

---

## Automated deployment (GitHub Actions)

The workflow at `.github/workflows/deploy-proxy.yml` automatically deploys the worker whenever files under `proxy/` change on `main`.

Add two secrets to the GitHub repository (**Settings → Secrets → Actions**):

| Secret | Where to get it |
|--------|----------------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → right sidebar of any Workers page |

---

## Inspecting cache behaviour

Every response includes an `X-Cache: HIT \| MISS` header — visible in DevTools → Network tab.

To purge specific keys (e.g. after an OpenF1 data correction):

```bash
# List keys
wrangler kv key list --namespace-id=<your-id>

# Delete one key
wrangler kv key delete "openf1:/location?session_key=9158&…" --namespace-id=<your-id>

# Nuke everything (careful — cold cache until warm again)
wrangler kv key list --namespace-id=<your-id> | \
  jq -r '.[].name' | \
  xargs -I{} wrangler kv key delete "{}" --namespace-id=<your-id>
```

---

## Free tier limits

| Resource | Free allowance | Notes |
|----------|---------------|-------|
| Worker requests | 100,000 / day | ~6,500 session loads/day before hitting it |
| KV reads | 100,000 / day | 1 read per cached request |
| KV writes | 1,000 / day | Only on cache MISS |
| KV storage | 1 GB | F1 JSON is tiny; easily holds years of data |

Upgrade to Workers Paid ($5/month) for 10M requests/day and unlimited KV reads if needed.
