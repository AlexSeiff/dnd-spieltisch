import type { CampaignState, Role } from "../domain/types";

/** Only the build for the Cloudflare server offers online tables. */
export const ONLINE = !!import.meta.env.VITE_ONLINE;

/** A place at an online table. The token is the key to it. */
export interface Seat {
  tableId: string;
  token: string;
}
export interface KnownSeat extends Seat {
  name: string;
  role: Role;
}
const CURRENT = "wuerfelwerk.seat.v1";
const KNOWN = "wuerfelwerk.seats.v1";
const LINK = /^#tisch=([0-9a-f]{64})\.([0-9a-f]{32})$/;

export const inviteLink = ({ tableId, token }: Seat) =>
  location.origin + location.pathname + "#tisch=" + tableId + "." + token;

function read<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) || "null");
  } catch {
    return null;
  }
}

/** Takes the seat from an invitation link, or the one this tab already has. */
export function currentSeat(): Seat | null {
  if (!ONLINE) return null;
  const link = location.hash.match(LINK);
  if (!link) return read<Seat>(sessionStorage, CURRENT);
  const seat = { tableId: link[1], token: link[2] };
  sessionStorage.setItem(CURRENT, JSON.stringify(seat));
  // The link is a key: keep it out of sight when someone shares the screen.
  history.replaceState(null, "", location.pathname + location.search);
  return seat;
}
export function takeSeat({ tableId, token }: Seat) {
  sessionStorage.setItem(CURRENT, JSON.stringify({ tableId, token }));
  location.reload();
}
export function leaveSeat() {
  sessionStorage.removeItem(CURRENT);
  location.reload();
}

export const knownSeats = () => read<KnownSeat[]>(localStorage, KNOWN) || [];
function storeSeats(seats: KnownSeat[]) {
  try {
    localStorage.setItem(KNOWN, JSON.stringify(seats.slice(0, 10)));
  } catch {
    // The invitation link still works.
  }
}
export function rememberSeat(seat: KnownSeat) {
  storeSeats([seat, ...knownSeats().filter((s) => s.token !== seat.token)]);
}
export function forgetSeat(token: string) {
  storeSeats(knownSeats().filter((s) => s.token !== token));
}

export async function openTable(
  state: CampaignState,
  hostKey: string,
): Promise<Seat> {
  let response: Response;
  try {
    response = await fetch("/api/tables", {
      method: "POST",
      headers: { "X-Host-Key": encodeURIComponent(hostKey) },
      body: JSON.stringify(state),
    });
  } catch {
    throw new Error("Der Server ist nicht erreichbar.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.token)
    throw new Error(body?.error || "Der Tisch konnte nicht eröffnet werden.");
  return body;
}

async function loadPicture(image: string): Promise<string> {
  if (!image.startsWith("/")) return image;
  const response = await fetch(image);
  if (!response.ok) throw new Error("Ein Kartenbild konnte nicht geladen werden.");
  const blob = await response.blob();
  return new Promise((done, reject) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
/** Online tables hold addresses of pictures; an exported file needs the pictures. */
export async function withPictures(
  state: CampaignState,
): Promise<CampaignState> {
  const images = await Promise.all(
    Object.entries(state.atlas?.images || {}).map(async ([id, image]) => [
      id,
      await loadPicture(image),
    ]),
  );
  return {
    ...state,
    map: { image: state.map.image && (await loadPicture(state.map.image)) },
    ...(state.atlas
      ? { atlas: { ...state.atlas, images: Object.fromEntries(images) } }
      : {}),
  };
}
