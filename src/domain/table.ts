import type { CampaignState } from "./types.ts";
import type { ActionContext, Actor, GameAction } from "./actions.ts";
import { applyAction } from "./actions.ts";
import { diff, join, revert } from "./patch.ts";
import type { Patch } from "./patch.ts";
import { validateCampaign } from "./validate.ts";

const UNDO_STEPS = 30;
const TYPING_PAUSE = 3_000;
const TYPING_MAX = 30_000;

export interface Entry {
  id: string;
  actor: Actor;
  patches: Patch[];
  /** Set for an import, which is taken back as a whole. */
  previous?: CampaignState;
  /** Successive typing in the same text field becomes one step. */
  typing?: { field: string; startedAt: number; lastAt: number };
}
/** The shared state plus what each participant can take back. */
export interface Table {
  state: CampaignState;
  past: Entry[];
}
export type Outcome =
  | { ok: true; table: Table }
  | { ok: false; table: Table; error: string };

const sameActor = (a: Actor, b: Actor) =>
  a.role === b.role && (a.role === "gm" || a.characterId === b.characterId);

/** Rolls and events are a log. They are not part of what an undo restores. */
const undoable = (s: CampaignState) => ({
  campaign: s.campaign,
  characters: s.characters,
  combat: { ...s.combat, events: null },
  map: s.map,
  atlas: s.atlas,
});

function typingField(action: GameAction): string | null {
  if (action.type === "combat.rename") return action.type;
  if (action.type === "campaign.update")
    return action.type + ":" + Object.keys(action.changes).join();
  return null;
}

/** At most UNDO_STEPS per participant, so nobody pushes out someone else's steps. */
function remember(past: Entry[], entry: Entry): Entry[] {
  const own = past.filter((e) => sameActor(e.actor, entry.actor));
  const oldest = own.length >= UNDO_STEPS ? own[0] : null;
  return [...past.filter((e) => e !== oldest), entry];
}

export function perform(
  table: Table,
  action: GameAction,
  actor: Actor,
  ctx: ActionContext,
): Outcome {
  let state: CampaignState;
  try {
    state = applyAction(table.state, action, actor, ctx);
  } catch (e) {
    return {
      ok: false,
      table,
      error:
        e instanceof Error ? e.message : "Die Aktion ist fehlgeschlagen.",
    };
  }
  // Rolls are final: nobody takes back an unlucky one.
  if (action.type === "dice.roll")
    return { ok: true, table: { ...table, state } };
  if (action.type === "campaign.replace")
    return {
      ok: true,
      table: {
        state,
        past: remember(table.past, {
          id: ctx.id,
          actor,
          patches: [],
          previous: table.state,
        }),
      },
    };
  const patches = diff(undoable(table.state), undoable(state));
  if (!patches.length && state.combat.events === table.state.combat.events)
    return { ok: true, table };

  const field = typingField(action),
    now = Date.parse(ctx.time),
    last = table.past.at(-1);
  if (
    field &&
    last?.typing?.field === field &&
    sameActor(last.actor, actor) &&
    now - last.typing.lastAt <= TYPING_PAUSE &&
    now - last.typing.startedAt <= TYPING_MAX
  ) {
    const joined = join(last.patches, patches);
    if (joined)
      return {
        ok: true,
        table: {
          state,
          past: [
            ...table.past.slice(0, -1),
            {
              ...last,
              patches: joined,
              typing: { ...last.typing, lastAt: now },
            },
          ],
        },
      };
  }
  return {
    ok: true,
    table: {
      state,
      past: remember(table.past, {
        id: ctx.id,
        actor,
        patches,
        typing: field ? { field, startedAt: now, lastAt: now } : undefined,
      }),
    },
  };
}

/** The GM takes back the latest step at the table, players only their own. */
const latest = (table: Table, actor: Actor) =>
  table.past.findLast((e) => actor.role === "gm" || sameActor(e.actor, actor));

export const canUndo = (table: Table, actor: Actor) => !!latest(table, actor);

export function undo(table: Table, actor: Actor): Outcome {
  const entry = latest(table, actor);
  if (!entry) return { ok: true, table };
  const past = table.past.filter((e) => e !== entry);
  if (entry.previous)
    return { ok: true, table: { state: entry.previous, past } };
  const restored = revert(undoable(table.state), entry.patches);
  if (restored) {
    const state: CampaignState = {
      ...table.state,
      ...restored,
      combat: {
        ...restored.combat,
        events: table.state.combat.events.filter((e) => e.id !== entry.id),
      },
    };
    if (!restored.atlas) delete state.atlas;
    try {
      return { ok: true, table: { state: validateCampaign(state), past } };
    } catch {
      // The step no longer fits what has happened since.
    }
  }
  return {
    ok: false,
    table: { ...table, past },
    error:
      "Dieser Schritt lässt sich nicht mehr zurücknehmen, weil der Wert inzwischen geändert wurde.",
  };
}
