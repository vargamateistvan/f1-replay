import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Miniflare } from "miniflare";
import { build } from "esbuild";
import { join, resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { HISTORY, HISTORY_TOPICS } from "../src/liveHistory";

let statePath: string;
const base = "https://proxy.f1replay.app";

describe("shared live history in workerd SQLite with real MQTT.js framing", () => {
  let mf: Miniflare;
  let script: string;
  let authStatus = 200;
  let authCalls = 0;

  function runtime() {
    return new Miniflare({
      modules: true, script,
      compatibilityDate: "2024-10-22", compatibilityFlags: ["nodejs_compat"],
      durableObjects: { LIVE_HISTORY: { className: "TestCollector", useSQLite: true } },
      durableObjectsPersist: statePath,
      kvNamespaces: ["CACHE"],
      bindings: { LIVE_HISTORY_ENABLED: "true", OPENF1_USERNAME: "fixture-user", OPENF1_PASSWORD: "fixture-password" },
      outboundService: async (request) => {
        expect(request.url).toBe("https://api.openf1.org/token");
        expect(request.method).toBe("POST");
        expect((await request.text())).toContain("username=fixture-user");
        authCalls++;
        return authStatus === 200
          ? Response.json({ access_token: "fixture-token", expires_in: "3600", token_type: "bearer" })
          : new Response(null, { status: authStatus, headers: { "Retry-After": "120" } });
      },
    });
  }

  async function call(path: string, body?: unknown) {
    return mf.dispatchFetch(`${base}${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  }
  async function info() { return (await call("/__test/info")).json() as Promise<Record<string, unknown>>; }

  beforeAll(async () => {
    statePath = await mkdtemp(join(tmpdir(), "f1-replay-history-test-"));
    const bundle = await build({
      stdin: { contents: `
        import worker from "./proxy/src/index";
        import { LiveHistoryCollector } from "./proxy/src/liveHistoryCollector";
        import { HISTORY, historyStub } from "./proxy/src/liveHistory";
        import { broker, publish, disconnect } from "./proxy/tests/fixtures/historySocket";
        export class TestCollector extends LiveHistoryCollector {
          async fetch(request) {
            const path = new URL(request.url).pathname;
            if (path === "/__test/configure") {
              await request.text();
              return super.fetch(new Request("https://collector.internal/configure", {
              method: "POST", body: JSON.stringify([{
                session_key: 42, is_cancelled: false,
                date_start: new Date(Date.now() - 60000).toISOString(),
                date_end: new Date(Date.now() + 3600000).toISOString()
              }])
              }));
            }
            if (path === "/__test/publish") {
              for (const event of await request.json()) publish(event.topic, event.payload);
              await new Promise(resolve => setTimeout(resolve, 20));
              return Response.json({ ok: true });
            }
            if (path === "/__test/flush") { await this.alarm(); return Response.json({ ok: true }); }
            if (path === "/__test/fail-flush") {
              const append = this.store.append;
              this.store.append = () => { throw new Error("Fixture storage failure"); };
              try { await this.alarm(); }
              catch {}
              finally { this.store.append = append; }
            }
            if (path === "/__test/disconnect") { disconnect(); await new Promise(resolve => setTimeout(resolve, 20)); }
            if (path === "/__test/reconnect") { this.retryAt = 0; await this.alarm(); await new Promise(resolve => setTimeout(resolve, 20)); }
            if (path === "/__test/renew") { this.renewAt = 0; await this.alarm(); await new Promise(resolve => setTimeout(resolve, 20)); }
            if (path === "/__test/pressure") {
              const previous = HISTORY.maxSessionBytes;
              HISTORY.maxSessionBytes = 2000;
              try { this.store.append([{ topic: "v1/laps", payload: { session_key: 42, marker: "pressure" } }], Date.now()); }
              finally { HISTORY.maxSessionBytes = previous; }
            }
            if (path === "/__test/expire") {
              this.store.sql.exec("UPDATE history_sessions SET expires_at = ?, collect_until = ?", Date.now() - 1, Date.now() - 1);
              await this.alarm();
            }
            if (path === "/__test/expire-read") {
              this.store.sql.exec("UPDATE history_sessions SET expires_at = ?", Date.now() - 1);
              return super.fetch(new Request("https://test/live-history?session_key=42&after=0"));
            }
            if (path.startsWith("/__test/")) return Response.json({
              ...broker, pending: this.pending.length, ready: this.ready,
              retryAt: this.retryAt, rows: this.store.sql.exec("SELECT COUNT(*) AS n FROM history_batches").one().n,
              alarm: await this.state.storage.getAlarm(),
              retainedMs: this.store.session(42) ? this.store.session(42).expires_at - this.store.session(42).end_ms : null
            });
            return super.fetch(request);
          }
        }
        export default {
          async fetch(request, env, ctx) {
            const path = new URL(request.url).pathname;
            if (path === "/__disabled") return worker.fetch(new Request("https://test/live-history"), { ...env, LIVE_HISTORY_ENABLED: "false" }, ctx);
            if (path === "/__unconfigured") return worker.fetch(new Request("https://test/live-history?session_key=42&after=0"), { ...env, OPENF1_PASSWORD: "" }, ctx);
            if (path.startsWith("/__test/")) return historyStub(env).fetch(request);
            return worker.fetch(request, env, ctx);
          }
        };
      `, resolveDir: resolve("."), loader: "ts" },
      bundle: true, write: false, format: "esm", platform: "browser",
      external: ["node:*"],
      plugins: [{ name: "fixture-tls", setup(builder) {
        builder.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({ path: resolve("proxy/tests/fixtures/historySocket.ts") }));
      } }],
    });
    script = bundle.outputFiles[0].text;
    mf = runtime();
  }, 30_000);

  afterAll(async () => {
    await mf?.dispose();
    if (statePath) await rm(statePath, { recursive: true, force: true });
  });

  it("distinguishes disabled, unconfigured, unknown coverage and invalid cursors with CORS", async () => {
    for (const [path, status] of [
      ["/__disabled", 404], ["/__unconfigured", 503],
      ["/live-history?session_key=42&after=0", 503],
      ["/live-history?session_key=42&after=-1", 400],
      ["/live-history?session_key=42&after=9007199254740992", 400],
    ] as const) {
      const response = await call(path);
      expect(response.status).toBe(status);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(authCalls).toBe(0);
  });

  it("starts without a viewer, uses OAuth and subscribes only to timing/event topics", async () => {
    const responses = await Promise.all(Array.from({ length: 3 }, () => call("/__test/configure", {})));
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const state = await info();
    expect(state.ready).toBe(true);
    expect(state.connections).toBe(1);
    expect(state.topics).toEqual(HISTORY_TOPICS);
    expect(state.alarm).toBeGreaterThan(Date.now());
    expect(state.retainedMs).toBe(HISTORY.retentionMs);
    expect(authCalls).toBe(1);
  });

  it("batches unique per-event sequences, rejects GPS/telemetry and paginates without gaps", async () => {
    const events = Array.from({ length: 225 }, (_, index) => ({
      topic: HISTORY_TOPICS[index % HISTORY_TOPICS.length],
      payload: { session_key: 42, _id: index + 10, _key: "same-document", value: index },
    }));
    events.push(
      { topic: "v1/location", payload: { session_key: 42 } },
      { topic: "v1/car_data", payload: { session_key: 42 } },
      { topic: "v1/laps", payload: { session_key: 99 } },
      { topic: "v1/laps", payload: { session_key: 42, oversized: "x".repeat(HISTORY.maxPayloadBytes) } },
    );
    await call("/__test/publish", events);
    expect((await info()).pending).toBe(225);
    const failed = await (await call("/__test/fail-flush")).json();
    expect(failed).toMatchObject({ pending: 225, rows: 0 });
    expect((failed as { alarm: number }).alarm).toBeGreaterThan(Date.now());
    await call("/__test/flush");
    const response = await call("/live-history?session_key=42&after=0");
    expect(response.status).toBe(200);
    const first = await response.json() as { events: { sequence: number }[]; nextCursor: number; hasMore: boolean; incomplete: boolean };
    expect(first.events.map((e) => e.sequence)).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
    expect(first).toMatchObject({ nextCursor: 200, hasMore: true, incomplete: true });
    const second = await (await call("/live-history?session_key=42&after=200")).json();
    expect(second).toMatchObject({ nextCursor: 225, hasMore: false, incomplete: true });
    expect((second as { events: unknown[] }).events).toHaveLength(25);
    expect((await info()).rows).toBe(1);
    const empty = await (await call("/live-history?session_key=42&after=225")).json();
    expect(empty).toEqual({ events: [], nextCursor: 225, hasMore: false, incomplete: true });
    expect((await call("/live-history?session_key=42&after=226")).status).toBe(409);
  });

  it("retains history and its incomplete warning across an actual runtime restart", async () => {
    await mf.dispose();
    mf = runtime();
    const response = await call("/live-history?session_key=42&after=200");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ nextCursor: 225, incomplete: true });
  });

  it("reconnects, renews tokens, and backs off authentication failures without deleting history", async () => {
    await call("/__test/reconnect");
    expect((await info()).ready).toBe(true);
    await call("/__test/disconnect");
    expect((await info()).ready).toBe(false);
    const before = authCalls;
    await call("/__test/reconnect");
    expect(authCalls).toBe(before + 1);
    expect((await info()).ready).toBe(true);
    await call("/__test/renew");
    expect(authCalls).toBe(before + 2);
    authStatus = 429;
    await call("/__test/renew");
    expect((await info()).retryAt).toBeGreaterThan(Date.now() + 110_000);
    const failedCalls = authCalls;
    await call("/__test/flush");
    expect(authCalls).toBe(failedCalls);
    expect(await (await call("/live-history?session_key=42&after=225")).json())
      .toMatchObject({ incomplete: true });
    authStatus = 200;
  });

  it("bounds storage by evicting whole oldest batches without reusing sequences", async () => {
    await call("/__test/pressure");
    const response = await call("/live-history?session_key=42&after=0");
    expect(await response.json()).toMatchObject({
      events: [{ sequence: 226, payload: { marker: "pressure" } }],
      nextCursor: 226, hasMore: false, incomplete: true,
    });
  });

  it("deletes expired data and cancels alarms/connections once nothing is retained", async () => {
    expect((await call("/__test/expire-read")).status).toBe(410);
    const state = await (await call("/__test/expire")).json();
    expect(state).toMatchObject({ rows: 0, alarm: null, ready: false });
    expect((await call("/live-history?session_key=42&after=0")).status).toBe(503);
  });
});
