import { connect } from "cloudflare:sockets";
import { Duplex } from "node:stream";
import { Buffer } from "node:buffer";
import { MqttClient } from "mqtt";
import { HISTORY, HISTORY_TOPICS, isRecord, type LiveHistoryEnv } from "./liveHistory";

/** MQTT.js handles framing/keepalive/subscriptions; this only adapts workerd TLS streams. */
export function mqttTlsStream(): Duplex {
  const socket = connect({ hostname: "mqtt.openf1.org", port: 8883 }, { secureTransport: "on", allowHalfOpen: false });
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  let reading = false;
  const stream = new Duplex({
    read() {
      if (reading) return;
      reading = true;
      void (async () => {
        try {
          while (true) {
            const result = await reader.read();
            if (result.done) { stream.push(null); stream.destroy(); break; }
            if (!stream.push(Buffer.from(result.value))) break;
          }
        } catch { stream.destroy(new Error("MQTT transport failed")); }
        finally { reading = false; }
      })();
    },
    write(chunk: Uint8Array, _encoding, callback) {
      void writer.write(chunk).then(() => callback(), () => callback(new Error("MQTT transport failed")));
    },
    destroy(_error, callback) {
      void socket.close().catch(() => undefined);
      callback();
    },
  });
  void socket.closed.then(
    () => stream.destroy(),
    () => stream.destroy(new Error("MQTT transport closed")),
  );
  return stream;
}

export async function oauthToken(env: LiveHistoryEnv): Promise<{ token: string; renewAt: number }> {
  const response = await fetch("https://api.openf1.org/token", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(HISTORY.timeoutMs),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username: env.OPENF1_USERNAME!, password: env.OPENF1_PASSWORD! }),
  });
  if (!response.ok) {
    const retry = response.headers.get("Retry-After");
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : NaN;
    const date = retry ? Date.parse(retry) - Date.now() : NaN;
    await response.body?.cancel();
    throw new TokenError(Math.max(HISTORY.flushMs, seconds || date || 0));
  }
  const body: unknown = await response.json();
  if (!isRecord(body) || typeof body.access_token !== "string" || !body.access_token ||
      !Number.isFinite(Number(body.expires_in)) || Number(body.expires_in) <= 120) {
    throw new Error("Invalid OpenF1 token response");
  }
  return {
    token: body.access_token,
    renewAt: Date.now() + Number(body.expires_in) * 1000 - HISTORY.renewBeforeMs,
  };
}

export class TokenError extends Error {
  constructor(readonly retryMs: number) { super("OpenF1 authentication unavailable"); }
}

export function createHistoryMqtt(
  env: LiveHistoryEnv, token: string,
  onMessage: (topic: string, payload: Uint8Array) => void,
  onSubscribed: () => void, onClosed: () => void,
): MqttClient {
  const client = new MqttClient(() => mqttTlsStream(), {
    protocolVersion: 4, username: env.OPENF1_USERNAME, password: token,
    clientId: `f1-replay-history-${crypto.randomUUID()}`,
    clean: true, reconnectPeriod: 0, connectTimeout: HISTORY.timeoutMs,
    keepalive: 30, resubscribe: false,
    timerVariant: "native",
  });
  client.on("connect", () => {
    client.subscribe([...HISTORY_TOPICS], { qos: 0 }, (error, granted) => {
      if (error || !granted || granted.length !== HISTORY_TOPICS.length || granted.some((g) => g.qos > 2)) {
        client.end(true);
        return;
      }
      onSubscribed();
    });
  });
  client.on("message", (topic, payload) => onMessage(topic, payload));
  // Never log MQTT errors: library errors can include authentication material.
  client.on("error", () => client.end(true));
  client.on("close", onClosed);
  return client;
}
