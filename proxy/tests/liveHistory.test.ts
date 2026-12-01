import { describe, expect, it, vi } from "vitest";
import {
  discoverLiveHistory, handleLiveHistory, HISTORY, historyQuery,
  isHistorySession, type HistorySession,
} from "../src/liveHistory";
import type { Env } from "../src/index";

const now = Date.parse("2026-12-01T12:00:00Z");
const session: HistorySession = {
  session_key: 42, is_cancelled: false,
  date_start: new Date(now + HISTORY.leadMs).toISOString(),
  date_end: new Date(now + 60 * 60_000).toISOString(),
};

function setup(rows: unknown = [session], updatedAt = now) {
  const fetch = vi.fn(async () => Response.json({ configured: true }));
  const idFromName = vi.fn(() => "singleton");
  const first = vi.fn(async () => ({ value: JSON.stringify(rows), updated_at: updatedAt }));
  const env = {
    LIVE_HISTORY_ENABLED: "true", OPENF1_USERNAME: "fixture-user", OPENF1_PASSWORD: "fixture-password",
    LIVE_HISTORY: { idFromName, get: () => ({ fetch }) },
    NOTIFICATIONS: { prepare: () => ({ first }) },
  } as unknown as Env;
  return { env, fetch, first, idFromName };
}

describe("live history discovery and HTTP boundary", () => {
  it("does no work while disabled and reserves disabled detection as 404", async () => {
    const { env, fetch, first } = setup();
    env.LIVE_HISTORY_ENABLED = "false";
    await discoverLiveHistory(env, now);
    const response = await handleLiveHistory(new Request("https://test/live-history"), env);
    expect(response.status).toBe(404);
    expect(first).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("configures only active noncancelled sessions, including the lead-in boundary", async () => {
    const { env, fetch, idFromName } = setup([
      session, { ...session, session_key: 43, is_cancelled: true },
      { ...session, session_key: 44, date_start: new Date(now + HISTORY.leadMs + 1).toISOString() },
      { ...session, session_key: 45, date_start: new Date(now - 60 * 60_000).toISOString(),
        date_end: new Date(now - HISTORY.tailMs).toISOString() },
    ]);
    await discoverLiveHistory(env, now);
    expect(idFromName).toHaveBeenCalledWith("openf1-event-history-v1");
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toEqual([session]);
  });

  it("sends an empty calendar to stop collectors and never initiates one from a reader", async () => {
    const { env, fetch } = setup([]);
    await discoverLiveHistory(env, now);
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toEqual([]);
    fetch.mockClear();
    await handleLiveHistory(new Request("https://test/live-history?session_key=42&after=0"), env);
    expect(fetch.mock.calls[0][0]).toBeInstanceOf(Request);
    expect((fetch.mock.calls[0][0] as unknown as Request).method).toBe("GET");
  });

  it("rejects stale, future or invalid calendars and missing backend credentials", async () => {
    for (const updatedAt of [now - HISTORY.calendarMaxAgeMs - 1, now + 1]) {
      const { env, fetch } = setup([session], updatedAt);
      await expect(discoverLiveHistory(env, now)).rejects.toThrow("recent discovery calendar");
      expect(fetch).not.toHaveBeenCalled();
    }
    const invalid = setup([{ ...session, date_end: "invalid" }]);
    await expect(discoverLiveHistory(invalid.env, now)).rejects.toThrow("Invalid live history calendar");
    const { env } = setup();
    delete env.OPENF1_PASSWORD;
    await expect(discoverLiveHistory(env, now)).rejects.toThrow("configuration missing");
    const response = await handleLiveHistory(new Request("https://test/live-history?session_key=42"), env);
    expect(response.status).toBe(503);
  });

  it("returns no-store CORS errors for failed collectors and supports preflight", async () => {
    const { env, fetch } = setup();
    fetch.mockRejectedValue(new Error("Fixture transport failure"));
    const response = await handleLiveHistory(new Request("https://test/live-history?session_key=42"), env);
    expect(response.status).toBe(503);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await response.json()).toEqual({ error: "Live history unavailable" });
    const options = await handleLiveHistory(new Request("https://test/live-history", { method: "OPTIONS" }), env);
    expect(options.status).toBe(204);
    expect(options.headers.get("Access-Control-Allow-Methods")).toContain("GET");
    expect((await handleLiveHistory(new Request("https://test/live-history", { method: "POST" }), env)).status).toBe(405);
  });

  it("rejects invalid keys/cursors without requesting the collector", async () => {
    for (const query of [
      "", "?session_key=0", "?session_key=latest", "?session_key=1.5",
      "?session_key=1&after=-1", "?session_key=1&after=1.2",
      "?session_key=1&after=9007199254740992", "?session_key=1&after=0&after=1",
      "?session_key=1&session_key=2",
    ]) expect(historyQuery(new URL(`https://test/live-history${query}`))).toBeNull();
    expect(historyQuery(new URL("https://test/live-history?session_key=42&after=0"))).toEqual({ session: 42, after: 0 });
    expect(historyQuery(new URL("https://test/live-history?session_key=42"))).toEqual({ session: 42, after: 0 });
    expect(isHistorySession({ ...session, date_end: new Date(now - 1).toISOString() })).toBe(false);
    expect(isHistorySession({ ...session, date_end: new Date(now + HISTORY.maxSessionMs * 2).toISOString() })).toBe(false);
  });
});
