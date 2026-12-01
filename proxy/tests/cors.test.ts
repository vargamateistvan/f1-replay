import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { isAllowedOrigin, withOriginPolicy } from "../src/cors";
import type { Env } from "../src/index";

const app = "https://f1replay.app";
const env = { CACHE: {} as KVNamespace, LIVE_HISTORY_ENABLED: "true" } as Env;

afterEach(() => vi.unstubAllGlobals());

describe("proxy browser origin policy", () => {
  it.each([app, "http://localhost:5173", "http://localhost:6006", "http://127.0.0.1:4173"])(
    "allows preflight from %s on every browser route",
    async (origin) => {
      for (const path of ["/v1/laps", "/live-history", "/notifications/config"]) {
        const response = await worker.fetch(new Request(`https://proxy.f1replay.app${path}`, {
          method: "OPTIONS", headers: { Origin: origin },
        }), env);
        expect(response.status).toBe(204);
        expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
        expect(response.headers.get("Vary")).toContain("Origin");
      }
    },
  );

  it.each(["https://evil.example", "https://f1replay.app.evil.example", "http://localhost.evil.example:5173", "null"])(
    "rejects %s before serving any route",
    async (origin) => {
      expect(isAllowedOrigin(origin)).toBe(false);
      for (const path of ["/v1/laps", "/live-history", "/live-history/trigger", "/notifications/config"]) {
        const response = await worker.fetch(new Request(`https://proxy.f1replay.app${path}`, {
          headers: { Origin: origin },
        }), env);
        expect(response.status).toBe(403);
        expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
        expect(response.headers.get("Cache-Control")).toBe("no-store");
      }
    },
  );

  it("applies the current origin to a shared cached response without storing it", async () => {
    const cached = new Response("cached", {
      headers: { "Access-Control-Allow-Origin": "*", "X-Cache": "EDGE", Vary: "Accept-Encoding" },
    });
    const handle = vi.fn(async () => cached.clone());
    for (const origin of [app, "http://localhost:5173", undefined]) {
      const request = new Request("https://proxy.f1replay.app/v1/laps", {
        headers: origin ? { Origin: origin } : {},
      });
      const response = await withOriginPolicy(request, handle);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin ?? null);
      expect(response.headers.get("Vary")).toBe("Accept-Encoding, Origin");
      expect(response.headers.get("X-Cache")).toBe("EDGE");
      expect(await response.text()).toBe("cached");
    }
    expect(cached.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("uses the requesting origin for shared edge-cache hits", async () => {
    const cached = new Response("[]", {
      headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
    });
    const match = vi.fn(async () => cached.clone());
    vi.stubGlobal("caches", { default: { match } });
    for (const origin of [app, "http://localhost:5173"]) {
      const response = await worker.fetch(new Request("https://proxy.f1replay.app/v1/laps", {
        headers: { Origin: origin },
      }), env);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      expect(response.headers.get("X-Cache")).toBe("EDGE");
      expect(response.headers.get("Vary")).toBe("Origin");
    }
    expect(match).toHaveBeenCalledTimes(2);
  });
});
