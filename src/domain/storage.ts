import type { CampaignState } from "./types.ts";
import { initialState } from "./seed.ts";
import { parseCampaign } from "./validate.ts";

export const STORAGE_KEY = "wuerfelwerk.campaign.v1";
export const DAMAGED_KEY = STORAGE_KEY + ".damaged";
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
