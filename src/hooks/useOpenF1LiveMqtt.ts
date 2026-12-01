import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { MqttClient } from "mqtt";
import {
  LIVE_MQTT_MAX_ROWS,
  OPENF1_MQTT_CONNECT_TIMEOUT_MS,
  OPENF1_MQTT_WSS_URL,
} from "@/constants";
import { lapsQueryKey } from "./queryKeys";

export type MqttPayload = {
  _id?: number | null;
  _key?: string | null;
  session_key?: number;
  date?: string | null;
  date_start?: string | null;
  driver_number?: number | null;
  lap_number?: number | null;
  stint_number?: number | null;
  lap_start?: number | null;
  message?: string | null;
  recording_url?: string | null;
  overtaking_driver_number?: number | null;
  overtaken_driver_number?: number | null;
};

type TopicConfig = {
  topic: string;
  queryKey: readonly [string, number];
  buildKey: (row: MqttPayload) => string;
  buildSortKey: (row: MqttPayload) => number;
  maxRows?: number;
};

function parseTimestampOrMin(date: string | null | undefined): number {
  const ms = Date.parse(date ?? "");
  // Invalid dates sort to the front so they remain oldest in the merge order.
  // REST-backed query data is kept intact, and MQTT-only streams are only trimmed
  // when the cache is still empty.
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

export const TOPIC_TO_QUERY = {
  "v1/position": {
    topic: "v1/position",
    queryKeyName: "positions",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.date}_${row.driver_number}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/intervals": {
    topic: "v1/intervals",
    queryKeyName: "intervals",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.date}_${row.driver_number}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/laps": {
    topic: "v1/laps",
    queryKeyName: "laps",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.driver_number}_${row.lap_number}_${row.date_start}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date_start),
  },
  "v1/race_control": {
    topic: "v1/race_control",
    queryKeyName: "raceControl",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.date}_${row.message}_${row.driver_number ?? -1}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/team_radio": {
    topic: "v1/team_radio",
    queryKeyName: "teamRadio",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.date}_${row.driver_number}_${row.recording_url}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/weather": {
    topic: "v1/weather",
    queryKeyName: "weather",
    buildKey: (row: MqttPayload) => row._key ?? `${row.date}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/overtakes": {
    topic: "v1/overtakes",
    queryKeyName: "overtakes",
    buildKey: (row: MqttPayload) =>
      row._key ??
      `${row.date}_${row.overtaking_driver_number}_${row.overtaken_driver_number}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/pit": {
    topic: "v1/pit",
    queryKeyName: "pits",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.date}_${row.driver_number}`,
    buildSortKey: (row: MqttPayload) => parseTimestampOrMin(row.date),
  },
  "v1/stints": {
    topic: "v1/stints",
    queryKeyName: "stints",
    buildKey: (row: MqttPayload) =>
      row._key ?? `${row.driver_number}_${row.stint_number}`,
    buildSortKey: (row: MqttPayload) => row.lap_start ?? Number.NEGATIVE_INFINITY,
  },
} as const;

export function mergeRows(
  prev: MqttPayload[] | undefined,
  incoming: readonly MqttPayload[],
  config: Pick<TopicConfig, "buildKey" | "buildSortKey">,
): MqttPayload[] {
  const rows = new Map((prev ?? []).map((row) => [config.buildKey(row), row]));
  for (const row of incoming) {
    const key = config.buildKey(row);
    const previous = rows.get(key);
    if (previous?._id != null && row._id != null && previous._id > row._id) continue;
    rows.set(key, { ...previous, ...row });
  }
  return [...rows.values()].sort((a, b) => {
    const aTs = config.buildSortKey(a);
    const bTs = config.buildSortKey(b);
    return aTs === bTs ? 0 : aTs < bTs ? -1 : 1;
  });
}

export function mergeRow(
  prev: MqttPayload[] | undefined,
  incoming: MqttPayload,
  config: Pick<TopicConfig, "buildKey" | "buildSortKey" | "maxRows">,
): MqttPayload[] {
  const existing = prev ?? [];
  const key = config.buildKey(incoming);
  const idx = existing.findIndex((row) => config.buildKey(row) === key);

  const next = [...existing];
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...incoming };
  } else {
    next.push(incoming);
  }

  next.sort((a, b) => {
    const aTs = config.buildSortKey(a);
    const bTs = config.buildSortKey(b);
    if (aTs === bTs) return 0;
    return aTs < bTs ? -1 : 1;
  });

  const maxRows = config.maxRows ?? LIVE_MQTT_MAX_ROWS;
  if (existing.length === 0 && next.length > maxRows) {
    return next.slice(next.length - maxRows);
  }

  return next;
}

function getLiveMqttToken(): string | null {
  return (
    import.meta.env.VITE_OPENF1_MQTT_TOKEN ??
    import.meta.env.VITE_OPENF1_API_KEY ??
    null
  );
}

export function useOpenF1LiveMqtt(
  sessionKey: number | null,
  isLive: boolean,
): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isLive || sessionKey === null) return;

    const token = getLiveMqttToken();
    if (!token) return;

    const url = import.meta.env.VITE_OPENF1_MQTT_WSS_URL ?? OPENF1_MQTT_WSS_URL;
    const username = import.meta.env.VITE_OPENF1_MQTT_USERNAME ?? "f1-replay";

    let client: MqttClient | null = null;
    let cancelled = false;

    // mqtt is large and only needed for live sessions, so load it on demand.
    void import("mqtt")
      .then(({ default: mqtt }) => {
        if (cancelled) return;
        client = mqtt.connect(url, {
          username,
          password: token,
          reconnectPeriod: 5_000,
          connectTimeout: OPENF1_MQTT_CONNECT_TIMEOUT_MS,
          keepalive: 30,
          clean: true,
          protocolVersion: 4,
        });
        attachHandlers(client);
      })
      .catch((err) => {
        console.warn("OpenF1 MQTT client failed to load", err);
      });

    const topics = Object.keys(TOPIC_TO_QUERY);

    function attachHandlers(client: MqttClient) {
      client.on("connect", () => {
        client.subscribe(topics, (err) => {
          if (err) console.warn("OpenF1 MQTT subscribe failed", err);
        });
      });

      client.on("message", (topic, rawMessage) => {
        const config =
          TOPIC_TO_QUERY[topic as keyof typeof TOPIC_TO_QUERY] ?? null;
        if (!config) return;

        let parsed: MqttPayload;
        try {
          parsed = JSON.parse(rawMessage.toString()) as MqttPayload;
        } catch {
          return;
        }

        if (parsed.session_key !== sessionKey) return;

        const queryKey = [config.queryKeyName, sessionKey] as const;
        queryClient.setQueryData(queryKey, (prev) =>
          mergeRow(prev as MqttPayload[] | undefined, parsed, config),
        );

        // Keep the all-driver lap query in sync too.
        if (topic === "v1/laps") {
          queryClient.setQueryData(
            lapsQueryKey(sessionKey, undefined, undefined),
            (prev) =>
              mergeRow(prev as MqttPayload[] | undefined, parsed, config),
          );
        }
      });

      client.on("error", (err) => {
        console.warn("OpenF1 MQTT connection error", err);
      });
    }

    return () => {
      cancelled = true;
      client?.end(true);
    };
  }, [isLive, queryClient, sessionKey]);
}
