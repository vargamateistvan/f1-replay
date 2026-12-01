import { useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { LIVE_HISTORY_POLL_MS } from "@/constants";
import { lapsQueryKey } from "./queryKeys";
import { mergeRows, TOPIC_TO_QUERY, type MqttPayload } from "./useOpenF1LiveMqtt";

type Topic = keyof typeof TOPIC_TO_QUERY;
type Status = "loading" | "disabled" | "ready" | "incomplete" | "unavailable";
type History = Map<Topic, MqttPayload[]>;

interface HistoryPage {
  events: { sequence: number; topic: Topic; payload: MqttPayload }[];
  nextCursor: number;
  hasMore: boolean;
  incomplete: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPayload(value: unknown): value is MqttPayload {
  if (!isRecord(value) || typeof value.session_key !== "number") return false;
  const strings = ["_key", "date", "date_start", "message", "recording_url"];
  const numbers = ["_id", "driver_number", "lap_number", "stint_number", "lap_start",
    "overtaking_driver_number", "overtaken_driver_number"];
  return strings.every((key) => value[key] == null || typeof value[key] === "string") &&
    numbers.every((key) => value[key] == null || typeof value[key] === "number");
}

export function parseHistoryPage(value: unknown, sessionKey: number, after: number): HistoryPage {
  if (!isRecord(value) || !Array.isArray(value.events) ||
      typeof value.nextCursor !== "number" || !Number.isSafeInteger(value.nextCursor) ||
      value.nextCursor < after || typeof value.hasMore !== "boolean" ||
      typeof value.incomplete !== "boolean") {
    throw new Error("Invalid live history response");
  }
  let sequence = after;
  const events: HistoryPage["events"] = [];
  for (const event of value.events) {
    if (!isRecord(event) || typeof event.sequence !== "number" ||
        !Number.isSafeInteger(event.sequence) || event.sequence <= sequence ||
        typeof event.topic !== "string" || !Object.hasOwn(TOPIC_TO_QUERY, event.topic) ||
        !isPayload(event.payload) || event.payload.session_key !== sessionKey) {
      throw new Error("Invalid live history event");
    }
    sequence = event.sequence;
    events.push({ sequence, topic: event.topic as Topic, payload: event.payload });
  }
  if (sequence > value.nextCursor || (value.hasMore && value.nextCursor === after)) {
    throw new Error("Invalid live history cursor");
  }
  return { events, nextCursor: value.nextCursor, hasMore: value.hasMore, incomplete: value.incomplete };
}

function applyHistory(client: QueryClient, sessionKey: number, history: History): void {
  for (const [topic, rows] of history) {
    const config = TOPIC_TO_QUERY[topic];
    const mergeConfig = {
      ...config,
      buildKey: (row: MqttPayload) => historyIdentity(topic, row) ?? config.buildKey(row),
    };
    client.setQueryData<MqttPayload[]>([config.queryKeyName, sessionKey], (prev) =>
      mergeRows(prev, rows, mergeConfig));
    if (topic === "v1/laps") {
      client.setQueryData<MqttPayload[]>(lapsQueryKey(sessionKey, undefined, undefined), (prev) =>
        mergeRows(prev, rows, mergeConfig));
    }
  }
}

function historyIdentity(topic: Topic, row: MqttPayload): string | null {
  let parts: (string | number | null | undefined)[];
  switch (topic) {
    case "v1/laps": parts = [row.driver_number, row.lap_number]; break;
    case "v1/stints": parts = [row.driver_number, row.stint_number]; break;
    case "v1/race_control":
      if (row.date == null || row.message == null) return null;
      return JSON.stringify([row.date, row.message, row.driver_number ?? null]);
    case "v1/team_radio": parts = [row.date, row.driver_number, row.recording_url]; break;
    case "v1/overtakes": parts = [row.date, row.overtaking_driver_number, row.overtaken_driver_number]; break;
    case "v1/weather": parts = [row.date]; break;
    default: parts = [row.date, row.driver_number];
  }
  return parts.some((part) => part == null) ? null : JSON.stringify(parts);
}

export function useLiveHistory(sessionKey: number | null, isLive: boolean): Status {
  const client = useQueryClient();
  const [state, setState] = useState<{ sessionKey: number | null; status: Status }>({
    sessionKey: null,
    status: "disabled",
  });

  useEffect(() => {
    if (!isLive || sessionKey === null) {
      setState({ sessionKey, status: "disabled" });
      return;
    }
    setState({ sessionKey, status: "loading" });
    const selectedSessionKey = sessionKey;
    const setStatus = (status: Status) => setState({ sessionKey: selectedSessionKey, status });
    const base = (import.meta.env.VITE_OPENF1_API_BASE as string | undefined) ??
      "https://proxy.f1replay.app/v1";
    const url = new URL("/live-history", base);
    const controller = new AbortController();
    const history: History = new Map();
    let cursor = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success" || event.action.manual) return;
      const key = event.query.queryKey;
      if (key[1] !== selectedSessionKey) return;
      const topic = (Object.keys(TOPIC_TO_QUERY) as Topic[]).find((name) =>
        TOPIC_TO_QUERY[name].queryKeyName === key[0]);
      if (!topic || !history.has(topic)) return;
      applyHistory(client, selectedSessionKey, new Map([[topic, history.get(topic)!]]));
    });

    async function refresh() {
      try {
        let more = true;
        let incomplete = false;
        while (more) {
          url.searchParams.set("session_key", String(selectedSessionKey));
          url.searchParams.set("after", String(cursor));
          const response = await fetch(url, { signal: controller.signal });
          if (response.status === 404) {
            if (!cancelled) setStatus("disabled");
            return;
          }
          if (!response.ok) throw new Error(`Live history HTTP ${response.status}`);
          const page = parseHistoryPage(await response.json(), selectedSessionKey, cursor);
          if (cancelled) return;
          const batch: History = new Map();
          for (const { topic, payload } of page.events) {
            const rows = batch.get(topic) ?? [];
            rows.push(payload);
            batch.set(topic, rows);
          }
          for (const [topic, rows] of batch) {
            history.set(topic, mergeRows(history.get(topic), rows, TOPIC_TO_QUERY[topic]));
          }
          cursor = page.nextCursor;
          incomplete ||= page.incomplete;
          more = page.hasMore;
        }
        applyHistory(client, selectedSessionKey, history);
        if (!cancelled) setStatus(incomplete ? "incomplete" : "ready");
      } catch (error) {
        if (cancelled) return;
        console.warn("Live event history unavailable", error);
        setStatus("unavailable");
      }
      if (!cancelled) timer = setTimeout(refresh, LIVE_HISTORY_POLL_MS);
    }

    void refresh();
    return () => {
      cancelled = true;
      unsubscribe();
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [client, isLive, sessionKey]);

  if (!isLive || sessionKey === null) return "disabled";
  return state.sessionKey === sessionKey ? state.status : "loading";
}
