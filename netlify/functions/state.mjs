// GET  /api/state         -> the whole shared state {items, trips, rev}
// POST /api/state {ops}   -> applies edit operations and returns the new state
//
// The state lives in one Netlify Blobs entry. Writes are conditional on the
// entry's ETag and retried on conflict, so two phones editing at the same time
// don't overwrite each other.
import { getStore } from "@netlify/blobs";
import { applyOps, checkPasscode, emptyState, json } from "../lib/shared.mjs";

const KEY = "state";

export default async (req) => {
  const denied = checkPasscode(req);
  if (denied) return denied;

  const store = getStore({ name: "shopping", consistency: "strong" });

  if (req.method === "GET") {
    const state = (await store.get(KEY, { type: "json" })) || emptyState();
    return json(state);
  }

  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await store.getWithMetadata(KEY, { type: "json" });
    const state = current?.data || emptyState();
    applyOps(state, body.ops);
    const result = current
      ? await store.setJSON(KEY, state, { onlyIfMatch: current.etag })
      : await store.setJSON(KEY, state, { onlyIfNew: true });
    if (result.modified) return json(state);
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  return json({ error: "busy" }, 409);
};

export const config = { path: "/api/state" };
