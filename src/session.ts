import type { Actor, GameAction } from "./domain/actions";
import type { Reply } from "./domain/protocol";
import type { CampaignState, Role } from "./domain/types";

/** What the interface needs from a table, no matter where the table is kept. */
export interface Session {
  /** Reduced to what `actor` may know. */
  state: CampaignState;
  actor: Actor;
  canUndo: boolean;
  perform: (action: GameAction) => Promise<Reply>;
  undo: () => Promise<Reply>;
  local?: {
    saveError: string | null;
    damaged: string | null;
    discardDamaged: () => void;
    ownId: string;
    setRole: (role: Role) => void;
    setOwnId: (id: string) => void;
  };
  online?: {
    tableId: string;
    connected: boolean;
    present: string[];
    invites: Record<string, string>;
    renewInvite: (characterId: string) => Promise<Reply>;
    deleteTable: () => Promise<Reply>;
  };
}
