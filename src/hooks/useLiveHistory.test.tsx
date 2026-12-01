import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lapsQueryKey } from "./queryKeys";
import { parseHistoryPage, useLiveHistory } from "./useLiveHistory";

afterEach(() => vi.unstubAllGlobals());

describe("live event history", () => {
  it("hydrates laps and pit history and preserves events after a REST refresh", async () => {
    const fetchHistory = vi.fn(async () => Response.json({
      events: [
        { sequence: 1, topic: "v1/laps", payload: { session_key: 10, driver_number: 1, lap_number: 2, _key: "lap", _id: 20 } },
        { sequence: 2, topic: "v1/pit", payload: { session_key: 10, driver_number: 1, date: "2026-07-05T16:00:00Z", _key: "pit" } },
      ],
      nextCursor: 2, hasMore: false, incomplete: true,
    }));
    vi.stubGlobal("fetch", fetchHistory);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: PropsWithChildren) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => useLiveHistory(10, true), { wrapper });
    await waitFor(() => expect(result.current).toBe("incomplete"));
    expect(client.getQueryData(lapsQueryKey(10, undefined, undefined))).toEqual([
      expect.objectContaining({ lap_number: 2 }),
    ]);
    expect(client.getQueryData(["pits", 10])).toEqual([expect.objectContaining({ _key: "pit" })]);
    await client.fetchQuery({
      queryKey: lapsQueryKey(10, undefined, undefined),
      queryFn: async () => [{ session_key: 10, driver_number: 2, lap_number: 3, _key: "other" }],
      staleTime: 0,
    });
    expect(client.getQueryData(lapsQueryKey(10, undefined, undefined))).toEqual(
      expect.arrayContaining([expect.objectContaining({ _key: "lap" }), expect.objectContaining({ _key: "other" })]),
    );
    unmount();
  });

  it("rejects foreign sessions, invalid cursors and unknown topics", () => {
    const page = {
      events: [{ sequence: 1, topic: "v1/laps", payload: { session_key: 11 } }],
      nextCursor: 1, hasMore: false, incomplete: false,
    };
    expect(() => parseHistoryPage(page, 10, 0)).toThrow("Invalid live history event");
    expect(() => parseHistoryPage({ ...page, events: [], nextCursor: 0, hasMore: true }, 10, 0))
      .toThrow("Invalid live history cursor");
    expect(() => parseHistoryPage({
      ...page, events: [{ sequence: 1, topic: "v1/car_data", payload: { session_key: 10 } }],
    }, 10, 0)).toThrow("Invalid live history event");
  });

  it("accepts race-control messages without an associated driver or lap", () => {
    const event = {
      sequence: 1, topic: "v1/race_control",
      payload: { session_key: 10, date: "2026-07-05T16:00:00Z", driver_number: null, lap_number: null },
    };
    expect(parseHistoryPage({ events: [event], nextCursor: 1, hasMore: false, incomplete: false }, 10, 0).events)
      .toEqual([event]);
  });

  it("merges MQTT documents with the same REST lap instead of duplicating them", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      events: [{ sequence: 1, topic: "v1/laps", payload: {
        session_key: 10, driver_number: 1, lap_number: 2, _key: "mqtt-lap", lap_duration: 90,
      } }],
      nextCursor: 1, hasMore: false, incomplete: true,
    })));
    const client = new QueryClient();
    const key = lapsQueryKey(10, undefined, undefined);
    client.setQueryData(key, [{ session_key: 10, driver_number: 1, lap_number: 2, lap_duration: 91 }]);
    const wrapper = ({ children }: PropsWithChildren) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => useLiveHistory(10, true), { wrapper });
    await waitFor(() => expect(result.current).toBe("incomplete"));
    expect(client.getQueryData(key)).toEqual([
      expect.objectContaining({ driver_number: 1, lap_number: 2, lap_duration: 90 }),
    ]);
    unmount();
  });

  it("loads every page before marking history ready", async () => {
    const fetchHistory = vi.fn()
      .mockResolvedValueOnce(Response.json({
        events: [{ sequence: 1, topic: "v1/pit", payload: { session_key: 10, date: "2026-07-05T16:00:00Z", driver_number: 1 } }],
        nextCursor: 1, hasMore: true, incomplete: true,
      }))
      .mockResolvedValueOnce(Response.json({
        events: [{ sequence: 2, topic: "v1/pit", payload: { session_key: 10, date: "2026-07-05T16:01:00Z", driver_number: 2 } }],
        nextCursor: 2, hasMore: false, incomplete: false,
      }));
    vi.stubGlobal("fetch", fetchHistory);
    const client = new QueryClient();
    const wrapper = ({ children }: PropsWithChildren) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => useLiveHistory(10, true), { wrapper });
    await waitFor(() => expect(result.current).toBe("incomplete"));
    expect(new URL(fetchHistory.mock.calls[1][0]).searchParams.get("after")).toBe("1");
    expect(client.getQueryData(["pits", 10])).toHaveLength(2);
    unmount();
  });

  it.each([
    [404, "disabled"],
    [503, "unavailable"],
  ] as const)("reports HTTP %i as %s", async (code, expected) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: code })));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = new QueryClient();
    const wrapper = ({ children }: PropsWithChildren) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => useLiveHistory(10, true), { wrapper });
    await waitFor(() => expect(result.current).toBe(expected));
    unmount();
    warning.mockRestore();
  });

  it("ignores an old session response after switching sessions", async () => {
    let resolveOld!: (response: Response) => void;
    const oldResponse = new Promise<Response>((resolve) => { resolveOld = resolve; });
    const fetchHistory = vi.fn()
      .mockReturnValueOnce(oldResponse)
      .mockResolvedValueOnce(Response.json({ events: [], nextCursor: 0, hasMore: false, incomplete: false }));
    vi.stubGlobal("fetch", fetchHistory);
    const client = new QueryClient();
    const wrapper = ({ children }: PropsWithChildren) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, rerender, unmount } = renderHook(({ key }) => useLiveHistory(key, true), {
      wrapper, initialProps: { key: 10 },
    });
    rerender({ key: 11 });
    await waitFor(() => expect(result.current).toBe("ready"));
    await act(async () => {
      resolveOld(Response.json({
        events: [{ sequence: 1, topic: "v1/pit", payload: { session_key: 10, driver_number: 1 } }],
        nextCursor: 1, hasMore: false, incomplete: true,
      }));
      await oldResponse;
    });
    expect(client.getQueryData(["pits", 10])).toBeUndefined();
    expect(result.current).toBe("ready");
    unmount();
  });
});
