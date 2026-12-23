// Plays against the real server code in Cloudflare's local runtime.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GameAction } from "../../src/domain/actions.ts";
import type {
  ClientMessage,
  Reply,
  ServerMessage,
  TableView,
} from "../../src/domain/protocol.ts";
import { CLOSED_DELETED, CLOSED_INVALID } from "../../src/domain/protocol.ts";
import { initialState } from "../../src/domain/seed.ts";

const PORT = 8799;
const HTTP = "http://127.0.0.1:" + PORT;
const HOST_KEY = "test-code";
const storage = mkdtempSync(join(tmpdir(), "wuerfelwerk-"));
let server: ChildProcess;

async function startServer() {
  mkdirSync("dist-online", { recursive: true });
  server = spawn(
    process.execPath,
    [
      // Not bin/wrangler.js: that is only a launcher and leaves the server running.
      "node_modules/wrangler/wrangler-dist/cli.js",
      ...["dev", "--port", String(PORT), "--ip", "127.0.0.1"],
      // The default debugging port may belong to a running `npm run dev:online`.
      ...["--inspector-port", String(PORT + 1)],
      ...["--var", "HOST_KEY:" + HOST_KEY, "LOCAL_ONLY:1", "--persist-to", storage],
      ...["--log-level", "error", "--show-interactive-dev-session=false"],
    ],
    {
      stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    },
  );
  for (let i = 0; i < 150; i++) {
    try {
      await fetch(HTTP + "/api/nichts");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error("Der Testserver ist nicht gestartet.");
}
async function stopServer() {
  const closed = new Promise((r) => server.once("exit", r));
  server.kill("SIGTERM");
  await closed;
}
before(startServer);
after(async () => {
  await stopServer();
  rmSync(storage, { recursive: true, force: true });
});

const open = (state: unknown = initialState(), key = HOST_KEY) =>
  fetch(HTTP + "/api/tables", {
    method: "POST",
    headers: { "X-Host-Key": key },
    body: JSON.stringify(state),
  });

class Seat {
  view!: TableView;
  closed: Promise<number>;
  private ws: WebSocket;
  private next = 1;
  private replies = new Map<number, (r: Reply) => void>();
  private waiting: { test: (v: TableView) => boolean; done: () => void }[] = [];
  raw = "";
  constructor(tableId: string, token: string) {
    this.ws = new WebSocket(
      HTTP.replace("http", "ws") + "/api/tables/" + tableId + "/socket",
    );
    this.closed = new Promise((r) =>
      this.ws.addEventListener("close", (e) => r(e.code)),
    );
    this.ws.addEventListener("open", () => this.send({ type: "join", token }));
    this.ws.addEventListener("message", (e) => {
      const message = JSON.parse(e.data) as ServerMessage;
      if (message.type === "reply")
        return this.replies.get(message.id)?.(message);
      this.raw = e.data;
      this.view = message;
      this.waiting = this.waiting.filter((w) => {
        if (!w.test(message)) return true;
        w.done();
        return false;
      });
    });
  }
  send(message: ClientMessage) {
    this.ws.send(JSON.stringify(message));
  }
  ask(message: ClientMessage extends infer M ? (M extends { id: number } ? Omit<M, "id"> : never) : never) {
    const id = this.next++;
    const reply = new Promise<Reply>((done, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Keine Antwort auf " + message.type)),
        5000,
      );
      this.replies.set(id, (r) => {
        clearTimeout(timer);
        done(r);
      });
    });
    this.send({ ...message, id } as ClientMessage);
    return reply;
  }
  act(action: GameAction) {
    return this.ask({ type: "act", action });
  }
  until(test: (v: TableView) => boolean): Promise<void> {
    if (this.view && test(this.view)) return Promise.resolve();
    return new Promise((done, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Kein passender Stand: " + test)),
        5000,
      );
      this.waiting.push({
        test,
        done: () => {
          clearTimeout(timer);
          done();
        },
      });
    });
  }
  leave() {
    this.ws.close();
  }
}
async function gather() {
  const { tableId, token } = await (await open()).json();
  const gm = new Seat(tableId, token);
  await gm.until(() => true);
  const sit = async (characterId: string) => {
    const seat = new Seat(tableId, gm.view.invites![characterId]);
    await seat.until(() => true);
    return seat;
  };
  const [aelira, brom, lyra] = await Promise.all(
    ["aelira", "brom", "lyra"].map(sit),
  );
  await gm.until((v) => v.present.length === 4);
  return { tableId, token, gm, aelira, brom, lyra, sit };
}
const participant = (view: TableView, id: string) =>
  view.state.combat.participants.find((p) => p.id === id);

test("Nur mit Eröffnungscode und gültigem Spielstand entsteht ein Tisch", async () => {
  assert.equal((await open(initialState(), "falsch")).status, 403);
  assert.equal((await open(initialState(), "%")).status, 403);
  assert.equal((await open({ schemaVersion: 1 })).status, 400);
  assert.equal((await fetch(HTTP + "/api/tables")).status, 404);
  assert.equal((await fetch(HTTP + "/api/tables/abc/socket")).status, 404);
});

test("Ein SL und drei Spieler spielen einen Kampf", async () => {
  const { gm, aelira, brom, lyra, sit } = await gather();
  // Nothing about the ambush reaches a player.
  for (const seat of [aelira, brom, lyra]) {
    assert.doesNotMatch(seat.raw, /goblin|Hinterhalt|Offene Fäden|invites/i);
    assert.equal(seat.view.actor.role, "player");
  }
  assert.doesNotMatch(brom.raw, /verschwundenen Bruders/);
  assert.match(aelira.raw, /verschwundenen Bruders/);

  assert.ok((await gm.act({ type: "combat.rollInitiative" })).ok);
  assert.ok((await gm.act({ type: "combat.advance" })).ok);
  await aelira.until((v) => v.state.combat.started);
  assert.doesNotMatch(aelira.raw, /goblin/i);
  await gm.act({
    type: "combat.setHidden",
    participantIds: ["goblin-0"],
    hidden: false,
  });
  await lyra.until((v) => !!participant(v, "goblin-0"));
  assert.equal(participant(lyra.view, "goblin-0")!.maxHp, 1);
  assert.equal(participant(lyra.view, "goblin-1"), undefined);

  // The server rolls; everybody sees the same result with its sender.
  const reply = await aelira.act({
    type: "dice.roll",
    formula: "1d20+5",
    label: "Langbogen",
    mode: "normal",
    secret: false,
  });
  assert.ok(reply.ok && reply.roll);
  await brom.until((v) => v.state.rolls.length === 1);
  assert.deepEqual(brom.view.state.rolls[0], reply.roll);
  assert.equal(brom.view.state.rolls[0].by?.name, "Aelira");
  await gm.act({
    type: "dice.roll",
    formula: "1d20",
    label: "Geheim",
    mode: "normal",
    secret: true,
  });
  await gm.until((v) => v.state.rolls.length === 2);
  assert.doesNotMatch(brom.raw, /Geheim/);

  // Foreign heroes, GM actions and invitations stay out of reach.
  assert.equal((await brom.act({ type: "combat.advance" })).ok, false);
  assert.equal(
    (await brom.act({ type: "character.adjustHp", characterId: "lyra", amount: -5 })).ok,
    false,
  );
  assert.equal((await brom.ask({ type: "renewInvite", characterId: "lyra" })).ok, false);
  assert.equal((await brom.ask({ type: "deleteTable" })).ok, false);
  assert.equal((await gm.act(null as never)).ok, false);

  // Simultaneous changes are all kept.
  await Promise.all([
    gm.act({ type: "combat.adjustHp", participantId: "goblin-0", amount: -5 }),
    aelira.act({ type: "character.adjustHp", characterId: "aelira", amount: -4 }),
    brom.act({ type: "token.move", participantId: "hero-brom", x: 0, y: 0 }),
    lyra.act({ type: "character.adjustHp", characterId: "lyra", amount: -2 }),
  ]);
  await gm.until(
    (v) =>
      participant(v, "goblin-0")!.hp === 2 &&
      participant(v, "hero-aelira")!.hp === 20 &&
      participant(v, "hero-brom")!.x === 0 &&
      participant(v, "hero-lyra")!.hp === 13,
  );
  assert.ok((await aelira.ask({ type: "undo" })).ok);
  await brom.until((v) => participant(v, "hero-aelira")!.hp === 24);
  assert.equal(participant(gm.view, "goblin-0")!.hp, 2);

  // One player drops out and comes back to the current state.
  brom.leave();
  await gm.until((v) => !v.present.includes("brom"));
  await gm.act({ type: "combat.adjustHp", participantId: "hero-brom", amount: -9 });
  const back = await sit("brom");
  assert.equal(participant(back.view, "hero-brom")!.hp, 22);
  await gm.until((v) => v.present.includes("brom"));
});

test("Kartenbilder werden einzeln geladen und verborgene nicht verraten", async () => {
  const { gm, aelira } = await gather();
  const image = "data:image/png;base64,iVBORw0KGgo=";
  assert.ok((await gm.act({ type: "map.setImage", mapId: "dungeon", image })).ok);
  await gm.until((v) => !!v.state.atlas?.images.dungeon);
  const address = gm.view.state.atlas!.images.dungeon!;
  assert.doesNotMatch(aelira.raw, /\/images\//);
  const file = await fetch(HTTP + address);
  assert.equal(file.headers.get("Content-Type"), "image/png");
  assert.equal((await file.arrayBuffer()).byteLength, 8);
  await gm.act({ type: "map.setShown", key: "dungeon", shown: true });
  await aelira.until((v) => v.state.atlas?.images.dungeon === address);
  // The largest picture the app accepts.
  const large = "data:image/jpeg;base64," + "A".repeat(2_700_000);
  assert.ok((await gm.act({ type: "map.setImage", mapId: "world", image: large })).ok);
  await aelira.until((v) => !!v.state.atlas?.images.world);
});

test("Erneuerte und falsche Links verlieren den Zugang", async () => {
  const { tableId, gm, aelira, sit } = await gather();
  assert.equal(await new Seat(tableId, "falsch").closed, CLOSED_INVALID);
  assert.equal(await new Seat("0".repeat(64), "falsch").closed.then((c) => c !== 1000), true);
  const old = gm.view.invites!.aelira;
  assert.ok((await gm.ask({ type: "renewInvite", characterId: "aelira" })).ok);
  assert.equal(await aelira.closed, CLOSED_INVALID);
  assert.equal(await new Seat(tableId, old).closed, CLOSED_INVALID);
  await gm.until((v) => v.invites!.aelira !== old);
  assert.equal((await sit("aelira")).view.actor.characterId, "aelira");
});

test("Der Spielstand überlebt einen Neustart, ein aufgelöster Tisch nicht", async () => {
  const { tableId, token, gm } = await gather();
  await gm.act({ type: "campaign.update", changes: { notes: "Merken" } });
  await stopServer();
  await startServer();
  const again = new Seat(tableId, token);
  await again.until((v) => v.state.campaign.notes === "Merken");
  assert.equal(again.view.canUndo, true);
  assert.ok((await again.ask({ type: "undo" })).ok);
  await again.until((v) => v.state.campaign.notes !== "Merken");
  assert.ok((await again.ask({ type: "deleteTable" })).ok);
  assert.equal(await again.closed, CLOSED_DELETED);
  assert.equal(await new Seat(tableId, token).closed, CLOSED_INVALID);
});
