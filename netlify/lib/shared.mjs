// Shared helpers for the API functions: passcode check, JSON responses, and
// the data model (validation + applying edit operations to the state document).

export const OWNERS = ["shared", "elay", "haim"];
const PAYERS = ["elay", "haim"];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Returns a Response to send back when the request is not allowed, or null when it is. */
export function checkPasscode(req) {
  const expected = process.env.APP_PASSCODE;
  if (!expected) return json({ error: "server_not_configured", message: "APP_PASSCODE is not set on the Netlify site." }, 500);
  if (req.headers.get("x-passcode") !== expected) return json({ error: "bad_passcode" }, 401);
  return null;
}

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const id = (v) => (typeof v === "string" && ID_RE.test(v) ? v : null);
const owner = (v) => (OWNERS.includes(v) ? v : "shared");
const qty = (v) => Math.min(99, Math.max(1, Math.round(Number(v) || 1)));

function cleanItem(it, existing = {}) {
  const out = { ...existing };
  if ("name" in it) out.name = str(it.name, 80) || "פריט";
  if ("qty" in it) out.qty = qty(it.qty);
  if ("owner" in it) out.owner = owner(it.owner);
  if ("done" in it) out.done = it.done === true;
  if ("price" in it) out.price = num(it.price);
  if ("tripId" in it) out.tripId = id(it.tripId);
  if ("createdAt" in it) out.createdAt = num(it.createdAt) ?? Date.now();
  return out;
}

function cleanLine(l) {
  const line = { name: str(l?.name, 80) || "פריט", qty: qty(l?.qty), price: num(l?.price) ?? 0, owner: owner(l?.owner), itemId: id(l?.itemId) };
  // The shopping-list name this line was matched to; used to learn prices for next time.
  const listName = str(l?.listName, 80);
  if (listName) line.listName = listName;
  return line;
}

function cleanTrip(t, existing = {}) {
  const out = { ...existing };
  if ("store" in t) out.store = str(t.store, 60) || "קנייה";
  if ("date" in t) out.date = /^\d{4}-\d{2}-\d{2}$/.test(t.date || "") ? t.date : new Date().toISOString().slice(0, 10);
  if ("total" in t) out.total = num(t.total);
  if ("paidBy" in t) out.paidBy = PAYERS.includes(t.paidBy) ? t.paidBy : "elay";
  if ("lines" in t) out.lines = Array.isArray(t.lines) ? t.lines.slice(0, 300).map(cleanLine) : [];
  if ("createdAt" in t) out.createdAt = num(t.createdAt) ?? Date.now();
  return out;
}

export function emptyState() {
  return { items: {}, trips: {}, rev: 0 };
}

/** Applies a list of edit operations to the state document in place. Unknown or invalid ops are skipped. */
export function applyOps(state, ops) {
  if (!Array.isArray(ops)) return;
  for (const op of ops.slice(0, 400)) {
    const key = id(op?.id);
    if (!key) continue;
    switch (op.type) {
      case "addItem":
        state.items[key] = cleanItem({ name: "", qty: 1, owner: "shared", done: false, price: null, tripId: null, createdAt: Date.now(), ...op.data });
        break;
      case "updateItem":
        if (state.items[key]) state.items[key] = cleanItem(op.data || {}, state.items[key]);
        break;
      case "deleteItem":
        delete state.items[key];
        break;
      case "addTrip":
        state.trips[key] = cleanTrip({ store: "", date: "", total: null, paidBy: "elay", lines: [], createdAt: Date.now(), ...op.data });
        break;
      case "updateTrip":
        if (state.trips[key]) state.trips[key] = cleanTrip(op.data || {}, state.trips[key]);
        break;
      case "deleteTrip":
        delete state.trips[key];
        break;
    }
  }
  state.rev = (state.rev || 0) + 1;
}
