import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { build } from "esbuild";
import { resolve } from "node:path";
import { warmFinishedSessions } from "../src/cacheWarm";
import { sessionUrls } from "../src/cacheWarmPlan.mjs";
import type { Env } from "../src/index";

const end = Date.parse("2026-07-05T16:00:00Z");
const session = {
  session_key: 10, meeting_key: 2, year: 2026, is_cancelled: false,
  date_start: "2026-07-05T14:00:00Z", date_end: "2026-07-05T16:00:00Z",
};
const ready = end + 30 * 60_000 + 1;
const noWait = async () => {};
let mf: Miniflare;
let env: Env;

async function calendar(updatedAt: number, sessions = [session]) {
  await env.NOTIFICATIONS!.prepare(`
    INSERT INTO push_alert_state (key, value, updated_at) VALUES ('calendar', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).bind(JSON.stringify(sessions), updatedAt).run();
}

beforeAll(async () => {
  mf = new Miniflare({ modules: true, script: "export default { fetch() { return new Response('ok'); } };", d1Databases: ["NOTIFICATIONS"] });
  const db = await mf.getD1Database("NOTIFICATIONS");
  await db.exec(readFileSync(new URL("../migrations/0003_push_outbox.sql", import.meta.url), "utf8").replace(/\n/g, " "));
  env = { CACHE: {} as KVNamespace, NOTIFICATIONS: db, CACHE_WARM_ENABLED: "true", WARM_SECRET: "test-secret" };
});

beforeEach(async () => {
  await env.NOTIFICATIONS!.prepare("DELETE FROM push_alert_state").run();
  await calendar(ready);
});

afterAll(async () => { await mf.dispose(); });

describe("finished-session cache warming", () => {
  it("waits for the live buffer and resumes bounded batches using the shared URL plan", async () => {
    const fetchProxy = vi.fn<(request: Request) => Promise<Response>>(async () => Response.json([{ data: true }]));
    await calendar(end + 30 * 60_000);
    await warmFinishedSessions(env, fetchProxy, end + 30 * 60_000, noWait);
    expect(fetchProxy).not.toHaveBeenCalled();

    await calendar(ready);
    await warmFinishedSessions(env, fetchProxy, ready, noWait);
    expect(fetchProxy).toHaveBeenCalledTimes(8);
    const plan = sessionUrls(session, "https://proxy.f1replay.app/v1");
    const requests = fetchProxy.mock.calls.map(([request]) => request as Request);
    expect(requests.map((request) => request.url)).toEqual(plan.slice(0, 8).map((item) => item.url));
    expect(requests.every((request) =>
      request.headers.get("X-Warm-Secret") === "test-secret" &&
      request.headers.get("X-Warm-Refresh") === "1")).toBe(true);

    await warmFinishedSessions(env, fetchProxy, ready + 60_000, noWait);
    expect(fetchProxy).toHaveBeenCalledTimes(16);
    const saved = await env.NOTIFICATIONS!.prepare("SELECT value FROM push_alert_state WHERE key = 'cache_warm:10'")
      .first<{ value: string }>();
    expect(JSON.parse(saved!.value).index).toBe(16);
  });

  it("retries the failed URL and honours upstream rate-limit backoff", async () => {
    const fetchProxy = vi.fn<(request: Request) => Promise<Response>>(async () =>
      new Response(null, { status: 429, headers: { "Retry-After": "120" } }));
    await expect(warmFinishedSessions(env, fetchProxy, ready, noWait)).rejects.toThrow("HTTP 429");
    await warmFinishedSessions(env, fetchProxy, ready + 60_000, noWait);
    expect(fetchProxy).toHaveBeenCalledTimes(1);
    await calendar(ready + 120_000);
    await expect(warmFinishedSessions(env, fetchProxy, ready + 120_000, noWait)).rejects.toThrow("HTTP 429");
    expect(fetchProxy).toHaveBeenCalledTimes(2);
    expect(fetchProxy.mock.calls[0][0].url).toBe(fetchProxy.mock.calls[1][0].url);
  });

  it("uses the app's chunk grids and does not repeat a completed session", async () => {
    const short = { ...session, date_start: "2026-07-05T15:58:00Z" };
    const plan = sessionUrls(short, "https://proxy.f1replay.app/v1");
    const location = new URL(plan.find((item) => item.group === "location")!.url);
    const car = new URL(plan.find((item) => item.group === "car_data")!.url);
    expect(location.searchParams.get("date>")).toBe("2026-07-05T15:58:00.000Z");
    expect(location.searchParams.get("date<")).toBe("2026-07-05T16:00:00.000Z");
    expect(car.searchParams.get("date<")).toBe("2026-07-05T16:03:00.000Z");

    await calendar(ready, [short]);
    const fetchProxy = vi.fn(async () => Response.json([{ data: true }]));
    for (let minute = 0; minute < 4; minute++) {
      await warmFinishedSessions(env, fetchProxy, ready + minute * 60_000, noWait);
    }
    expect(fetchProxy).toHaveBeenCalledTimes(plan.length);
  });

  it("does not warm cancelled sessions or use a stale calendar", async () => {
    const fetchProxy = vi.fn(async () => Response.json([]));
    await calendar(ready, [{ ...session, is_cancelled: true }]);
    await warmFinishedSessions(env, fetchProxy, ready, noWait);
    expect(fetchProxy).not.toHaveBeenCalled();
    await expect(warmFinishedSessions(env, fetchProxy, ready + 16 * 60_000, noWait))
      .rejects.toThrow("recent push discovery calendar");
  });

  it("keeps overlapping cron invocations from duplicating requests", async () => {
    let release!: () => void;
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fetchProxy = vi.fn(async () => {
      started();
      await gate;
      return Response.json([]);
    });
    const first = warmFinishedSessions(env, fetchProxy, ready, noWait);
    await running;
    await warmFinishedSessions(env, fetchProxy, ready, noWait);
    expect(fetchProxy).toHaveBeenCalledTimes(1);
    release();
    await first;
    expect(fetchProxy).toHaveBeenCalledTimes(8);
  });

  it("writes shared KV entries through the real Worker cache handler", async () => {
    const bundle = await build({
      stdin: {
        contents: `
          import worker from "./proxy/src/index.ts";
          import { warmFinishedSessions } from "./proxy/src/cacheWarm.ts";
          export default {
            async fetch(request, env, ctx) {
              if (new URL(request.url).pathname === "/run") {
                await warmFinishedSessions(env, (req) => worker.fetch(req, env, ctx), ${ready}, async () => {});
                return new Response("ok");
              }
              if (new URL(request.url).pathname === "/failing") {
                const cache = { get: async () => null, put: async () => { throw new Error("KV unavailable"); } };
                return worker.fetch(new Request("https://proxy.f1replay.app/v1/drivers?session_key=999", {
                  headers: { "X-Warm-Secret": env.WARM_SECRET, "X-Warm-Refresh": "1" },
                }), { ...env, CACHE: cache }, ctx);
              }
              return worker.fetch(request, env, ctx);
            }
          };
        `,
        resolveDir: resolve("."), loader: "ts",
      },
      bundle: true, write: false, format: "esm", platform: "browser",
    });
    const runtime = new Miniflare({
      modules: true, script: bundle.outputFiles[0].text,
      compatibilityDate: "2024-10-22", compatibilityFlags: ["nodejs_compat"],
      d1Databases: ["NOTIFICATIONS"], kvNamespaces: ["CACHE"],
      bindings: { CACHE_WARM_ENABLED: "true", WARM_SECRET: "test-secret" },
      outboundService: async (request) => new URL(request.url).searchParams.get("session_key") === "42"
        ? new Response(null, { status: 429, headers: { "Retry-After": "120" } })
        : Response.json([{ driver_number: 1 }]),
    });
    try {
      const db = await runtime.getD1Database("NOTIFICATIONS");
      await db.exec(readFileSync(new URL("../migrations/0003_push_outbox.sql", import.meta.url), "utf8").replace(/\n/g, " "));
      await db.prepare("INSERT INTO push_alert_state (key, value, updated_at) VALUES ('calendar', ?, ?)")
        .bind(JSON.stringify([session]), ready).run();
      expect((await runtime.dispatchFetch("https://proxy.f1replay.app/run")).status).toBe(200);
      const kv = await runtime.getKVNamespace("CACHE");
      const keys = await kv.list();
      expect(keys.keys.some((key) => key.name.includes("/drivers?session_key=10"))).toBe(true);
      const response = await runtime.dispatchFetch("https://proxy.f1replay.app/v1/drivers?session_key=10");
      expect(["KV", "EDGE"]).toContain(response.headers.get("X-Cache"));
      expect(await response.json()).toEqual([{ driver_number: 1 }]);
      expect((await runtime.dispatchFetch("https://proxy.f1replay.app/failing")).status).toBe(503);
      const limited = await runtime.dispatchFetch("https://proxy.f1replay.app/v1/position?session_key=42");
      expect(limited.status).toBe(429);
      expect(limited.headers.get("Retry-After")).toBe("120");
    } finally {
      await runtime.dispose();
    }
  });
});
