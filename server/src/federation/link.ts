// One connection between the core and a node: JSON messages, one per line, over TLS; requests matched
// to their answers by id; dead connections noticed (see protocol.ts).

import type { TLSSocket } from "node:tls";
import { SILENCE_MS } from "./protocol.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Message = { t: string; [k: string]: any };

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

export class LinkError extends Error {}

export class Link {
  /** Messages other than answers (hello, welcome, ping…). */
  onMessage: (m: Message) => void = () => {};
  /** A request from the other side: its answer, or a thrown error (sent back as one). */
  onRequest: ((op: string, body: unknown) => Promise<unknown>) | null = null;
  onClose: () => void = () => {};
  closed = false;
  lastHeard = Date.now();

  private buffer = "";
  private next = 1;
  private pending = new Map<number, Pending>();
  private watchdog: NodeJS.Timeout;
  readonly socket: TLSSocket;
  private maxLine: number;

  /** `maxLine`: the longest message accepted, in characters; longer, and the connection is closed. */
  constructor(socket: TLSSocket, maxLine: number) {
    this.socket = socket;
    this.maxLine = maxLine;
    socket.setEncoding("utf8");
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15_000);
    socket.on("data", (chunk: string) => this.read(chunk));
    socket.on("error", () => this.close());
    socket.on("close", () => this.close());
    this.watchdog = setInterval(() => {
      if (Date.now() - this.lastHeard > SILENCE_MS) this.close();
    }, 5_000);
    this.watchdog.unref();
  }

  send(m: Message) {
    if (!this.closed && this.socket.writable) this.socket.write(JSON.stringify(m) + "\n");
  }

  /** Asks the other side; rejects with a LinkError when it doesn't answer in time, fails, or the connection drops. */
  request<T>(op: string, body: unknown, timeoutMs: number): Promise<T> {
    if (this.closed) return Promise.reject(new LinkError("not connected"));
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new LinkError(`no answer within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.send({ t: "req", id, op, body });
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.watchdog);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new LinkError("connection lost"));
    }
    this.pending.clear();
    this.socket.destroy();
    this.onClose();
  }

  private read(chunk: string) {
    this.lastHeard = Date.now();
    this.buffer += chunk;
    let end: number;
    while ((end = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 1);
      if (line) this.dispatch(line);
      if (this.closed) return;
    }
    if (this.buffer.length > this.maxLine) this.close();
  }

  private dispatch(line: string) {
    let m: Message;
    try {
      m = JSON.parse(line);
      if (!m || typeof m !== "object" || typeof m.t !== "string") throw new Error();
    } catch {
      this.close();
      return;
    }
    if (m.t === "res") {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.ok) p.resolve(m.body);
      else p.reject(new LinkError(typeof m.error === "string" ? m.error.slice(0, 300) : "failed"));
    } else if (m.t === "req" && this.onRequest) {
      const id = m.id;
      this.onRequest(m.op, m.body).then(
        (body) => this.send({ t: "res", id, ok: true, body }),
        (e) => this.send({ t: "res", id, ok: false, error: e instanceof Error ? e.message : String(e) }),
      );
    } else this.onMessage(m);
  }
}
