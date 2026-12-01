import { parser, generate } from "mqtt-packet";
import { Buffer } from "node:buffer";

let input: ReadableStreamDefaultController<Uint8Array> | undefined;
export const broker = { connections: 0, topics: [] as string[], refused: false };

export function publish(topic: string, payload: unknown): void {
  input?.enqueue(generate({ cmd: "publish", topic, payload: Buffer.from(JSON.stringify(payload)), qos: 0, dup: false, retain: false }));
}

export function disconnect(): void {
  input?.close();
  input = undefined;
}

export function connect() {
  broker.connections++;
  let closed!: () => void;
  const closedPromise = new Promise<void>((resolve) => { closed = resolve; });
  const decoder = parser();
  const readable = new ReadableStream<Uint8Array>({ start(controller) { input = controller; } });
  decoder.on("packet", (packet) => {
    if (packet.cmd === "connect") {
      input?.enqueue(generate({ cmd: "connack", returnCode: broker.refused ? 5 : 0, sessionPresent: false }));
    } else if (packet.cmd === "subscribe") {
      broker.topics = packet.subscriptions.map((s) => s.topic);
      input?.enqueue(generate({ cmd: "suback", messageId: packet.messageId, granted: packet.subscriptions.map(() => 0) }));
    } else if (packet.cmd === "pingreq") {
      input?.enqueue(generate({ cmd: "pingresp" }));
    }
  });
  return {
    readable,
    writable: new WritableStream<Uint8Array>({ write(bytes) { decoder.parse(Buffer.from(bytes)); } }),
    closed: closedPromise,
    async close() { disconnect(); closed(); },
  };
}
