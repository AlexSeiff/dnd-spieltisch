import type {
  CampaignState,
  Character,
  Combatant,
  DiceResult,
  Item,
  MapId,
  Role,
} from "./types.ts";
import { CONDITIONS, MAP_IDS } from "./types.ts";
import {
  MAP_COLUMNS,
  MAP_ROWS,
  adjustParticipantHp,
  appendEvent,
  changeHp,
  clamp,
  freeCell,
  nextTurn,
  rollDice,
  rollInitiative,
  withHp,
} from "./rules.ts";
import type { Stamp } from "./rules.ts";
import { heroParticipant } from "./seed.ts";
import {
  isCharacter,
  isItem,
  isMapImage,
  isParticipant,
  validateCampaign,
} from "./validate.ts";
import { VISIBILITY_KEYS } from "./atlas.ts";

/** Who sends an action. The online stage takes this from the login, not from the client. */
export interface Actor {
  role: Role;
  characterId: string | null;
}
/** Id, time and dice come from outside so that a server can decide them. */
export interface ActionContext extends Stamp {
  die: (sides: number) => number;
}
export type CharacterChanges = Partial<Omit<Character, "id" | "inventory">>;

/** Everything that can happen at the table. Plain JSON, so it can travel over a network. */
export type GameAction =
  | {
      type: "campaign.update";
      changes: Partial<CampaignState["campaign"]>;
    }
  | { type: "campaign.replace"; state: CampaignState }
  | { type: "character.create"; character: Character }
  | { type: "character.update"; characterId: string; changes: CharacterChanges }
  | { type: "character.adjustHp"; characterId: string; amount: number }
  | { type: "item.save"; characterId: string; item: Item }
  | { type: "item.remove"; characterId: string; itemId: string }
  | {
      type: "item.adjustQuantity";
      characterId: string;
      itemId: string;
      delta: number;
    }
  | {
      type: "item.setEquipped";
      characterId: string;
      itemId: string;
      equipped: boolean;
    }
  | { type: "combat.rename"; name: string }
  | { type: "combat.advance" }
  | { type: "combat.end" }
  | { type: "combat.rollInitiative" }
  | {
      type: "combat.addMonster";
      monster: Pick<
        Combatant,
        "id" | "name" | "maxHp" | "ac" | "dexterity" | "initiative" | "hidden"
      >;
    }
  | { type: "combat.setHidden"; participantIds: string[]; hidden: boolean }
  | { type: "combat.removeMonster"; participantId: string }
  | { type: "combat.setInitiative"; participantId: string; initiative: number }
  | { type: "combat.adjustHp"; participantId: string; amount: number }
  | { type: "combat.setTempHp"; participantId: string; tempHp: number }
  | {
      type: "combat.setCondition";
      participantId: string;
      condition: string;
      active: boolean;
    }
  | { type: "token.move"; participantId: string; x: number; y: number }
  | { type: "map.setImage"; mapId: MapId; image: string | null }
  | { type: "map.setShown"; key: string; shown: boolean }
  | {
      type: "dice.roll";
      formula: string;
      label: string;
      mode: DiceResult["mode"];
      secret: boolean;
    };

const INVALID = "Diese Aktion enthält ungültige Werte.";
function check(condition: unknown, message = INVALID): asserts condition {
  if (!condition) throw new Error(message);
}
const integer = (n: unknown, min: number, max: number) =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;

/** The character an action touches, or undefined when it is not about one hero. */
function affectedCharacter(
  state: CampaignState,
  action: GameAction,
): string | undefined {
  switch (action.type) {
    case "character.update":
    case "character.adjustHp":
    case "item.save":
    case "item.remove":
    case "item.adjustQuantity":
    case "item.setEquipped":
      return action.characterId;
    case "combat.adjustHp":
    case "combat.setTempHp":
    case "combat.setCondition":
    case "token.move":
      return state.combat.participants.find(
        (p) => p.id === action.participantId,
      )?.characterId;
    default:
      return undefined;
  }
}

/** The GM may do everything; players act for their own hero and roll openly. */
export function mayPerform(
  state: CampaignState,
  action: GameAction,
  actor: Actor,
): boolean {
  if (actor.role === "gm") return true;
  if (action.type === "dice.roll") return !action.secret;
  const target = affectedCharacter(state, action);
  return target !== undefined && target === actor.characterId;
}

const CHARACTER_FIELDS: (keyof CharacterChanges)[] = [
  "name",
  "ancestry",
  "className",
  "level",
  "hp",
  "maxHp",
  "tempHp",
  "ac",
  "speed",
  "gold",
  "stats",
  "proficiencies",
  "notes",
  "color",
];
const CAMPAIGN_FIELDS = ["name", "chapter", "session", "notes"];

function findCharacter(state: CampaignState, id: string): Character {
  const character = state.characters.find((c) => c.id === id);
  check(character, "Diesen Charakter gibt es nicht mehr.");
  return character;
}
function findParticipant(state: CampaignState, id: string): Combatant {
  const participant = state.combat.participants.find((p) => p.id === id);
  check(participant, "Dieser Teilnehmer ist nicht mehr in der Begegnung.");
  return participant;
}
const withCharacter = (state: CampaignState, next: Character) => ({
  ...state,
  characters: state.characters.map((c) => (c.id === next.id ? next : c)),
});
const withParticipant = (state: CampaignState, next: Combatant) => ({
  ...state,
  combat: {
    ...state.combat,
    participants: state.combat.participants.map((p) =>
      p.id === next.id ? next : p,
    ),
  },
});
function updateItem(
  state: CampaignState,
  characterId: string,
  itemId: string,
  update: (item: Item) => Item,
): CampaignState {
  const character = findCharacter(state, characterId);
  check(
    character.inventory.some((i) => i.id === itemId),
    "Diesen Gegenstand gibt es nicht mehr.",
  );
  return withCharacter(state, {
    ...character,
    inventory: character.inventory.map((i) => (i.id === itemId ? update(i) : i)),
  });
}

function updateCharacter(
  state: CampaignState,
  id: string,
  changes: CharacterChanges,
  ctx: ActionContext,
): CampaignState {
  const before = findCharacter(state, id);
  check(
    Object.keys(changes).every((key) =>
      CHARACTER_FIELDS.includes(key as keyof CharacterChanges),
    ),
  );
  const merged = { ...before, ...changes };
  const after = {
    ...merged,
    name: String(merged.name).trim() || "Neuer Held",
    hp: Math.min(merged.hp, merged.maxHp),
  };
  check(isCharacter(after));
  const next = withCharacter(state, after);
  const participant = state.combat.participants.find(
    (p) => p.characterId === id,
  );
  if (!participant) return next;
  const synced = withParticipant(next, {
    ...withHp(participant, after.hp, after.tempHp),
    name: after.name,
    maxHp: after.maxHp,
    ac: after.ac,
    dexterity: after.stats.dexterity,
    color: after.color,
  });
  return state.combat.started && before.hp !== after.hp
    ? {
        ...synced,
        combat: appendEvent(
          synced.combat,
          after.name + " hat jetzt " + after.hp + " TP.",
          ctx,
        ),
      }
    : synced;
}

function removeMonster(state: CampaignState, id: string, ctx: ActionContext) {
  const target = findParticipant(state, id);
  check(target.kind === "monster", "Helden bleiben Teil der Begegnung.");
  let combat =
    state.combat.activeId === id ? nextTurn(state.combat) : state.combat;
  combat = {
    ...combat,
    participants: combat.participants.filter((p) => p.id !== id),
  };
  if (!combat.participants.some((p) => p.id === combat.activeId))
    combat = combat.started
      ? nextTurn({ ...combat, activeId: null })
      : { ...combat, activeId: null };
  return {
    ...state,
    combat: appendEvent(
      combat,
      target.name + " aus der Begegnung entfernt.",
      ctx,
      target.hidden ? null : undefined,
    ),
  };
}

function rollFor(
  state: CampaignState,
  action: Extract<GameAction, { type: "dice.roll" }>,
  actor: Actor,
  ctx: ActionContext,
): CampaignState {
  check(
    typeof action.formula === "string" &&
      typeof action.label === "string" &&
      action.label.length <= 200 &&
      typeof action.secret === "boolean" &&
      ["normal", "advantage", "disadvantage"].includes(action.mode),
  );
  const result: DiceResult = {
    ...rollDice(action.formula, action.mode, ctx.die),
    id: ctx.id,
    label: action.label,
    secret: action.secret,
    time: ctx.time,
    by: {
      role: actor.role,
      characterId: actor.role === "gm" ? null : actor.characterId,
      name:
        actor.role === "gm"
          ? "Spielleiter"
          : state.characters.find((c) => c.id === actor.characterId)?.name ||
            "Spieler",
    },
  };
  return { ...state, rolls: [result, ...state.rolls].slice(0, 100) };
}

/**
 * Applies one action and returns the new state. Throws a message for the user when
 * the actor is not allowed to do it or the values are invalid. Never mutates `state`.
 */
export function applyAction(
  state: CampaignState,
  action: GameAction,
  actor: Actor,
  ctx: ActionContext,
): CampaignState {
  check(
    mayPerform(state, action, actor),
    "Das darf in dieser Runde nur der Spielleiter.",
  );
  switch (action.type) {
    case "campaign.update": {
      const { name, chapter, session, notes } = {
        ...state.campaign,
        ...action.changes,
      };
      check(
        Object.keys(action.changes).every((k) => CAMPAIGN_FIELDS.includes(k)) &&
          [name, chapter].every(
            (t) => typeof t === "string" && t.length <= 150,
          ) &&
          typeof notes === "string" &&
          notes.length <= 100000 &&
          integer(session, 1, 9999),
      );
      return { ...state, campaign: { name, chapter, session, notes } };
    }
    case "campaign.replace":
      return validateCampaign(action.state);
    case "character.create": {
      const character = {
        ...action.character,
        name: String(action.character.name).trim() || "Neuer Held",
        hp: Math.min(action.character.hp, action.character.maxHp),
      };
      check(isCharacter(character));
      check(
        !state.characters.some((c) => c.id === character.id) &&
          !state.combat.participants.some(
            (p) => p.id === "hero-" + character.id,
          ),
      );
      check(
        state.characters.length < 100 && state.combat.participants.length < 200,
        "Mehr Charaktere passen nicht an diesen Tisch.",
      );
      const participant = heroParticipant(
        character,
        freeCell(state.combat.participants, 3, 7),
      );
      check(isParticipant(participant));
      return {
        ...state,
        characters: [...state.characters, character],
        combat: {
          ...state.combat,
          participants: [...state.combat.participants, participant],
        },
      };
    }
    case "character.update":
      return updateCharacter(state, action.characterId, action.changes, ctx);
    case "character.adjustHp": {
      check(integer(action.amount, -100000, 100000));
      const character = findCharacter(state, action.characterId);
      const participant = state.combat.participants.find(
        (p) => p.characterId === character.id,
      );
      return participant
        ? adjustParticipantHp(state, participant.id, action.amount, ctx)
        : withCharacter(state, changeHp(character, action.amount));
    }
    case "item.save": {
      const character = findCharacter(state, action.characterId);
      const item = {
        ...action.item,
        name: String(action.item.name).trim() || "Gegenstand",
      };
      check(isItem(item));
      const exists = character.inventory.some((i) => i.id === item.id);
      check(
        exists || character.inventory.length < 300,
        "Der Rucksack ist voll: höchstens 300 Einträge.",
      );
      return withCharacter(state, {
        ...character,
        inventory: exists
          ? character.inventory.map((i) => (i.id === item.id ? item : i))
          : [...character.inventory, item],
      });
    }
    case "item.remove": {
      const character = findCharacter(state, action.characterId);
      return withCharacter(state, {
        ...character,
        inventory: character.inventory.filter((i) => i.id !== action.itemId),
      });
    }
    case "item.adjustQuantity":
      check(integer(action.delta, -10000, 10000));
      return updateItem(state, action.characterId, action.itemId, (i) => ({
        ...i,
        quantity: clamp(i.quantity + action.delta, 0, 10000),
      }));
    case "item.setEquipped":
      check(typeof action.equipped === "boolean");
      return updateItem(state, action.characterId, action.itemId, (i) => ({
        ...i,
        equipped: action.equipped,
      }));
    case "combat.rename":
      check(typeof action.name === "string" && action.name.length <= 150);
      return { ...state, combat: { ...state.combat, name: action.name } };
    case "combat.advance": {
      const next = nextTurn(state.combat);
      const target = next.participants.find((p) => p.id === next.activeId);
      return {
        ...state,
        combat: appendEvent(
          next,
          target
            ? "Runde " + next.round + ": " + target.name + " ist am Zug."
            : "Keine aktiven Kampfteilnehmer vorhanden.",
          ctx,
          target?.hidden
            ? "Runde " + next.round + ": Der Spielleiter ist am Zug."
            : undefined,
        ),
      };
    }
    case "combat.end":
      return {
        ...state,
        combat: appendEvent(
          { ...state.combat, started: false, activeId: null, round: 1 },
          "Kampf beendet. Trefferpunkte und Zustände bleiben erhalten.",
          ctx,
        ),
      };
    case "combat.rollInitiative":
      return {
        ...state,
        combat: rollInitiative(state.combat, ctx.die, ctx),
      };
    case "combat.addMonster": {
      const { id, name, maxHp, ac, dexterity, initiative, hidden } =
        action.monster;
      const monster: Combatant = {
        id,
        name: String(name).trim() || "Monster",
        kind: "monster",
        hp: maxHp,
        maxHp,
        tempHp: 0,
        ac,
        dexterity,
        initiative,
        conditions: [],
        ...freeCell(state.combat.participants, 8, 2),
        color: "red",
        ...(hidden ? { hidden: true } : {}),
      };
      check(
        isParticipant(monster) &&
          !state.combat.participants.some((p) => p.id === id),
      );
      check(
        state.combat.participants.length < 200,
        "Eine Begegnung fasst höchstens 200 Teilnehmer.",
      );
      return {
        ...state,
        combat: appendEvent(
          {
            ...state.combat,
            participants: [...state.combat.participants, monster],
          },
          monster.name + " tritt der Begegnung bei.",
          ctx,
          hidden ? null : undefined,
        ),
      };
    }
    case "combat.removeMonster":
      return removeMonster(state, action.participantId, ctx);
    case "combat.setHidden": {
      const { participantIds, hidden } = action;
      check(Array.isArray(participantIds) && typeof hidden === "boolean");
      const changed = participantIds
        .map((id) => findParticipant(state, id))
        .filter((p) => !!p.hidden !== hidden);
      check(
        changed.every((p) => p.kind === "monster"),
        "Helden lassen sich nicht verbergen.",
      );
      if (!changed.length) return state;
      const combat = {
        ...state.combat,
        participants: state.combat.participants.map((p) => {
          if (!changed.includes(p)) return p;
          const { hidden: _, ...visible } = p;
          return hidden ? { ...visible, hidden } : visible;
        }),
      };
      return {
        ...state,
        combat:
          !hidden && combat.started
            ? appendEvent(
                combat,
                changed.map((p) => p.name).join(", ") +
                  (changed.length > 1 ? " erscheinen." : " erscheint."),
                ctx,
              )
            : combat,
      };
    }
    case "combat.setInitiative":
      check(integer(action.initiative, -100, 1000));
      return withParticipant(state, {
        ...findParticipant(state, action.participantId),
        initiative: action.initiative,
      });
    case "combat.adjustHp":
      check(integer(action.amount, -100000, 100000));
      findParticipant(state, action.participantId);
      return adjustParticipantHp(
        state,
        action.participantId,
        action.amount,
        ctx,
      );
    case "combat.setTempHp": {
      check(integer(action.tempHp, 0, 100000));
      const target = findParticipant(state, action.participantId);
      const next = withParticipant(state, { ...target, tempHp: action.tempHp });
      return {
        ...next,
        characters: next.characters.map((c) =>
          c.id === target.characterId ? { ...c, tempHp: action.tempHp } : c,
        ),
      };
    }
    case "combat.setCondition": {
      const target = findParticipant(state, action.participantId);
      const { condition, active } = action;
      check(typeof active === "boolean");
      check(!active || CONDITIONS.includes(condition));
      if (target.conditions.includes(condition) === active) return state;
      const next = withParticipant(state, {
        ...target,
        conditions: active
          ? [...target.conditions, condition]
          : target.conditions.filter((c) => c !== condition),
      });
      return {
        ...next,
        combat: appendEvent(
          next.combat,
          target.name + ": " + condition + (active ? "." : " endet."),
          ctx,
          target.hidden ? null : undefined,
        ),
      };
    }
    case "token.move": {
      check(Number.isInteger(action.x) && Number.isInteger(action.y));
      return withParticipant(state, {
        ...findParticipant(state, action.participantId),
        x: clamp(action.x, 0, MAP_COLUMNS - 1),
        y: clamp(action.y, 0, MAP_ROWS - 1),
      });
    }
    case "map.setImage": {
      const { mapId, image } = action;
      check(MAP_IDS.includes(mapId) && (image === null || isMapImage(image)));
      if (mapId === "bridge") return { ...state, map: { image } };
      const images = { ...state.atlas?.images };
      if (image === null) delete images[mapId];
      else images[mapId] = image;
      return { ...state, atlas: { ...state.atlas, images } };
    }
    case "map.setShown": {
      const { key, shown } = action;
      check(VISIBILITY_KEYS.includes(key) && typeof shown === "boolean");
      return {
        ...state,
        atlas: {
          images: {},
          ...state.atlas,
          shown: { ...state.atlas?.shown, [key]: shown },
        },
      };
    }
    case "dice.roll":
      return rollFor(state, action, actor, ctx);
    default:
      throw new Error("Diese Aktion ist unbekannt.");
  }
}
