import type { CampaignState } from "./types.ts";
import { initialState } from "./seed.ts";
import { MAP_IDS } from "./types.ts";
import { MAX_EVENT_TEXT, shortenEvent } from "./rules.ts";

export const STORAGE_KEY = "wuerfelwerk.campaign.v1";
export const DAMAGED_KEY = STORAGE_KEY + ".damaged";
export const MAX_IMPORT_SIZE = 16_000_000;
type Obj = Record<string, unknown>;
const object = (x: unknown): x is Obj =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const text = (x: unknown, max = 200) =>
  typeof x === "string" && x.length <= max;
const num = (x: unknown, min: number, max: number, integer = true) =>
  typeof x === "number" &&
  Number.isFinite(x) &&
  x >= min &&
  x <= max &&
  (!integer || Number.isInteger(x));
const list = (
  x: unknown,
  max: number,
  valid: (entry: unknown) => boolean,
): x is unknown[] => Array.isArray(x) && x.length <= max && x.every(valid);
const color = (x: unknown) =>
  ["sage", "amber", "violet", "red"].includes(x as string);
const id = (x: unknown) =>
  typeof x === "string" && x.length > 0 && x.length <= 100;
const unique = (xs: unknown[]) =>
  new Set(xs.map((x) => (x as Obj).id)).size === xs.length;
const hp = (x: Obj) =>
  num(x.maxHp, 1, 100000) &&
  num(x.hp, 0, x.maxHp as number) &&
  num(x.tempHp, 0, 100000);
export const isItem = (x: unknown) =>
  object(x) &&
  id(x.id) &&
  text(x.name) &&
  text(x.category) &&
  num(x.quantity, 0, 10000) &&
  num(x.weight, 0, 10000, false) &&
  typeof x.equipped === "boolean" &&
  text(x.description, 5000);
export const isCharacter = (x: unknown) =>
  object(x) &&
  id(x.id) &&
  text(x.name) &&
  text(x.ancestry) &&
  text(x.className) &&
  num(x.level, 1, 20) &&
  hp(x) &&
  num(x.ac, 0, 100) &&
  num(x.speed, 0, 1000, false) &&
  num(x.gold, 0, 1e9, false) &&
  color(x.color) &&
  text(x.notes, 20000) &&
  object(x.stats) &&
  [
    "strength",
    "dexterity",
    "constitution",
    "intelligence",
    "wisdom",
    "charisma",
  ].every((k) => num((x.stats as Obj)[k], 1, 30)) &&
  list(x.proficiencies, 30, (p) => text(p)) &&
  list(x.inventory, 300, isItem) &&
  unique(x.inventory);
export const isParticipant = (x: unknown) =>
  object(x) &&
  id(x.id) &&
  text(x.name) &&
  ["hero", "monster"].includes(x.kind as string) &&
  hp(x) &&
  num(x.ac, 0, 100) &&
  num(x.initiative, -100, 1000) &&
  num(x.dexterity, 1, 30) &&
  list(x.conditions, 30, (p) => text(p)) &&
  num(x.x, 0, 11) &&
  num(x.y, 0, 9) &&
  color(x.color) &&
  (x.characterId === undefined || id(x.characterId));
const time = (x: unknown) =>
  text(x, 50) && Number.isFinite(Date.parse(x as string));
const event = (x: unknown) =>
  object(x) && id(x.id) && text(x.text, MAX_EVENT_TEXT) && time(x.time);
export const isMapImage = (x: unknown) =>
  typeof x === "string" &&
  x.length <= 2_800_000 &&
  new RegExp("^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$").test(x);
const atlas = (x: unknown) =>
  x === undefined ||
  (object(x) &&
    object(x.images) &&
    Object.keys(x.images).length <= 4 &&
    Object.entries(x.images).every(
      ([key, value]) =>
        MAP_IDS.includes(key as import("./types.ts").MapId) && isMapImage(value),
    ));
const roll = (x: unknown) =>
  object(x) &&
  id(x.id) &&
  text(x.formula) &&
  list(x.rolls, 100, (r) => num(r, 1, 1000)) &&
  num(x.total, -10000, 110000) &&
  num(x.modifier, -10000, 10000) &&
  ["normal", "advantage", "disadvantage"].includes(x.mode as string) &&
  num(x.sides, 2, 1000) &&
  text(x.label) &&
  typeof x.secret === "boolean" &&
  time(x.time) &&
  (x.by === undefined ||
    (object(x.by) &&
      ["gm", "player"].includes(x.by.role as string) &&
      (x.by.characterId === null || id(x.by.characterId)) &&
      text(x.by.name)));

export function parseCampaign(raw: string): CampaignState {
  if (raw.length > MAX_IMPORT_SIZE)
    throw new Error("Die Datei ist zu groß. Maximal 16 MB sind erlaubt.");
  let x: unknown;
  try {
    x = JSON.parse(raw);
  } catch {
    throw new Error("Die Datei enthält kein gültiges JSON.");
  }
  return validateCampaign(upgrade(x));
}

/** Brings older version 1 saves into today's shape. Leaves unknown input alone. */
function upgrade(x: unknown): unknown {
  if (!object(x)) return x;
  const next: Obj = { ...x };
  // Map selection and grid used to be shared; they are personal settings now.
  if (object(x.map)) next.map = { image: x.map.image };
  if (object(x.atlas)) next.atlas = { images: x.atlas.images };
  // Earlier versions could write initiative events longer than the limit.
  if (object(x.combat) && Array.isArray(x.combat.events))
    next.combat = {
      ...x.combat,
      events: x.combat.events.map((e) =>
        object(e) && typeof e.text === "string"
          ? { ...e, text: shortenEvent(e.text) }
          : e,
      ),
    };
  return next;
}

export function validateCampaign(x: unknown): CampaignState {
  if (!object(x) || x.schemaVersion !== 1)
    throw new Error(
      "Dieses Spielstandformat wird nicht unterstützt (erwartet: Version 1).",
    );
  const c = x.campaign,
    b = x.combat,
    m = x.map;
  const valid =
    object(c) &&
    text(c.name) &&
    text(c.chapter) &&
    num(c.session, 1, 9999) &&
    text(c.notes, 100000) &&
    list(x.characters, 100, isCharacter) &&
    unique(x.characters) &&
    object(b) &&
    text(b.name) &&
    num(b.round, 1, 100000) &&
    typeof b.started === "boolean" &&
    list(b.participants, 200, isParticipant) &&
    unique(b.participants) &&
    (b.activeId === null ||
      (id(b.activeId) &&
        b.participants.some((p) => (p as Obj).id === b.activeId))) &&
    (!b.started || b.activeId !== null) &&
    list(b.events, 150, event) &&
    list(x.rolls, 100, roll) &&
    object(m) &&
    atlas(x.atlas) &&
    (m.image === null || isMapImage(m.image));
  if (!valid)
    throw new Error(
      "Der Spielstand enthält fehlende oder ungültige Werte. Der aktuelle Stand wurde nicht verändert.",
    );
  const state = x as unknown as CampaignState;
  const heroIds = new Set<string>();
  for (const p of state.combat.participants) {
    if (p.kind === "hero") {
      const hero = state.characters.find((c) => c.id === p.characterId);
      if (
        !hero ||
        heroIds.has(hero.id) ||
        hero.hp !== p.hp ||
        hero.maxHp !== p.maxHp ||
        hero.tempHp !== p.tempHp
      )
        throw new Error(
          "Charaktere und Kampfdaten im Spielstand passen nicht zusammen.",
        );
      heroIds.add(hero.id);
    } else if (p.characterId !== undefined)
      throw new Error("Ein Monster darf keinem Charakter zugeordnet sein.");
  }
  return state;
}

export interface LoadedCampaign {
  state: CampaignState;
  /** An unreadable save that the user can still download. */
  damaged: string | null;
}
export function loadCampaign(): LoadedCampaign {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    return {
      state: raw ? parseCampaign(raw) : initialState(),
      damaged: localStorage.getItem(DAMAGED_KEY),
    };
  } catch {
    try {
      if (raw) localStorage.setItem(DAMAGED_KEY, raw);
    } catch {
      // No room for a copy; the original stays until the next change.
    }
    return { state: initialState(), damaged: raw };
  }
}
