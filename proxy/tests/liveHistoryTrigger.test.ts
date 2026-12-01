import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { HISTORY } from "../src/liveHistory";
import type { Env } from "../src/index";

const discoverPushAlerts = vi.hoisted(() => vi.fn());
vi.mock("../src/pushDiscovery", () => ({ discoverPushAlerts }));

function setup(updatedAt = Date.now()) {
  let calendarTime = updatedAt;
  const fetchCollector = vi.fn(async () => Response.json({ configured: true }));
  const env = {
    LIVE_HISTORY_ENABLED: "true",
    LIVE_HISTORY_TRIGGER_SECRET: "trigger-secret",
    OPENF1_USERNAME: "fixture-user",
    OPENF1_PASSWORD: "fixture-password",
    PUSH_DISCOVERY_ENABLED: "true",
    PUSH_PREFERENCES_ENABLED: "true",
    NOTIFICATIONS: {
      prepare: () => ({ first: async () => ({ value: "[]", updated_at: calendarTime }) }),
    },
    LIVE_HISTORY: { idFromName: () => "singleton", get: () => ({ fetch: fetchCollector }) },
  } as unknown as Env;
  return { env, fetchCollector, refreshCalendar: () => { calendarTime = Date.now(); } };
}

function request(secret?: string, method = "POST") {
  return new Request("https://proxy.f1replay.app/live-history/trigger", {
    method, headers: secret ? { "X-Live-History-Secret": secret } : {},
  });
}

beforeEach(() => discoverPushAlerts.mockReset());

describe("live history backup trigger", () => {
  it("rejects unauthorized and disabled requests without starting discovery", async () => {
    const { env, fetchCollector } = setup();
    expect((await worker.fetch(request(undefined), env)).status).toBe(401);
    expect((await worker.fetch(request("wrong"), env)).status).toBe(401);
    expect((await worker.fetch(request("trigger-secret", "GET"), env)).status).toBe(405);
    delete env.LIVE_HISTORY_TRIGGER_SECRET;
    expect((await worker.fetch(request("trigger-secret"), env)).status).toBe(503);
    env.LIVE_HISTORY_TRIGGER_SECRET = "trigger-secret";
    env.LIVE_HISTORY_ENABLED = "false";
    expect((await worker.fetch(request("trigger-secret"), env)).status).toBe(503);
    expect(fetchCollector).not.toHaveBeenCalled();
    expect(discoverPushAlerts).not.toHaveBeenCalled();
  });

  it("configures the collector using a fresh calendar without extra upstream discovery", async () => {
    const { env, fetchCollector } = setup();
    const response = await worker.fetch(request("trigger-secret"), env);
    expect(response.status).toBe(200);
    expect(fetchCollector).toHaveBeenCalledOnce();
    expect(discoverPushAlerts).not.toHaveBeenCalled();
  });

  it("refreshes a stale calendar and fails if discovery cannot refresh it", async () => {
    const { env, fetchCollector, refreshCalendar } = setup(Date.now() - HISTORY.calendarMaxAgeMs - 1);
    const warning = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await worker.fetch(request("trigger-secret"), env)).status).toBe(503);
    expect(fetchCollector).not.toHaveBeenCalled();
    discoverPushAlerts.mockImplementationOnce(async () => refreshCalendar());
    expect((await worker.fetch(request("trigger-secret"), env)).status).toBe(200);
    expect(fetchCollector).toHaveBeenCalledOnce();
    warning.mockRestore();
  });
});
