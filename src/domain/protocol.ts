import type { CampaignState, DiceResult } from "./types.ts";
import type { Actor, GameAction } from "./actions.ts";

/** Messages between a browser and an online table. */
export type ClientMessage =
  | { type: "join"; token: string }
  | { type: "act"; id: number; action: GameAction }
  | { type: "undo"; id: number }
  | { type: "renewInvite"; id: number; characterId: string }
  | { type: "deleteTable"; id: number };

export type Reply =
  | { ok: true; roll?: DiceResult }
  | { ok: false; error: string };

export interface TableView {
  /** Already reduced to what this actor may know. */
  state: CampaignState;
  actor: Actor;
  canUndo: boolean;
  /** Who is connected: "gm" or character ids. */
  present: string[];
  /** Invitation tokens by character id. The GM only. */
  invites?: Record<string, string>;
}
export type ServerMessage =
  | ({ type: "view" } & TableView)
  | ({ type: "reply"; id: number } & Reply);

/** Close codes after which reconnecting is pointless. */
export const CLOSED_INVALID = 4001;
export const CLOSED_DELETED = 4002;

export const PING = "ping";
export const PONG = "pong";
