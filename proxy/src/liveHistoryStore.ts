/* global SqlStorage, DurableObjectStorage */
import { HISTORY, type HistoryEvent, type HistorySession } from "./liveHistory";

export type PendingEvent = Omit<HistoryEvent, "sequence">;
interface SessionRow {
  [column: string]: number;
  session_key: number;
  start_ms: number;
  end_ms: number;
  collect_until: number;
  expires_at: number;
  next_sequence: number;
  bytes: number;
  subscribed: number;
}

const PAGE_BYTES = 256_000;

/** One SQLite row per batch, not per MQTT update (SQLite writes are metered per row). */
export class HistoryStore {
  private sql: SqlStorage;

  constructor(private storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS history_sessions (
      session_key INTEGER PRIMARY KEY, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
      collect_until INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      next_sequence INTEGER NOT NULL DEFAULT 1, bytes INTEGER NOT NULL DEFAULT 0,
      subscribed INTEGER NOT NULL DEFAULT 0
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS history_batches (
      session_key INTEGER NOT NULL, first_sequence INTEGER NOT NULL,
      last_sequence INTEGER NOT NULL, bytes INTEGER NOT NULL, events TEXT NOT NULL,
      PRIMARY KEY (session_key, first_sequence)
    )`);
  }

  session(key: number): SessionRow | undefined {
    return this.sql.exec<SessionRow>("SELECT * FROM history_sessions WHERE session_key = ?", key).toArray()[0];
  }

  configure(sessions: HistorySession[], now: number): void {
    this.storage.transactionSync(() => {
      this.cleanup(now);
      this.sql.exec("UPDATE history_sessions SET collect_until = MIN(collect_until, ?)", now);
      for (const session of sessions) {
        if (!this.session(session.session_key) &&
            this.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM history_sessions").one().count >= HISTORY.maxSessions) {
          throw new Error("Live history session capacity reached");
        }
        const start = Date.parse(session.date_start);
        const end = Date.parse(session.date_end);
        this.sql.exec(`INSERT INTO history_sessions (session_key, start_ms, end_ms, collect_until, expires_at)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT(session_key) DO UPDATE SET
          start_ms = excluded.start_ms, end_ms = excluded.end_ms,
          collect_until = excluded.collect_until, expires_at = excluded.expires_at`,
        session.session_key, start, end, end + HISTORY.tailMs, end + HISTORY.retentionMs);
      }
    });
  }

  active(now: number): SessionRow[] {
    return this.sql.exec<SessionRow>(
      "SELECT * FROM history_sessions WHERE start_ms <= ? AND collect_until > ?",
      now + HISTORY.leadMs, now,
    ).toArray();
  }

  subscribed(now: number): void {
    this.sql.exec("UPDATE history_sessions SET subscribed = 1 WHERE collect_until > ?", now);
  }

  append(events: PendingEvent[], now: number): void {
    this.storage.transactionSync(() => {
      const groups = new Map<number, PendingEvent[]>();
      for (const event of events) {
        const key = Number(event.payload.session_key);
        const group = groups.get(key) ?? [];
        group.push(event);
        groups.set(key, group);
      }
      for (const [key, pending] of groups) {
        const session = this.session(key);
        if (!session || session.expires_at <= now) continue;
        let next = session.next_sequence;
        let total = session.bytes;
        let batch: HistoryEvent[] = [];
        let bytes = 2;
        const save = () => {
          if (!batch.length) return;
          const json = JSON.stringify(batch);
          const size = new TextEncoder().encode(json).byteLength;
          this.sql.exec("INSERT INTO history_batches VALUES (?, ?, ?, ?, ?)",
            key, batch[0].sequence, batch[batch.length - 1].sequence, size, json);
          total += size;
          batch = [];
          bytes = 2;
        };
        for (const event of pending) {
          const row = { ...event, sequence: next++ };
          const size = new TextEncoder().encode(JSON.stringify(row)).byteLength + 1;
          if (bytes + size > HISTORY.maxBatchBytes) save();
          batch.push(row);
          bytes += size;
        }
        save();
        while (total > HISTORY.maxSessionBytes) {
          const oldest = this.sql.exec<{ first_sequence: number; bytes: number }>(
            "SELECT first_sequence, bytes FROM history_batches WHERE session_key = ? ORDER BY first_sequence LIMIT 1", key,
          ).one();
          this.sql.exec("DELETE FROM history_batches WHERE session_key = ? AND first_sequence = ?", key, oldest.first_sequence);
          total -= oldest.bytes;
        }
        this.sql.exec("UPDATE history_sessions SET next_sequence = ?, bytes = ? WHERE session_key = ?", next, total, key);
      }
    });
  }

  page(key: number, after: number, now: number): { status: number; body: unknown } {
    const session = this.session(key);
    if (!session) return { status: 503, body: { error: "No live history coverage available" } };
    if (session.expires_at <= now) return { status: 410, body: { error: "Live history expired" } };
    if (after >= session.next_sequence) return { status: 409, body: { error: "Cursor ahead of live history" } };
    if (!session.subscribed && session.next_sequence === 1) {
      return { status: 503, body: { error: "Collector has not established coverage" } };
    }
    const events: HistoryEvent[] = [];
    let bytes = 0;
    outer: for (const row of this.sql.exec<{ events: string }>(
      `SELECT events FROM history_batches WHERE session_key = ? AND last_sequence > ?
       ORDER BY first_sequence LIMIT ?`, key, after, HISTORY.pageSize + 1,
    )) {
      for (const event of JSON.parse(row.events) as HistoryEvent[]) {
        if (event.sequence <= after) continue;
        const size = new TextEncoder().encode(JSON.stringify(event)).byteLength;
        if (events.length && (events.length >= HISTORY.pageSize || bytes + size > PAGE_BYTES)) break outer;
        events.push(event);
        bytes += size;
      }
    }
    const nextCursor = events.at(-1)?.sequence ?? after;
    return { status: 200, body: {
      events, nextCursor, hasMore: nextCursor < session.next_sequence - 1,
      // MQTT has no replay or contiguous per-topic offset. Even a healthy connection
      // cannot certify full coverage; never advertise this opportunistic log as complete.
      incomplete: true,
    } };
  }

  cleanup(now: number): void {
    this.sql.exec("DELETE FROM history_batches WHERE session_key IN (SELECT session_key FROM history_sessions WHERE expires_at <= ?)", now);
    this.sql.exec("DELETE FROM history_sessions WHERE expires_at <= ?", now);
  }

  nextExpiry(): number | undefined {
    return this.sql.exec<{ expiry: number | null }>("SELECT MIN(expires_at) AS expiry FROM history_sessions").one().expiry ?? undefined;
  }
}
