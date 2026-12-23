import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionContext, Actor } from "../domain/actions";
import type { Reply } from "../domain/protocol";
import { canUndo, perform, undo } from "../domain/table";
import type { Outcome, Table } from "../domain/table";
import { secureDie, timestamp, uid } from "../domain/rules";
import { DAMAGED_KEY, STORAGE_KEY, loadCampaign } from "../domain/storage";
import { parseCampaign } from "../domain/validate";
import { viewFor } from "../domain/view";
import type { Session } from "../session";
import type { Prefs } from "./usePrefs";

const newContext = (): ActionContext => ({
  id: uid(),
  time: timestamp(),
  die: secureDie,
});

export function useLocalTable(
  prefs: Prefs,
  setPrefs: (changes: Partial<Prefs>) => void,
): Session {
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

  const ownId =
    table.state.characters.find((c) => c.id === prefs.ownId)?.id ||
    table.state.characters[0]?.id ||
    "";
  const { role } = prefs;
  const actor: Actor = {
    role,
    characterId: role === "player" ? ownId || null : null,
  };
  const settle = (outcome: Outcome): Reply => {
    commit(outcome.table);
    return outcome.ok ? { ok: true } : { ok: false, error: outcome.error };
  };
  return {
    state: viewFor(table.state, actor),
    actor,
    canUndo: canUndo(table, actor),
    perform: async (action) => {
      const reply = settle(
        perform(current.current, action, actor, newContext()),
      );
      return reply.ok && action.type === "dice.roll"
        ? { ok: true, roll: current.current.state.rolls[0] }
        : reply;
    },
    undo: async () => settle(undo(current.current, actor)),
    local: {
      saveError,
      damaged,
      discardDamaged: () => {
        localStorage.removeItem(DAMAGED_KEY);
        setDamaged(null);
      },
      ownId,
      setRole: (role) => setPrefs({ role }),
      setOwnId: (ownId) => setPrefs({ ownId }),
    },
  };
}
