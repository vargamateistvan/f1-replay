/* global DurableObject, DurableObjectState */
import type { MqttClient } from "mqtt";
import {
  HISTORY, HISTORY_TOPICS, historyConfigured, historyQuery, historyResponse,
  isHistorySession, isRecord, type LiveHistoryEnv,
} from "./liveHistory";
import { HistoryStore, type PendingEvent } from "./liveHistoryStore";
import { createHistoryMqtt, oauthToken, TokenError } from "./liveHistoryMqtt";

/** A single globally named object owns the broker connection, independent of HTTP users. */
export class LiveHistoryCollector implements DurableObject {
  private store: HistoryStore;
  private pending: PendingEvent[] = [];
  private bufferedBytes = 0;
  private client?: MqttClient;
  private connecting?: Promise<void>;
  private ready = false;
  private renewAt = 0;
  private connectDeadline = 0;
  private retryAt = 0;
  private failures = 0;

  constructor(private state: DurableObjectState, private env: LiveHistoryEnv) {
    this.store = new HistoryStore(state.storage);
  }

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/configure" && request.method === "POST") {
      if (!historyConfigured(this.env)) return historyResponse({ error: "Collector disabled" }, 503);
      const sessions: unknown = await request.json();
      const now = Date.now();
      if (!Array.isArray(sessions) || sessions.length > HISTORY.maxSessions ||
          !sessions.every(isHistorySession) || sessions.some((s) => s.is_cancelled ||
            now < Date.parse(s.date_start) - HISTORY.leadMs || now >= Date.parse(s.date_end) + HISTORY.tailMs)) {
        return historyResponse({ error: "Invalid collector calendar" }, 400);
      }
      this.store.configure(sessions, now);
      if (this.ready) this.store.subscribed(now);
      await this.schedule();
      await this.maintain();
      return historyResponse({ configured: true });
    }
    if (request.method !== "GET") return historyResponse({ error: "Method not allowed" }, 405);
    if (!historyConfigured(this.env)) return historyResponse({ error: "Collector unavailable" }, 503);
    const query = historyQuery(new URL(request.url));
    if (!query) return historyResponse({ error: "Invalid session_key or after" }, 400);
    const result = this.store.page(query.session, query.after, Date.now());
    return historyResponse(result.body, result.status);
  }

  async alarm(): Promise<void> {
    // Arm the next wake-up before network/storage work so failed attempts cannot
    // leave the collector permanently asleep after the platform's alarm retries.
    await this.schedule();
    try {
      this.flush();
      this.store.cleanup(Date.now());
      await this.maintain();
    } finally {
      await this.schedule();
    }
  }

  private flush(): void {
    if (!this.pending.length) return;
    this.store.append(this.pending, Date.now());
    this.pending = [];
    this.bufferedBytes = 0;
  }

  private receive(topic: string, bytes: Uint8Array): void {
    if (!(HISTORY_TOPICS as readonly string[]).includes(topic) || bytes.byteLength > HISTORY.maxPayloadBytes) return;
    try {
      const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (!isRecord(payload) || !Number.isSafeInteger(payload.session_key)) return;
      const session = this.store.session(Number(payload.session_key));
      const now = Date.now();
      if (!session || session.collect_until <= now || session.start_ms - HISTORY.leadMs > now) return;
      // Include wrapper/sequence overhead and bound even when storage repeatedly fails.
      const size = bytes.byteLength + 256;
      if (this.bufferedBytes + size > HISTORY.maxBufferedBytes) return;
      this.pending.push({ topic, payload });
      this.bufferedBytes += size;
    } catch {
      // Malformed/oversized messages are intentionally discarded; coverage is
      // always incomplete, including validation, capacity and crash losses.
    }
  }

  private stop(): void {
    const client = this.client;
    this.client = undefined;
    this.ready = false;
    client?.end(true);
  }

  private backoff(minimum = 0): void {
    this.failures++;
    const delay = Math.min(HISTORY.retryMaxMs, HISTORY.flushMs * 2 ** Math.min(this.failures - 1, 5));
    this.retryAt = Date.now() + Math.max(delay, minimum);
  }

  private async maintain(): Promise<void> {
    const now = Date.now();
    if (!historyConfigured(this.env) || !this.store.active(now).length) {
      this.stop();
      return;
    }
    if (this.connecting) return this.connecting;
    if (this.client && !this.ready && now >= this.connectDeadline) {
      this.stop();
      this.backoff();
      return;
    }
    if (this.client && now >= this.renewAt) this.stop();
    if (this.client || now < this.retryAt) return;
    this.connecting = this.open();
    try { await this.connecting; }
    finally { this.connecting = undefined; }
  }

  private async open(): Promise<void> {
    try {
      const { token, renewAt } = await oauthToken(this.env);
      if (!historyConfigured(this.env) || !this.store.active(Date.now()).length) return;
      this.renewAt = renewAt;
      this.connectDeadline = Date.now() + 2 * HISTORY.timeoutMs;
      const client = createHistoryMqtt(this.env, token,
        (topic, bytes) => { if (this.client === client) this.receive(topic, bytes); },
        () => {
          if (this.client !== client) return;
          try {
            this.store.subscribed(Date.now());
            this.ready = true;
            this.failures = 0;
          } catch {
            this.stop();
            this.backoff();
          }
        },
        () => {
          if (this.client !== client) return;
          this.client = undefined;
          this.ready = false;
          this.backoff();
        },
      );
      this.client = client;
    } catch (error) {
      this.backoff(error instanceof TokenError ? error.retryMs : 0);
    }
  }

  private async schedule(): Promise<void> {
    const now = Date.now();
    const active = historyConfigured(this.env) && this.store.active(now).length > 0;
    const expiry = this.store.nextExpiry();
    if (active || this.pending.length) {
      await this.state.storage.setAlarm(now + HISTORY.flushMs);
    } else if (expiry !== undefined) {
      await this.state.storage.setAlarm(Math.max(now + HISTORY.flushMs, expiry));
    } else {
      await this.state.storage.deleteAlarm();
    }
  }
}
