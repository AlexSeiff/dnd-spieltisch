import test from "node:test";
import assert from "node:assert/strict";
import { applyAction } from "../src/domain/actions.ts";
import type { Actor, GameAction } from "../src/domain/actions.ts";
import { canUndo, perform, undo } from "../src/domain/table.ts";
import type { Table } from "../src/domain/table.ts";
import { diff, revert } from "../src/domain/patch.ts";
import { createCharacter, initialState } from "../src/domain/seed.ts";
import { parseCampaign } from "../src/domain/validate.ts";
import { CONDITIONS } from "../src/domain/types.ts";
import { isShown } from "../src/domain/atlas.ts";
import { viewFor } from "../src/domain/view.ts";

const gm: Actor = { role: "gm", characterId: null };
const aelira: Actor = { role: "player", characterId: "aelira" };
const brom: Actor = { role: "player", characterId: "brom" };
let counter = 0;
const context = (ms = counter * 60_000, die = () => 10) => ({
  id: "ctx-" + counter++,
  time: new Date(Date.UTC(2026, 0, 1) + ms).toISOString(),
  die,
});
const start = (): Table => ({ state: initialState(), past: [] });
function play(table: Table, action: GameAction, actor = gm, ms?: number) {
  const outcome = perform(table, action, actor, context(ms));
  assert.ok(outcome.ok, outcome.ok ? "" : outcome.error);
  return outcome.table;
}
const fighter = (table: Table, id: string) =>
  table.state.combat.participants.find((p) => p.id === id)!;
const hit = (participantId: string, amount: number): GameAction => ({
  type: "combat.adjustHp",
  participantId,
  amount,
});
const monster = (id: string, name = id) => ({
  type: "combat.addMonster" as const,
  monster: { id, name, maxHp: 12, ac: 12, dexterity: 10, initiative: 10 },
});

test("Spieler handeln nur für ihren eigenen Helden", () => {
  const state = initialState();
  const forbidden: GameAction[] = [
    hit("hero-brom", 5),
    hit("goblin-0", -5),
    { type: "character.adjustHp", characterId: "brom", amount: -1 },
    { type: "character.update", characterId: "brom", changes: { gold: 0 } },
    { type: "item.remove", characterId: "brom", itemId: "axe" },
    { type: "token.move", participantId: "goblin-0", x: 0, y: 0 },
    { type: "combat.advance" },
    { type: "combat.setInitiative", participantId: "hero-aelira", initiative: 30 },
    { type: "campaign.update", changes: { notes: "" } },
    { type: "campaign.replace", state },
    { type: "map.setImage", mapId: "world", image: null },
    { type: "dice.roll", formula: "1d20", label: "", mode: "normal", secret: true },
  ];
  for (const action of forbidden)
    assert.throws(
      () => applyAction(state, action, aelira, context()),
      /Spielleiter/,
      action.type,
    );
  let table = play(start(), hit("hero-aelira", -3), aelira);
  table = play(table, { type: "token.move", participantId: "hero-aelira", x: 1, y: 1 }, aelira);
  assert.equal(fighter(table, "hero-aelira").hp, 21);
  assert.equal(fighter(table, "hero-aelira").x, 1);
  assert.deepEqual(state, initialState());
});

test("Ungültige oder unbekannte Aktionen verändern nichts", () => {
  const state = initialState();
  const invalid = [
    { type: "gibt.es.nicht" },
    hit("goblin-0", 1.5),
    hit("unbekannt", 1),
    { type: "character.update", characterId: "brom", changes: { inventory: [] } },
    { type: "character.update", characterId: "brom", changes: { level: 21 } },
    { type: "character.create", character: createCharacter("brom") },
    { type: "campaign.update", changes: { session: 0 } },
    { type: "campaign.update", changes: { fremd: 1 } },
    { type: "map.setImage", mapId: "world", image: "https://example.org/a.png" },
    { type: "combat.removeMonster", participantId: "hero-brom" },
    monster("goblin-0"),
  ] as GameAction[];
  for (const action of invalid)
    assert.throws(() => applyAction(state, action, gm, context()), action.type);
  assert.deepEqual(state, initialState());
});

test("Würfe tragen ihren Absender und lassen sich nicht zurücknehmen", () => {
  const roll: GameAction = {
    type: "dice.roll",
    formula: "1d20+3",
    label: "Wahrnehmung",
    mode: "normal",
    secret: false,
  };
  let table = play(start(), roll, aelira);
  assert.deepEqual(table.state.rolls[0].by, {
    role: "player",
    characterId: "aelira",
    name: "Aelira",
  });
  assert.equal(table.state.rolls[0].total, 13);
  assert.equal(canUndo(table, aelira), false);
  table = play(table, { ...roll, secret: true });
  assert.equal(table.state.rolls[0].by?.name, "Spielleiter");
  assert.deepEqual(parseCampaign(JSON.stringify(table.state)), table.state);
});

test("Spieler nehmen nur eigene Schritte zurück, auch wenn danach andere handeln", () => {
  let table = play(start(), hit("hero-aelira", -4), aelira);
  table = play(table, hit("goblin-0", -5));
  table = play(table, { type: "combat.advance" });
  assert.equal(canUndo(table, brom), false);
  const outcome = undo(table, aelira);
  assert.ok(outcome.ok);
  table = outcome.table;
  assert.equal(fighter(table, "hero-aelira").hp, 24);
  assert.equal(table.state.characters[0].hp, 24);
  assert.equal(fighter(table, "goblin-0").hp, 2);
  assert.equal(table.state.combat.started, true);
  assert.ok(!table.state.combat.events.some((e) => /Aelira erleidet/.test(e.text)));
  assert.equal(canUndo(table, aelira), false);
  assert.equal(canUndo(table, gm), true);
});

test("Inzwischen geänderte Werte werden beim Zurücknehmen nicht überschrieben", () => {
  let table = play(start(), hit("hero-aelira", -4), aelira);
  table = play(table, hit("hero-aelira", -6));
  const outcome = undo(table, aelira);
  assert.equal(outcome.ok, false);
  assert.equal(fighter(outcome.table, "hero-aelira").hp, 14);
  assert.equal(canUndo(outcome.table, aelira), false);
  // Lowering the maximum below the current value would be invalid.
  table = play(start(), { type: "character.update", characterId: "aelira", changes: { maxHp: 40 } }, aelira);
  table = play(table, hit("hero-aelira", 20));
  const tooLow = undo(table, aelira);
  assert.equal(tooLow.ok, false);
  assert.equal(tooLow.table.state.characters[0].maxHp, 40);
});

test("Fortlaufendes Tippen ist ein Schritt und verdrängt keine Kampfaktion", () => {
  let table = play(start(), hit("goblin-0", -5));
  const before = table.state.campaign.notes;
  for (let i = 1; i <= 40; i++)
    table = play(
      table,
      { type: "campaign.update", changes: { notes: before + "x".repeat(i) } },
      gm,
      1e9 + i * 100,
    );
  assert.equal(table.past.length, 2);
  table = undo(table, gm).table;
  assert.equal(table.state.campaign.notes, before);
  table = undo(table, gm).table;
  assert.equal(fighter(table, "goblin-0").hp, 7);
});

test("Rückgängig gilt für 30 Schritte je Teilnehmer", () => {
  let table = play(start(), hit("hero-aelira", -1), aelira);
  for (let i = 0; i < 35; i++)
    table = play(table, { type: "token.move", participantId: "goblin-0", x: i % 12, y: 9 });
  assert.equal(canUndo(table, aelira), true);
  assert.equal(table.past.length, 31);
});

test("Import ist als Ganzes rücknehmbar", () => {
  const imported = initialState();
  imported.campaign.name = "Andere Kampagne";
  imported.characters.reverse();
  const before = start();
  const table = play(before, { type: "campaign.replace", state: imported });
  assert.equal(table.state.campaign.name, "Andere Kampagne");
  assert.deepEqual(undo(table, gm).table.state, before.state);
});

test("Bogen bearbeiten überschreibt keinen Schaden aus dem Kampf", () => {
  let table = play(start(), hit("hero-aelira", -10));
  table = play(table, { type: "character.update", characterId: "aelira", changes: { notes: "Neu" } }, aelira);
  assert.equal(table.state.characters[0].hp, 14);
  assert.equal(table.state.characters[0].notes, "Neu");
});

test("TP-Änderungen im Bogen stehen im Kampfverlauf", () => {
  let table = play(start(), { type: "combat.advance" });
  table = play(table, { type: "character.adjustHp", characterId: "aelira", amount: -1 }, aelira);
  assert.match(table.state.combat.events[0].text, /Aelira erleidet 1 Schaden/);
  const events = table.state.combat.events;
  table = play(table, { type: "character.adjustHp", characterId: "aelira", amount: 0 }, aelira);
  assert.equal(table.state.combat.events, events);
});

test("Neue Figuren bekommen eigene Felder", () => {
  let table = start();
  for (let i = 0; i < 40; i++) table = play(table, monster("ork-" + i));
  table = play(table, { type: "character.create", character: createCharacter("neu") });
  const cells = table.state.combat.participants.map((p) => p.x + "/" + p.y);
  assert.equal(new Set(cells).size, cells.length);
});

test("Initiative großer Gruppen bleibt speicherbar", () => {
  let table = start();
  for (let i = 0; i < 60; i++)
    table = play(table, monster("m" + i, "Höhlengoblin-Bogenschütze " + i));
  table = play(table, { type: "combat.rollInitiative" });
  assert.deepEqual(parseCampaign(JSON.stringify(table.state)), table.state);
});

test("Ältere Spielstände werden angepasst statt abgewiesen", () => {
  const old = JSON.parse(JSON.stringify(initialState()));
  old.map.grid = true;
  old.atlas = { activeMapId: "city", images: {} };
  old.combat.events = [
    { id: "lang", text: "x".repeat(1400), time: "2026-10-25T10:00:00.000Z" },
  ];
  const state = parseCampaign(JSON.stringify(old));
  assert.deepEqual(state.map, { image: null });
  assert.deepEqual(state.atlas, { images: {} });
  assert.equal(state.combat.events[0].text.length, 1000);
});

test("Unterschiede lassen sich vollständig zurücknehmen", () => {
  const before = { a: 1, list: [{ id: "1", v: 1 }, { id: "2", v: 2 }, { id: "3", v: 3 }] };
  const after = { b: 2, list: [{ id: "1", v: 9 }, { id: "4", v: 4 }] };
  assert.deepEqual(revert(after, diff(before, after)), before);
  assert.equal(revert({ ...after, b: 3 }, diff(before, after)), null);
});

test("Zufällige Spielverläufe bleiben gültig und vollständig rücknehmbar", () => {
  // Small deterministic generator, so a failure can be repeated.
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const initial = start();
  for (let run = 0; run < 40; run++) {
    let table = initial;
    for (let i = 0; i < 30; i++) {
      const people = table.state.combat.participants,
        who = people[random(people.length)],
        hero = table.state.characters[random(table.state.characters.length)];
      const actions: GameAction[] = [
        hit(who.id, random(60) - 40),
        { type: "combat.advance" },
        { type: "combat.end" },
        { type: "combat.rollInitiative" },
        monster("m" + run + "-" + i),
        { type: "combat.setCondition", participantId: who.id, condition: CONDITIONS[random(CONDITIONS.length)], active: !random(2) },
        { type: "combat.setTempHp", participantId: who.id, tempHp: random(10) },
        { type: "combat.setInitiative", participantId: who.id, initiative: random(30) - 5 },
        { type: "token.move", participantId: who.id, x: random(20) - 4, y: random(20) - 4 },
        { type: "character.update", characterId: hero.id, changes: { maxHp: 1 + random(40), level: 1 + random(20) } },
        { type: "character.adjustHp", characterId: hero.id, amount: random(20) - 10 },
        { type: "character.create", character: createCharacter("c" + run + "-" + i) },
        { type: "item.save", characterId: hero.id, item: { id: "i" + i, name: "Seil", category: "Sonstiges", quantity: 1, weight: 1, equipped: false, description: "" } },
        ...(who.kind === "monster"
          ? [{ type: "combat.removeMonster" as const, participantId: who.id }]
          : []),
      ];
      table = play(table, actions[random(actions.length)]);
      parseCampaign(JSON.stringify(table.state));
    }
    while (canUndo(table, gm)) {
      const outcome = undo(table, gm);
      assert.ok(outcome.ok);
      table = outcome.table;
    }
    assert.deepEqual(table.state, initial.state);
  }
});

test("Verborgenes fehlt in der Spieleransicht vollständig", () => {
  let table = play(start(), { type: "combat.rollInitiative" });
  table = play(table, { type: "combat.setInitiative", participantId: "goblin-0", initiative: 99 });
  table = play(table, { type: "combat.advance" });
  table = play(table, hit("goblin-0", -2));
  table = play(table, { type: "combat.setCondition", participantId: "goblin-1", condition: "Liegend", active: true });
  const secret = JSON.stringify(viewFor(table.state, aelira));
  assert.doesNotMatch(secret, /goblin|Offene Fäden|Streitaxt/i);
  const view = viewFor(table.state, aelira);
  assert.equal(view.combat.activeId, null);
  assert.match(view.combat.events[0].text, /Der Spielleiter ist am Zug/);
  assert.equal(viewFor(table.state, gm), table.state);

  table = play(table, { type: "combat.setHidden", participantIds: ["goblin-0"], hidden: false });
  const shown = viewFor(table.state, aelira).combat;
  const goblin = shown.participants.find((p) => p.id === "goblin-0")!;
  assert.deepEqual([goblin.hp, goblin.maxHp, goblin.ac], [1, 1, 0]);
  assert.equal(shown.activeId, "goblin-0");
  assert.match(shown.events[0].text, /Höhlengoblin 1 erscheint/);
  assert.throws(() =>
    applyAction(table.state, { type: "combat.setHidden", participantIds: ["hero-brom"], hidden: true }, gm, context()),
  );
});

test("Karten und Orte werden einzeln freigegeben", () => {
  const image = "data:image/png;base64,AA==";
  let table = play(start(), { type: "map.setImage", mapId: "dungeon", image });
  assert.equal(viewFor(table.state, aelira).atlas?.images.dungeon, undefined);
  table = play(table, { type: "map.setShown", key: "dungeon", shown: true });
  const view = viewFor(table.state, aelira);
  assert.equal(view.atlas?.images.dungeon, image);
  assert.equal(isShown(view, "dungeon"), true);
  assert.equal(isShown(view, "dungeon/vault"), false);
  assert.deepEqual(parseCampaign(JSON.stringify(table.state)), table.state);
  assert.throws(() =>
    applyAction(table.state, { type: "map.setShown", key: "fremd", shown: true }, gm, context()),
  );
});
