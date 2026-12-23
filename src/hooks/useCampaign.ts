import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionContext, Actor, GameAction } from "../domain/actions";
import { canUndo, perform, undo } from "../domain/table";
import type { Outcome, Table } from "../domain/table";
import { secureDie, timestamp, uid } from "../domain/rules";
import {
  DAMAGED_KEY,
  STORAGE_KEY,
  loadCampaign,
  parseCampaign,
} from "../domain/storage";

const newContext = (): ActionContext => ({
  id: uid(),
  time: timestamp(),
  die: secureDie,
});

export function useCampaign() {
  const [loaded] = useState(loadCampaign);
  const [table, setTable] = useState<Table>({ state: loaded.state, past: [] });
  const [damaged, setDamaged] = useState(loaded.damaged);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Always the newest table, also for several actions within one event.
  const current = useRef(table);
  const lastSaved = useRef(table.state);

  const commit = useCallback((next: Table) => {
    current.current = next;
    setTable(next);
  }, []);
  const settle = (outcome: Outcome) => {
    commit(outcome.table);
    return outcome;
  };

  useEffect(() => {
    if (table.state === lastSaved.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(table.state));
      lastSaved.current = table.state;
      setSaveError(null);
    } catch {
      setSaveError(
        "Speichern im Browser fehlgeschlagen. Bitte exportiere deinen Spielstand als Sicherung.",
      );
    }
  }, [table.state]);

  // Another tab at the same table saved: take over its state instead of overwriting it.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      if (lastSaved.current !== current.current.state) return;
      try {
        const state = parseCampaign(e.newValue);
        lastSaved.current = state;
        commit({ ...current.current, state });
      } catch {
        // Written by an incompatible version; keep what this tab has.
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [commit]);

  return {
    state: table.state,
    canUndo: (actor: Actor) => canUndo(table, actor),
    saveError,
    damaged,
    discardDamaged: () => {
      localStorage.removeItem(DAMAGED_KEY);
      setDamaged(null);
    },
    perform: (action: GameAction, actor: Actor) =>
      settle(perform(current.current, action, actor, newContext())),
    undo: (actor: Actor) => settle(undo(current.current, actor)),
  };
}
