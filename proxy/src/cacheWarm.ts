import { sessionUrls, type WarmSession } from "./cacheWarmPlan.mjs";
import type { Env } from "./index";

const MINUTE = 60_000;
const LIVE_BUFFER_MS = 30 * MINUTE;
const LOOKBACK_MS = 6 * 60 * MINUTE;
const CALENDAR_MAX_AGE_MS = 15 * MINUTE;
const LOCK_MS = 5 * MINUTE;
const REQUESTS_PER_RUN = 8;
const REQUEST_SPACING_MS = 600;
const PROXY_BASE = "https://proxy.f1replay.app/v1";

interface CalendarSession extends WarmSession {
  is_cancelled: boolean;
}

interface Progress {
  start: string;
  end: string;
  index: number;
}

function isCalendarSession(value: unknown): value is CalendarSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Record<string, unknown>;
  return Number.isSafeInteger(session.session_key) && Number.isSafeInteger(session.meeting_key) &&
    Number.isSafeInteger(session.year) && typeof session.is_cancelled === "boolean" &&
    typeof session.date_start === "string" && Number.isFinite(Date.parse(session.date_start)) &&
    typeof session.date_end === "string" && Number.isFinite(Date.parse(session.date_end)) &&
    Date.parse(session.date_end) >= Date.parse(session.date_start) &&
    Date.parse(session.date_end) - Date.parse(session.date_start) <= 24 * 60 * MINUTE;
}

function progressFor(value: string | undefined, session: CalendarSession): Progress {
  if (value) {
    const saved: unknown = JSON.parse(value);
    if (saved && typeof saved === "object" && "start" in saved && "end" in saved &&
        "index" in saved && saved.start === session.date_start && saved.end === session.date_end &&
        typeof saved.index === "number" && Number.isSafeInteger(saved.index) && saved.index >= 0) {
      return { start: saved.start, end: saved.end, index: saved.index };
    }
  }
  return { start: session.date_start, end: session.date_end, index: 0 };
}

export async function warmFinishedSessions(
  env: Env,
  fetchProxy: (request: Request) => Promise<Response>,
  now = Date.now(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  if (env.CACHE_WARM_ENABLED !== "true") return;
  if (!env.NOTIFICATIONS || !env.WARM_SECRET) throw new Error("Cache warming requires D1 and WARM_SECRET");
  const db = env.NOTIFICATIONS;
  const token = crypto.randomUUID();
  const lock = await db.prepare(`
    INSERT INTO push_alert_state (key, value, updated_at) VALUES ('cache_warm_lock', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    WHERE push_alert_state.updated_at <= ?
    RETURNING value
  `).bind(token, now + LOCK_MS, now).first();
  if (!lock) return;

  try {
    const backoff = await db.prepare("SELECT updated_at FROM push_alert_state WHERE key = 'cache_warm_backoff'")
      .first<{ updated_at: number }>();
    if (backoff && backoff.updated_at > now) return;
    const calendar = await db.prepare("SELECT value, updated_at FROM push_alert_state WHERE key = 'calendar'")
      .first<{ value: string; updated_at: number }>();
    if (!calendar || now - calendar.updated_at > CALENDAR_MAX_AGE_MS || calendar.updated_at > now) {
      throw new Error("Cache warming requires a recent push discovery calendar");
    }
    const parsed: unknown = JSON.parse(calendar.value);
    if (!Array.isArray(parsed) || !parsed.every(isCalendarSession)) throw new Error("Invalid cache warming calendar");
    const sessions = parsed.filter((session: CalendarSession) => {
      const age = now - Date.parse(session.date_end);
      return !session.is_cancelled && age > LIVE_BUFFER_MS && age <= LOOKBACK_MS;
    }).sort((a: CalendarSession, b: CalendarSession) => Date.parse(a.date_end) - Date.parse(b.date_end));

    let remaining = REQUESTS_PER_RUN;
    for (const session of sessions) {
      if (remaining === 0) break;
      const key = `cache_warm:${session.session_key}`;
      const saved = await db.prepare("SELECT value FROM push_alert_state WHERE key = ?")
        .bind(key).first<{ value: string }>();
      const progress = progressFor(saved?.value, session);
      const urls = sessionUrls(session, PROXY_BASE);
      while (progress.index < urls.length && remaining > 0) {
        const item = urls[progress.index];
        const headers = new Headers({ "X-Warm-Secret": env.WARM_SECRET });
        headers.set("X-Warm-Refresh", "1");
        const response = await fetchProxy(new Request(item.url, { headers }));
        remaining--;
        if (response.status === 429) {
          const retry = response.headers.get("Retry-After");
          const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 0;
          const date = retry ? Date.parse(retry) : NaN;
          const until = Math.max(now + MINUTE, seconds ? now + seconds * 1000 : Number.isFinite(date) ? date : 0);
          await db.prepare(`
            INSERT INTO push_alert_state (key, value, updated_at) VALUES ('cache_warm_backoff', '', ?)
            ON CONFLICT(key) DO UPDATE SET updated_at = MAX(updated_at, excluded.updated_at)
          `).bind(until).run();
        }
        if (!response.ok && response.status !== 404) {
          await response.body?.cancel();
          throw new Error(`Cache warming failed: ${new URL(item.url).pathname} HTTP ${response.status}`);
        }
        await response.body?.cancel();
        progress.index++;
        await db.prepare(`
          INSERT INTO push_alert_state (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `).bind(key, JSON.stringify(progress), now).run();
        if (remaining > 0) await wait(REQUEST_SPACING_MS);
      }
    }
  } finally {
    await db.prepare("DELETE FROM push_alert_state WHERE key = 'cache_warm_lock' AND value = ?")
      .bind(token).run();
  }
}
