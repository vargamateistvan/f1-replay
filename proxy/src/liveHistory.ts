/* global DurableObjectNamespace, DurableObjectStub */
import type { Env } from "./index";
import { discoverPushAlerts } from "./pushDiscovery";

export const HISTORY = {
  retentionMs: 6 * 60 * 60_000,
  leadMs: 5 * 60_000,
  tailMs: 30 * 60_000,
  calendarMaxAgeMs: 15 * 60_000,
  flushMs: 10_000,
  retryMaxMs: 5 * 60_000,
  timeoutMs: 15_000,
  renewBeforeMs: 60_000,
  pageSize: 200,
  maxPayloadBytes: 32_768,
  maxBatchBytes: 100_000,
  maxBufferedBytes: 1_000_000,
  maxSessionBytes: 32_000_000,
  maxSessions: 12,
  maxSessionMs: 24 * 60 * 60_000,
} as const;

export const HISTORY_TOPICS = [
  "v1/laps", "v1/pit", "v1/stints", "v1/race_control", "v1/team_radio",
  "v1/overtakes", "v1/weather", "v1/position", "v1/intervals",
] as const;

export interface LiveHistoryEnv {
  LIVE_HISTORY_ENABLED?: string;
  LIVE_HISTORY?: DurableObjectNamespace;
  OPENF1_USERNAME?: string;
  OPENF1_PASSWORD?: string;
  LIVE_HISTORY_TRIGGER_SECRET?: string;
}

export interface HistorySession {
  session_key: number;
  date_start: string;
  date_end: string;
  is_cancelled: boolean;
}

export interface HistoryEvent {
  sequence: number;
  topic: string;
  payload: Record<string, unknown>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isHistorySession(value: unknown): value is HistorySession {
  if (!isRecord(value)) return false;
  const start = typeof value.date_start === "string" ? Date.parse(value.date_start) : NaN;
  const end = typeof value.date_end === "string" ? Date.parse(value.date_end) : NaN;
  return Number.isSafeInteger(value.session_key) && Number(value.session_key) > 0 &&
    typeof value.is_cancelled === "boolean" && Number.isFinite(start) && Number.isFinite(end) &&
    end >= start && end - start <= HISTORY.maxSessionMs;
}

export function historyConfigured(env: LiveHistoryEnv): boolean {
  return env.LIVE_HISTORY_ENABLED === "true" && !!env.LIVE_HISTORY &&
    !!env.OPENF1_USERNAME && !!env.OPENF1_PASSWORD;
}

export function historyStub(env: LiveHistoryEnv): DurableObjectStub {
  return env.LIVE_HISTORY!.get(env.LIVE_HISTORY!.idFromName("openf1-event-history-v1"));
}

export function historyResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
  } });
}

export function historyQuery(url: URL): { session: number; after: number } | null {
  const key = url.searchParams.get("session_key") ?? "";
  const after = url.searchParams.get("after") ?? "0";
  if (!/^[1-9]\d*$/.test(key) || !/^\d+$/.test(after) ||
      !Number.isSafeInteger(Number(key)) || !Number.isSafeInteger(Number(after)) ||
      url.searchParams.getAll("session_key").length !== 1 ||
      url.searchParams.getAll("after").length > 1) return null;
  return { session: Number(key), after: Number(after) };
}

export async function handleLiveHistory(request: Request, env: LiveHistoryEnv): Promise<Response> {
  if (env.LIVE_HISTORY_ENABLED !== "true") return historyResponse({ error: "Live history disabled" }, 404);
  if (request.method === "OPTIONS") return new Response(null, {
    status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" },
  });
  if (request.method !== "GET") return historyResponse({ error: "Method not allowed" }, 405);
  if (!historyQuery(new URL(request.url))) return historyResponse({ error: "Invalid session_key or after" }, 400);
  if (!historyConfigured(env)) return historyResponse({ error: "Live history unavailable" }, 503);
  try {
    const response = await historyStub(env).fetch(request);
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return historyResponse({ error: "Live history unavailable" }, 503);
  }
}

export async function handleLiveHistoryTrigger(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return historyResponse({ error: "Method not allowed" }, 405);
  if (!env.LIVE_HISTORY_TRIGGER_SECRET) return historyResponse({ error: "Live history trigger unavailable" }, 503);
  const supplied = request.headers.get("X-Live-History-Secret");
  if (!supplied) return historyResponse({ error: "Unauthorized" }, 401);
  const encoder = new TextEncoder();
  const [expectedHash, suppliedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(env.LIVE_HISTORY_TRIGGER_SECRET)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
  ]);
  const expected = new Uint8Array(expectedHash);
  const actual = new Uint8Array(suppliedHash);
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected[i] ^ actual[i];
  if (difference !== 0) return historyResponse({ error: "Unauthorized" }, 401);
  if (!historyConfigured(env) || !env.NOTIFICATIONS ||
      env.PUSH_DISCOVERY_ENABLED !== "true" || env.PUSH_PREFERENCES_ENABLED !== "true") {
    return historyResponse({ error: "Live history unavailable" }, 503);
  }
  try {
    const now = Date.now();
    const calendar = await env.NOTIFICATIONS.prepare(
      "SELECT updated_at FROM push_alert_state WHERE key = 'calendar'",
    ).first<{ updated_at: number }>();
    if (!calendar || calendar.updated_at > now || now - calendar.updated_at > HISTORY.calendarMaxAgeMs) {
      await discoverPushAlerts(env);
    }
    await discoverLiveHistory(env);
    return historyResponse({ configured: true });
  } catch {
    console.error("Live history backup trigger failed");
    return historyResponse({ error: "Live history unavailable" }, 503);
  }
}

/** Reuse the discovery calendar; browser reads never start or configure a collector. */
export async function discoverLiveHistory(env: Env, now = Date.now()): Promise<void> {
  if (env.LIVE_HISTORY_ENABLED !== "true") return;
  if (!historyConfigured(env) || !env.NOTIFICATIONS) throw new Error("Live history configuration missing");
  const calendar = await env.NOTIFICATIONS.prepare(
    "SELECT value, updated_at FROM push_alert_state WHERE key = 'calendar'",
  ).first<{ value: string; updated_at: number }>();
  if (!calendar || calendar.updated_at > now || now - calendar.updated_at > HISTORY.calendarMaxAgeMs) {
    throw new Error("Live history requires a recent discovery calendar");
  }
  const sessions: unknown = JSON.parse(calendar.value);
  if (!Array.isArray(sessions) || !sessions.every(isHistorySession)) throw new Error("Invalid live history calendar");
  const candidates = sessions.filter((s) => !s.is_cancelled &&
    now >= Date.parse(s.date_start) - HISTORY.leadMs && now < Date.parse(s.date_end) + HISTORY.tailMs);
  const response = await historyStub(env).fetch("https://collector.internal/configure", {
    method: "POST", body: JSON.stringify(candidates),
  });
  if (!response.ok) throw new Error("Live history collector unavailable");
}
