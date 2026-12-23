import { DurableObject } from "cloudflare:workers";
import type { Actor, ActionContext, GameAction } from "../src/domain/actions.ts";
import type {
  ClientMessage,
  Reply,
  ServerMessage,
} from "../src/domain/protocol.ts";
import {
  CLOSED_DELETED,
  CLOSED_INVALID,
  PING,
  PONG,
} from "../src/domain/protocol.ts";
import { secureDie } from "../src/domain/rules.ts";
import { canUndo, perform, undo } from "../src/domain/table.ts";
import type { Entry, Outcome } from "../src/domain/table.ts";
import type { CampaignState, MapId } from "../src/domain/types.ts";
import { isImageData } from "../src/domain/validate.ts";
import { viewFor } from "../src/domain/view.ts";

const MAX_STATE = 4_000_000;
const MAX_UNDO = 2_000_000;
const MAX_SOCKETS = 60;

/** Tokens of the invitation links. Whoever holds one takes that seat. */
interface Seats {
  gm: string;
  players: Record<string, string>;
}
interface Game {
  state: CampaignState;
  past: Entry[];
  seats: Seats;
}
const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const presence = (actor: Actor) =>
  actor.role === "gm" ? "gm" : actor.characterId;

/** One online table: decides every action, rolls the dice and keeps the campaign. */
export class Table extends DurableObject {
  // Lost whenever the object sleeps; storage is the source.
  private game: Game | null = null;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  open(state: CampaignState): string {
    const seats: Seats = { gm: newToken(), players: {} };
    this.save({ state: this.storeImages(state), past: [], seats });
    return seats.gm;
  }

  async fetch(request: Request): Promise<Response> {
    const image = new URL(request.url).pathname.match(/\/images\/([\w-]+)$/);
    if (image) return this.serveImage(image[1]);
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response(null, { status: 426 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS)
      return new Response(null, { status: 503 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    // Accept first: browsers only learn a reason from a close code.
    if (!this.load()) server.close(CLOSED_INVALID);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    let message: ClientMessage;
    try {
      message = JSON.parse(data as string);
    } catch {
      return ws.close(CLOSED_INVALID);
    }
    const game = this.load();
    const actor = ws.deserializeAttachment() as Actor | null;
    if (!game || (!actor && message?.type !== "join"))
      return ws.close(CLOSED_INVALID);
    if (!actor) {
      const seat = this.seatOf(game.seats, message);
      if (!seat) return ws.close(CLOSED_INVALID);
      ws.serializeAttachment(seat);
      return this.broadcast(game);
    }
    if (message?.type === "join") return;
    const reply = this.handle(game, message, actor);
    // The sender gets the answer first, so it can animate a roll before showing it.
    this.send(ws, { type: "reply", id: message.id, ...reply });
    if (!this.game)
      for (const socket of this.ctx.getWebSockets())
        socket.close(CLOSED_DELETED);
    else if (this.game !== game) this.broadcast(this.game);
  }

  webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1006 || code === 1005 ? 1000 : code);
    } catch {
      // Already closed.
    }
    const game = this.load();
    if (game) this.broadcast(game, ws);
  }

  private handle(game: Game, message: ClientMessage, actor: Actor): Reply {
    const gm = actor.role === "gm";
    try {
      if (message.type === "act") return this.act(game, message.action, actor);
      if (message.type === "undo")
        return this.settle(game, undo(game, actor));
      if (message.type === "renewInvite" && gm) {
        const { characterId } = message;
        if (!game.state.characters.some((c) => c.id === characterId))
          return { ok: false, error: "Diesen Charakter gibt es nicht mehr." };
        this.save({
          ...game,
          seats: {
            ...game.seats,
            players: { ...game.seats.players, [characterId]: newToken() },
          },
        });
        for (const ws of this.ctx.getWebSockets())
          if (
            (ws.deserializeAttachment() as Actor | null)?.characterId ===
            characterId
          )
            ws.close(CLOSED_INVALID);
        return { ok: true };
      }
      if (message.type === "deleteTable" && gm) {
        this.game = null;
        void this.ctx.storage.deleteAll();
        return { ok: true };
      }
    } catch (e) {
      console.error(e);
      return { ok: false, error: "Der Server konnte das nicht ausführen." };
    }
    return { ok: false, error: "Diese Aktion ist nicht möglich." };
  }

  private act(game: Game, action: GameAction, actor: Actor): Reply {
    if (action?.type === "campaign.replace")
      return {
        ok: false,
        error: "Eröffne für einen anderen Spielstand einen neuen Tisch.",
      };
    // The server decides on id, time and dice, never the sender.
    const ctx: ActionContext = {
      id: crypto.randomUUID(),
      time: new Date().toISOString(),
      die: secureDie,
    };
    const outcome = perform(game, action, actor, ctx);
    if (!outcome.ok) return outcome;
    if (action.type === "map.setImage" && action.image) {
      if (!isImageData(action.image))
        return { ok: false, error: "Dieses Bild wird nicht unterstützt." };
      // Store the picture first and repeat the action with its address.
      const reply = this.settle(
        game,
        perform(
          game,
          { ...action, image: this.storeImage(action.image) },
          actor,
          ctx,
        ),
      );
      this.dropUnusedImages();
      return reply;
    }
    const reply = this.settle(game, outcome);
    return reply.ok && action.type === "dice.roll"
      ? { ok: true, roll: outcome.table.state.rolls[0] }
      : reply;
  }

  private settle(game: Game, outcome: Outcome): Reply {
    if (JSON.stringify(outcome.table.state).length > MAX_STATE)
      return { ok: false, error: "Der Spielstand ist zu groß geworden." };
    if (outcome.table !== game)
      this.save({ ...outcome.table, seats: game.seats });
    return outcome.ok ? { ok: true } : { ok: false, error: outcome.error };
  }

  private seatOf(seats: Seats, message: ClientMessage): Actor | null {
    if (message.type !== "join" || typeof message.token !== "string")
      return null;
    if (message.token === seats.gm) return { role: "gm", characterId: null };
    const seat = Object.entries(seats.players).find(
      ([, token]) => token === message.token,
    );
    return seat ? { role: "player", characterId: seat[0] } : null;
  }

  private load(): Game | null {
    const { kv } = this.ctx.storage;
    if (!this.game) {
      const state = kv.get<CampaignState>("state"),
        seats = kv.get<Seats>("seats");
      if (state && seats)
        this.game = { state, seats, past: kv.get<Entry[]>("past") || [] };
    }
    return this.game;
  }

  private save(game: Game) {
    const players = { ...game.seats.players };
    for (const c of game.state.characters) players[c.id] ??= newToken();
    const past = [...game.past];
    while (past.length && JSON.stringify(past).length > MAX_UNDO) past.shift();
    const next: Game = {
      state: game.state,
      past,
      seats: { gm: game.seats.gm, players },
    };
    const { kv } = this.ctx.storage;
    kv.put("state", next.state);
    kv.put("past", next.past);
    if (
      Object.keys(players).some(
        (id) => players[id] !== this.game?.seats.players[id],
      )
    )
      kv.put("seats", next.seats);
    this.game = next;
  }

  // Pictures are stored once and loaded by address, so that not every action resends them.
  private storeImage(data: string): string {
    const id = crypto.randomUUID();
    this.ctx.storage.kv.put("image:" + id, data);
    return "/api/tables/" + this.ctx.id.toString() + "/images/" + id;
  }

  private storeImages(state: CampaignState): CampaignState {
    const store = (image: string) =>
      isImageData(image) ? this.storeImage(image) : null;
    const images: Partial<Record<MapId, string>> = {};
    for (const [id, image] of Object.entries(state.atlas?.images || {})) {
      const address = store(image);
      if (address) images[id as MapId] = address;
    }
    return {
      ...state,
      map: { image: state.map.image && store(state.map.image) },
      ...(state.atlas ? { atlas: { ...state.atlas, images } } : {}),
    };
  }

  private dropUnusedImages() {
    const game = this.load();
    if (!game) return;
    const { kv } = this.ctx.storage;
    // Steps that can still be taken back may bring an older picture back.
    const used = JSON.stringify([game.state.map, game.state.atlas, game.past]);
    for (const key of [...kv.list({ prefix: "image:" })].map(([k]) => k))
      if (!used.includes(key.slice("image:".length))) kv.delete(key);
  }

  private serveImage(id: string): Response {
    const data = this.ctx.storage.kv.get<string>("image:" + id);
    if (!data) return new Response(null, { status: 404 });
    const [head, body] = data.split(";base64,");
    return new Response(
      Uint8Array.from(atob(body), (c) => c.charCodeAt(0)),
      {
        headers: {
          "Content-Type": head.slice("data:".length),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=31536000, immutable",
        },
      },
    );
  }

  private broadcast(game: Game, leaving?: WebSocket) {
    const seats = this.ctx
      .getWebSockets()
      .filter((ws) => ws !== leaving && ws.readyState === WebSocket.OPEN)
      .map((ws) => ({ ws, actor: ws.deserializeAttachment() as Actor | null }));
    const present = [
      ...new Set(seats.flatMap((s) => (s.actor && presence(s.actor)) || [])),
    ];
    for (const { ws, actor } of seats)
      if (actor)
        this.send(ws, {
          type: "view",
          state: viewFor(game.state, actor),
          actor,
          canUndo: canUndo(game, actor),
          present,
          ...(actor.role === "gm" ? { invites: game.seats.players } : {}),
        });
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The connection is gone; the browser reconnects and gets the full view.
    }
  }
}
