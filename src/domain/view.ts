import type { CampaignState, Combatant, MapId } from "./types.ts";
import type { Actor } from "./actions.ts";
import { ATLAS_MAPS, isShown, placeKey } from "./atlas.ts";

/** Players learn that a monster stands or has fallen, but not its values. */
const concealed = (p: Combatant): Combatant => ({
  ...p,
  hp: p.hp > 0 ? 1 : 0,
  maxHp: 1,
  tempHp: 0,
  ac: 0,
  dexterity: 10,
});

/**
 * The part of the campaign an actor may know. The online server sends nothing else,
 * so everything that is secret has to be taken out here and not in a component.
 */
export function viewFor(state: CampaignState, actor: Actor): CampaignState {
  if (actor.role === "gm") return state;
  const { combat } = state;
  const participants = combat.participants
    .filter((p) => !p.hidden)
    .map((p) => (p.kind === "monster" ? concealed(p) : p));
  const keys = ATLAS_MAPS.flatMap((m) =>
    isShown(state, m.id)
      ? [m.id, ...m.places.map((p) => placeKey(m.id, p.id))]
      : [m.id],
  );
  const images = Object.fromEntries(
    Object.entries(state.atlas?.images || {}).filter(([id]) =>
      isShown(state, id),
    ),
  ) as Partial<Record<MapId, string>>;
  return {
    schemaVersion: state.schemaVersion,
    campaign: { ...state.campaign, notes: "" },
    characters: state.characters.map((c) =>
      c.id === actor.characterId
        ? c
        : { ...c, notes: "", inventory: [], gold: 0 },
    ),
    combat: {
      round: combat.round,
      started: combat.started,
      // An encounter's name can give an ambush away.
      name: combat.started ? combat.name : "",
      activeId: participants.some((p) => p.id === combat.activeId)
        ? combat.activeId
        : null,
      participants,
      events: combat.events.flatMap(({ id, text, publicText, time }) =>
        publicText === null ? [] : [{ id, text: publicText ?? text, time }],
      ),
    },
    rolls: state.rolls.filter((r) => !r.secret),
    map: isShown(state, "bridge") ? state.map : { image: null },
    atlas: {
      images,
      shown: Object.fromEntries(keys.map((key) => [key, isShown(state, key)])),
    },
  };
}
