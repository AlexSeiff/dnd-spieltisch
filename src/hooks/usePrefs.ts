import { useEffect, useState } from "react";
import type { MapId, Role } from "../domain/types";
import { MAP_IDS } from "../domain/types";

/** Personal settings of this tab. They never become part of the shared campaign. */
export interface Prefs {
  role: Role;
  ownId: string;
  mapId: MapId;
  battleGrid: boolean;
}
const PREFS_KEY = "wuerfelwerk.prefs.v1";

function loadPrefs(): Prefs {
  let saved: Partial<Prefs> | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(PREFS_KEY) || "null");
  } catch {
    // Unreadable settings fall back to the defaults.
  }
  return {
    role: saved?.role === "player" ? "player" : "gm",
    ownId: typeof saved?.ownId === "string" ? saved.ownId : "",
    mapId: MAP_IDS.find((id) => id === saved?.mapId) || "world",
    battleGrid: saved?.battleGrid !== false,
  };
}

export function usePrefs() {
  const [prefs, setPrefs] = useState(loadPrefs);
  useEffect(() => {
    try {
      sessionStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Without storage the settings last until the page is reloaded.
    }
  }, [prefs]);
  return [
    prefs,
    (changes: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...changes })),
  ] as const;
}
