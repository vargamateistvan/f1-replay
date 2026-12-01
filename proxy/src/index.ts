/* global Queue, MessageBatch */
/**
 * f1-replay OpenF1 proxy — Cloudflare Worker
 *
 * Cache hierarchy:
 *
 *   Browser
 *      ↓
 *   Cloudflare Cache API  ← fastest
 *      ↓ MISS
 *   Cloudflare KV          ← persistent/shared cache
 *      ↓ MISS
 *   OpenF1 API
 *
 * Cache TTL strategy
 * ──────────────────
 * SESSION RESULT /
 * CHAMPIONSHIP        → forever in KV, 1-day edge/browser cache (per session_key)
 * STATIC              → 90 days in KV, 30-day browser cache
 * Historical data     → 90 days in KV, 30-day browser cache
 * Live location/data  → 5 s
 * Live position/laps  → 20 s
 * Other live data     → 60 s
 *
 * Empty [] responses are never cached.
 *
 * Cache warming
 * ─────────────
 * The warm-cache GitHub workflow (scripts/warm-proxy-cache.mjs) replays every
 * canonical app URL after a session ends. Requests carrying a valid
 * `X-Warm-Secret` header are cached permanently, and `X-Warm-Refresh: 1`
 * additionally bypasses the cache read to re-fetch mutable data
 * (meetings/sessions lists, recent session results) from OpenF1. A refresh
 * only rewrites KV when the body differs from the cached copy and reports
 * the outcome in `X-Warm-Updated: 1|0`.
 *
 * CORS
 * ────
 * The worker permits the app origin and local development origins. Requests
 * without an Origin remain available to server-side jobs.
 */

import { handleNotifications, cleanNotificationSubscriptions, type NotificationEnv } from "./notifications";
import { discoverPushAlerts } from "./pushDiscovery";
import { cleanPushAlerts, processPushAlerts } from "./pushDelivery";
import { warmFinishedSessions } from "./cacheWarm";
import { discoverLiveHistory, handleLiveHistory, handleLiveHistoryTrigger, type LiveHistoryEnv } from "./liveHistory";
import { withOriginPolicy } from "./cors";

export interface Env extends NotificationEnv, LiveHistoryEnv {
  CACHE: KVNamespace;
  PUSH_QUEUE?: Queue<{ type: "drain" }>;
  CACHE_WARM_ENABLED?: string;

  /**
   * Optional OpenF1 bearer token.
   *
   * Set with:
   *   wrangler secret put OPENF1_API_KEY
   */
  OPENF1_API_KEY?: string;

  /**
   * Optional shared secret for cache-warming requests.
   *
   * When set, requests carrying a matching `X-Warm-Secret` header are cached
   * permanently regardless of endpoint classification. This lets the
   * warm-cache GitHub workflow persist non-window endpoints (laps, position,
   * intervals, weather…) for finished sessions — those endpoints carry no
   * `date<` param, so chooseTtl cannot tell they are historical and would
   * otherwise only cache them for 20–60 s.
   *
   * Set with:
   *   wrangler secret put WARM_SECRET
   */
  WARM_SECRET?: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

const OPENF1_BASE = "https://api.openf1.org/v1";

const TTL_PERMANENT = 60 * 60 * 24 * 30; // 30-day browser cache TTL.
// Historical / static race-weekend data is immutable, but KV entries expire
// after 90 days so old weekends don't accumulate in storage forever. An
// expired entry is simply re-fetched from OpenF1 on the next request.
const TTL_HISTORICAL_KV = 60 * 60 * 24 * 90;
// Final classifications and the championship snapshot after a session never
// change once published, and the Standings page requests them for every round
// of a season, so they are kept in KV with no expiry.
// The warm workflow re-fetches them for 52 h after a session (X-Warm-Refresh)
// so a provisional copy or a late stewards' penalty is overwritten. KV is the
// long-lived copy; the per-colo edge cache and browsers re-read it daily so a
// corrected result propagates everywhere.
const TTL_RESULT_HTTP = 60 * 60 * 24;
// `meeting_key=latest` / `session_key=latest` resolve to a different row every
// race weekend, so they must never be cached permanently: a stale alias makes
// the app open the previous event on first load.
const TTL_LATEST_ALIAS = 5 * 60;
// Bump when the alias caching rules change so stale entries are bypassed.
const ALIAS_CACHE_VERSION = "alias-v2";
const TTL_LIVE_FAST = 20; // position / intervals / laps
const TTL_LIVE_SLOW = 60; // weather / radio / race control
const TTL_LIVE_WINDOW = 5; // location / car_data

// ±30 min buffer around session bounds.
const LIVE_BUFFER_MS = 30 * 60 * 1000;

// ── In-flight request deduplication ──────────────────────────────────────────
//
// Prevents multiple simultaneous requests in the SAME Worker isolate from
// hitting OpenF1 when the cache is empty.
//
// This is intentionally only an optimization. Cloudflare Workers are
// distributed, so requests handled by different isolates can still race.
//
// KV + Cache API provide the actual cross-request caching.

const inFlightRequests = new Map<string, Promise<Response>>();

// ── Endpoint classification ─────────────────────────────────────────────────

const STATIC_ENDPOINTS = new Set([
  "meetings",
  "sessions",
  "drivers",
  "starting_grid",
]);

// Only reached without a concrete session_key (e.g. meeting_key filters).
const CURRENT_SEASON_MUTABLE_ENDPOINTS = new Set([
  "championship_drivers",
  "championship_teams",
]);

const RESULT_ENDPOINTS = new Set(["session_result"]);

// Per-session snapshots that are immutable once the session has finished.
const FOREVER_ENDPOINTS = new Set([
  "session_result",
  "championship_drivers",
  "championship_teams",
]);

const NUMERIC_KEY = /^\d+$/;

const WINDOW_ENDPOINTS = new Set(["location", "car_data"]);

const LIVE_FAST_ENDPOINTS = new Set(["position", "intervals", "laps"]);

// Everything else falls into LIVE_SLOW.

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Determines whether a date-window query is historical.
 *
 * If date< is more than 30 minutes in the past, consider the data immutable.
 */
function isWindowHistorical(params: URLSearchParams): boolean {
  const upper = params.get("date<");

  if (!upper) {
    return false;
  }

  const timestamp = Date.parse(upper);

  if (Number.isNaN(timestamp)) {
    return false;
  }

  return timestamp < Date.now() - LIVE_BUFFER_MS;
}

/**
 * Determines the cache TTL for an endpoint.
 */
function usesLatestAlias(params: URLSearchParams): boolean {
  for (const value of params.values()) {
    if (value === "latest") {
      return true;
    }
  }

  return false;
}

/**
 * Results / championship standings for a concrete session are immutable and
 * cached without expiry.
 */
function isForeverCacheable(
  endpoint: string,
  params: URLSearchParams,
): boolean {
  return (
    FOREVER_ENDPOINTS.has(endpoint) &&
    NUMERIC_KEY.test(params.get("session_key") ?? "") &&
    !usesLatestAlias(params)
  );
}

function chooseTtl(endpoint: string, params: URLSearchParams): number {
  if (usesLatestAlias(params)) {
    return TTL_LATEST_ALIAS;
  }

  if (isForeverCacheable(endpoint, params)) {
    return TTL_RESULT_HTTP;
  }

  if (CURRENT_SEASON_MUTABLE_ENDPOINTS.has(endpoint)) {
    return TTL_LIVE_SLOW;
  }

  if (STATIC_ENDPOINTS.has(endpoint) || RESULT_ENDPOINTS.has(endpoint)) {
    return TTL_PERMANENT;
  }

  if (WINDOW_ENDPOINTS.has(endpoint)) {
    return isWindowHistorical(params) ? TTL_PERMANENT : TTL_LIVE_WINDOW;
  }

  if (LIVE_FAST_ENDPOINTS.has(endpoint)) {
    return isWindowHistorical(params) ? TTL_PERMANENT : TTL_LIVE_FAST;
  }

  // LIVE_SLOW bucket.
  return isWindowHistorical(params) ? TTL_PERMANENT : TTL_LIVE_SLOW;
}

/**
 * Normalize query parameters so equivalent URLs share the same KV key.
 *
 * Example:
 *
 * ?session_key=9158&driver_number=1
 *
 * and
 *
 * ?driver_number=1&session_key=9158
 *
 * produce the same KV key.
 */
function normalizeSearchParams(searchParams: URLSearchParams): string {
  const normalized = new URLSearchParams(searchParams);

  normalized.sort();

  const query = normalized.toString();

  return query ? `?${query}` : "";
}

/**
 * Creates a KV cache key.
 */
function makeCacheKey(pathname: string, search: string): string {
  return `openf1:${pathname}${search}`;
}

// ── CORS ─────────────────────────────────────────────────────────────────────

const CORS: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
  // Lets the SPA skip its OpenF1 rate limiter for cache hits.
  "Access-Control-Expose-Headers": "X-Cache",
};

function corsHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    ...CORS,
    ...extra,
  };
}

function jsonResponse(
  body: string,
  status: number,
  extra: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json",
      ...extra,
    }),
  });
}

// ── OpenF1 ───────────────────────────────────────────────────────────────────

async function fetchFromOpenF1(openf1Url: string, env: Env, signal?: AbortSignal): Promise<Response> {
  const originHeaders: HeadersInit = {
    Accept: "application/json",
  };

  if (env.OPENF1_API_KEY) {
    (originHeaders as Record<string, string>).Authorization =
      `Bearer ${env.OPENF1_API_KEY}`;
  }

  return fetch(openf1Url, {
    headers: originHeaders,
    signal,
  });
}

// ── Worker ───────────────────────────────────────────────────────────────────

export default {
  async scheduled(event: ScheduledController, env: Env): Promise<void> {
    if (event.cron === "0 4 * * *") {
      await cleanNotificationSubscriptions(env);
      if (env.PUSH_PREFERENCES_ENABLED === "true" && env.NOTIFICATIONS) {
        await cleanPushAlerts(env.NOTIFICATIONS);
      }
      return;
    }
    let discoveryFailure: unknown;
    try {
      await discoverPushAlerts(env);
    } catch (error) {
      discoveryFailure = error;
    }
    let historyFailure: unknown;
    try {
      await discoverLiveHistory(env);
    } catch (error) {
      historyFailure = error;
      console.error("Live history discovery failed");
    }
    let warmFailure: unknown;
    try {
      await warmFinishedSessions(env, (request) => handleProxy(request, env));
    } catch (error) {
      warmFailure = error;
      console.error("Cache warming failed");
    }
    if (env.PUSH_DELIVERY_ENABLED === "true") {
      if (!env.PUSH_QUEUE) throw new Error("Automatic push queue is not configured");
      await env.PUSH_QUEUE.send({ type: "drain" });
    }
    if (discoveryFailure) throw discoveryFailure;
    if (warmFailure) throw warmFailure;
    if (historyFailure) throw historyFailure;
  },

  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      if (!message.body || typeof message.body !== "object" ||
          !("type" in message.body) || message.body.type !== "drain") {
        console.error("Invalid automatic push queue message");
        message.ack();
        continue;
      }
      try {
        const more = await processPushAlerts(env);
        if (more) {
          if (!env.PUSH_QUEUE) throw new Error("Automatic push queue is not configured");
          await env.PUSH_QUEUE.send({ type: "drain" });
        }
        message.ack();
      } catch {
        console.error("Automatic push queue processing failed");
        message.retry();
      }
    }
  },

  fetch: (request: Request, env: Env) =>
    withOriginPolicy(request, () => handleProxy(request, env)),
} satisfies ExportedHandler<Env>;

async function handleProxy(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === "/live-history/trigger") {
      return handleLiveHistoryTrigger(request, env);
    }
    if (new URL(request.url).pathname === "/live-history") {
      return handleLiveHistory(request, env);
    }
    if (new URL(request.url).pathname.startsWith("/notifications/")) {
      return handleNotifications(request, env);
    }
    // ── CORS preflight ───────────────────────────────────────────────────────

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    // Only GET is supported.
    if (request.method !== "GET") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: corsHeaders(),
      });
    }

    const url = new URL(request.url);

    // ── Parse endpoint ───────────────────────────────────────────────────────

    const pathname = url.pathname.replace(/^\/v1\/?/, "") || "";

    const endpoint = pathname.split("/")[0];

    if (!endpoint) {
      return jsonResponse(
        JSON.stringify({
          error: "Missing endpoint",
        }),
        400,
      );
    }

    // ── Determine TTL ─────────────────────────────────────────────────────────

    // Authenticated warm requests (cache-warming workflow) force permanent
    // caching: they only run after a session has finished, so every response
    // is immutable even when the URL alone doesn't prove it.
    const isWarmRequest =
      env.WARM_SECRET !== undefined &&
      env.WARM_SECRET !== "" &&
      request.headers.get("X-Warm-Secret") === env.WARM_SECRET;

    const cacheForever = isForeverCacheable(endpoint, url.searchParams);

    const ttl = cacheForever
      ? TTL_RESULT_HTTP
      : isWarmRequest
        ? TTL_PERMANENT
        : chooseTtl(endpoint, url.searchParams);

    // Authenticated warm requests can additionally force a refetch from
    // OpenF1 with `X-Warm-Refresh: 1`. This is how the warm workflow keeps
    // permanently-cached-but-mutable lists (meetings/sessions for the current
    // year) and recently-finished session data up to date. KV is only
    // rewritten when the refetched body differs from the cached copy.
    const isWarmRefresh =
      isWarmRequest && request.headers.get("X-Warm-Refresh") === "1";

    // ── Cache keys ────────────────────────────────────────────────────────────

    //
    // Cache API:
    // Use the complete request URL.
    //
    // This lets Cloudflare treat each public URL as a distinct cache entry.
    //
    // `latest` aliases were once cached permanently. Version their cache keys
    // so those old entries are never read again (they'd otherwise linger in
    // KV without expiry and at the edge for up to 30 days).
    const isAliasRequest = usesLatestAlias(url.searchParams);
    const edgeUrl = new URL(url.toString());
    if (isAliasRequest) {
      edgeUrl.searchParams.set("__cache", ALIAS_CACHE_VERSION);
    }
    const edgeCacheKey = new Request(edgeUrl.toString(), {
      method: "GET",
    });

    //
    // KV:
    // Normalize query parameter ordering so equivalent queries share
    // the same KV entry.
    //
    const normalizedSearch = normalizeSearchParams(url.searchParams);

    const kvCacheKey = makeCacheKey(
      `/${pathname}`,
      isAliasRequest
        ? `${normalizedSearch}#${ALIAS_CACHE_VERSION}`
        : normalizedSearch,
    );

    // ── LEVEL 1: Cloudflare Cache API ─────────────────────────────────────────
    // eslint-disable-next-line no-undef
    const edgeCache = caches.default;

    let edgeCached: Response | undefined;

    try {
      if (!isWarmRefresh) {
        edgeCached = await edgeCache.match(edgeCacheKey);
      }
    } catch {
      // Cache API failure should never break the request.
    }

    if (edgeCached) {
      return new Response(edgeCached.body, {
        status: edgeCached.status,
        headers: corsHeaders({
          "Content-Type":
            edgeCached.headers.get("Content-Type") ?? "application/json",
          "X-Cache": "EDGE",
          "Cache-Control": `public, max-age=${ttl}`,
        }),
      });
    }

    // ── LEVEL 2: KV ───────────────────────────────────────────────────────────

    let cached: string | null = null;

    try {
      if (!isWarmRefresh) {
        cached = await env.CACHE.get(kvCacheKey);
      }
    } catch {
      // KV unavailable.
      // Fall through to OpenF1.
    }

    if (cached !== null) {
      const response = jsonResponse(cached, 200, {
        "X-Cache": "KV",
        "Cache-Control": `public, max-age=${ttl}`,
      });

      //
      // Warm the Cloudflare edge cache.
      //
      // Don't await this. The user doesn't need to wait for
      // the edge cache write.
      //
      try {
        await edgeCache.put(edgeCacheKey, response.clone());
      } catch {
        // Best effort.
      }

      return response;
    }

    // ── LEVEL 3: Request deduplication ─────────────────────────────────────────
    //
    // If another request in this Worker isolate is already fetching
    // this exact resource, wait for that request instead of creating
    // another OpenF1 request.

    const existingRequest = inFlightRequests.get(kvCacheKey);

    if (existingRequest) {
      const response = await existingRequest;

      return new Response(response.body, {
        status: response.status,
        headers: response.headers,
      });
    }

    // ── LEVEL 4: OpenF1 ────────────────────────────────────────────────────────

    const fetchPromise = (async (): Promise<Response> => {
      const openf1Url = `${OPENF1_BASE}/${pathname}${url.search}`;

      let originRes: Response;

      try {
        originRes = await fetchFromOpenF1(
          openf1Url, env, isWarmRequest ? AbortSignal.timeout(20_000) : undefined,
        );
      } catch (err) {
        return jsonResponse(
          JSON.stringify({
            error: "Origin unreachable",
            detail: String(err),
          }),
          502,
        );
      }

      // Never cache OpenF1 errors.
      if (!originRes.ok) {
        const body = await originRes.text();

        return new Response(body, {
          status: originRes.status,
          headers: corsHeaders({
            "Content-Type":
              originRes.headers.get("Content-Type") ?? "application/json",
            "X-Cache": "MISS",
            ...(originRes.headers.get("Retry-After")
              ? { "Retry-After": originRes.headers.get("Retry-After")! }
              : {}),
          }),
        });
      }

      const body = await originRes.text();

      // Never cache empty arrays.
      const isEmpty = body.trim() === "[]";

      // A warm refresh only rewrites KV when OpenF1's data actually changed
      // (e.g. a stewards' penalty reshuffles session_result). Unchanged
      // entries keep their original write, saving KV write quota.
      let changed = true;
      if (isWarmRefresh && !isEmpty) {
        try {
          changed = (await env.CACHE.get(kvCacheKey)) !== body;
        } catch {
          // KV unavailable — treat as changed and attempt the write.
        }
      }

      const response = jsonResponse(body, 200, {
        "X-Cache": "MISS",
        "Cache-Control": `public, max-age=${ttl}`,
        ...(isWarmRefresh && !isEmpty
          ? { "X-Warm-Updated": changed ? "1" : "0" }
          : {}),
      });

      if (!isEmpty) {
        // ── Store in KV ─────────────────────────────────────────────────────

        if (changed) {
          try {
            await env.CACHE.put(
              kvCacheKey,
              body,
              cacheForever
                ? undefined
                : {
                    expirationTtl:
                      ttl === TTL_PERMANENT ? TTL_HISTORICAL_KV : ttl,
                  },
            );
          } catch {
            if (isWarmRequest) {
              return jsonResponse(JSON.stringify({ error: "Cache write failed" }), 503);
            }
          }
        }

        // ── Store in Cloudflare Cache API ───────────────────────────────────

        try {
          await edgeCache.put(edgeCacheKey, response.clone());
        } catch {
          // Best effort.
        }
      }

      return response;
    })();

    inFlightRequests.set(kvCacheKey, fetchPromise);

    try {
      const response = await fetchPromise;

      return new Response(response.body, {
        status: response.status,
        headers: response.headers,
      });
    } finally {
      inFlightRequests.delete(kvCacheKey);
    }
}
