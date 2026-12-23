import { validateCampaign } from "../src/domain/validate.ts";
import type { Table } from "./table.ts";
export { Table } from "./table.ts";

export interface Env {
  TABLES: DurableObjectNamespace<Table>;
  /** Secret that allows opening a table: npx wrangler secret put HOST_KEY */
  HOST_KEY?: string;
  LOCAL_ONLY?: string;
}
const MAX_BODY = 16_000_000;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status: number) => json({ error }, status);

async function isHostKey(given: unknown, expected: string) {
  const hash = (text: string) =>
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return crypto.subtle.timingSafeEqual(
    await hash(String(given)),
    await hash(expected),
  );
}

async function openTable(
  request: Request,
  tables: DurableObjectNamespace<Table>,
  hostKey: string | undefined,
) {
  if (!hostKey)
    return fail("Auf diesem Server ist noch kein Eröffnungscode gesetzt.", 503);
  if (Number(request.headers.get("Content-Length") ?? Infinity) > MAX_BODY)
    return fail("Der Spielstand ist zu groß. Maximal 16 MB sind erlaubt.", 413);
  // Headers cannot carry umlauts, so the browser sends the code encoded.
  const given = request.headers.get("X-Host-Key");
  if (!(await isHostKey(given, encodeURIComponent(hostKey))))
    return fail("Der Eröffnungscode stimmt nicht.", 403);
  let state;
  try {
    state = validateCampaign(await request.json());
  } catch {
    return fail("Der Spielstand ist ungültig.", 400);
  }
  const id = tables.newUniqueId();
  const token = await tables.get(id).open(state);
  return json({ tableId: id.toString(), token });
}

export default {
  async fetch(request, env): Promise<Response> {
    // Tables run and store their data in the European Union only. Cloudflare's local
    // runtime lacks this, so the local scripts set LOCAL_ONLY. Never set it online.
    const tables = env.LOCAL_ONLY ? env.TABLES : env.TABLES.jurisdiction("eu");
    const { pathname } = new URL(request.url);
    if (pathname === "/api/tables" && request.method === "POST")
      return openTable(request, tables, env.HOST_KEY);
    const match = pathname.match(
      /^\/api\/tables\/([0-9a-f]{64})\/(socket|images\/[0-9a-f-]{36})$/,
    );
    if (!match || request.method !== "GET") return fail("Nicht gefunden.", 404);
    try {
      return await tables.get(tables.idFromString(match[1])).fetch(request);
    } catch {
      return fail("Diesen Spieltisch gibt es nicht.", 404);
    }
  },
} satisfies ExportedHandler<Env>;
