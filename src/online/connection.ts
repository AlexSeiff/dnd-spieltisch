import type {
  ClientMessage,
  Reply,
  ServerMessage,
  TableView,
} from "../domain/protocol";
import {
  CLOSED_DELETED,
  CLOSED_INVALID,
  PING,
  PONG,
} from "../domain/protocol";
import type { Seat } from "./seats";

export type Status = "connecting" | "open" | "lost" | "invalid" | "deleted";
type WithoutId<M> = M extends { id: number } ? Omit<M, "id"> : never;

const HEARTBEAT = 20_000;
const PONG_TIMEOUT = 5_000;
const RETRY_MAX = 15_000;
const LOST: Reply = {
  ok: false,
  error:
    "Keine Verbindung zum Tisch. Prüfe nach dem Verbinden, ob dein letzter Schritt angekommen ist.",
};

/** Keeps one seat connected and comes back on its own after an interruption. */
export class Connection {
  private ws: WebSocket | null = null;
  private ready = false;
  private ended = false;
  private attempts = 0;
  private retry = 0;
  private pong = 0;
  private nextId = 1;
  private pending = new Map<number, (reply: Reply) => void>();
  private heartbeat: number;
  private seat: Seat;
  private onView: (view: TableView) => void;
  private onStatus: (status: Status) => void;

  constructor(
    seat: Seat,
    onView: (view: TableView) => void,
    onStatus: (status: Status) => void,
  ) {
    this.seat = seat;
    this.onView = onView;
    this.onStatus = onStatus;
    this.heartbeat = window.setInterval(this.check, HEARTBEAT);
    window.addEventListener("online", this.check);
    document.addEventListener("visibilitychange", this.check);
    this.connect();
  }

  request(message: WithoutId<ClientMessage>): Promise<Reply> {
    if (!this.ready || this.ws?.readyState !== WebSocket.OPEN)
      return Promise.resolve(LOST);
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ ...message, id }));
    return new Promise((done) => this.pending.set(id, done));
  }

  close() {
    this.ended = true;
    window.clearInterval(this.heartbeat);
    window.removeEventListener("online", this.check);
    document.removeEventListener("visibilitychange", this.check);
    this.drop();
  }

  private connect() {
    window.clearTimeout(this.retry);
    this.retry = 0;
    const ws = new WebSocket(
      location.origin.replace(/^http/, "ws") +
        "/api/tables/" +
        this.seat.tableId +
        "/socket",
    );
    this.ws = ws;
    ws.onopen = () =>
      ws.send(JSON.stringify({ type: "join", token: this.seat.token }));
    ws.onmessage = (e) => {
      window.clearTimeout(this.pong);
      this.pong = 0;
      if (e.data === PONG) return;
      const message = JSON.parse(e.data) as ServerMessage;
      if (message.type === "reply") {
        this.pending.get(message.id)?.(message);
        this.pending.delete(message.id);
        return;
      }
      this.ready = true;
      this.attempts = 0;
      this.onView(message);
      this.onStatus("open");
    };
    ws.onclose = (e) => {
      if (e.code !== CLOSED_INVALID && e.code !== CLOSED_DELETED)
        return this.reconnect();
      this.close();
      this.onStatus(e.code === CLOSED_DELETED ? "deleted" : "invalid");
    };
  }

  private drop() {
    window.clearTimeout(this.pong);
    window.clearTimeout(this.retry);
    this.pong = this.retry = 0;
    if (this.ws) {
      this.ws.onclose = this.ws.onmessage = this.ws.onopen = null;
      this.ws.close();
      this.ws = null;
    }
    this.ready = false;
    for (const done of this.pending.values()) done(LOST);
    this.pending.clear();
  }

  private reconnect() {
    this.drop();
    this.onStatus("lost");
    const wait = Math.min(RETRY_MAX, 1000 * 2 ** this.attempts++);
    this.retry = window.setTimeout(() => this.connect(), wait);
  }

  /** A sleeping phone or changed network leaves connections that only look alive. */
  private check = () => {
    if (this.ended || document.hidden) return;
    if (this.retry) this.connect();
    else if (this.ready && !this.pong) {
      this.ws?.send(PING);
      this.pong = window.setTimeout(() => this.reconnect(), PONG_TIMEOUT);
    }
  };
}
