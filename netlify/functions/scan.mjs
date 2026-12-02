// POST /api/scan {image, mediaType, items:[{id,name,qty}]}
// Sends the receipt photo to Claude and returns {result:{store,date,total,lines}} or {error}.
//
// The response is streamed: a space is written every few seconds while Claude
// reads the receipt (keeps the connection alive), then the JSON. Leading
// whitespace is valid JSON, so the page just parses the whole body.
import Anthropic from "@anthropic-ai/sdk";
import { checkPasscode, json } from "../lib/shared.mjs";

const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const nullable = (type) => ({ anyOf: [{ type }, { type: "null" }] });
const SCHEMA = {
  type: "object",
  properties: {
    store: nullable("string"),
    date: nullable("string"),
    total: nullable("number"),
    lines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          qty: { type: "number" },
          price: { type: "number" },
          itemId: nullable("string"),
        },
        required: ["name", "qty", "price", "itemId"],
        additionalProperties: false,
      },
    },
  },
  required: ["store", "date", "total", "lines"],
  additionalProperties: false,
};

function buildPrompt(items) {
  const list = items.length ? items.map((i) => `${i.id} | ${i.name} | ${i.qty}`).join("\n") : "(none)";
  return `This image is a store receipt from Israel (usually Hebrew, prices in ILS ₪).
Extract every purchased product line.

Rules:
- "price" is the final amount paid for that line, in ILS: the line total (unit price × quantity) minus any discount lines that belong to it ("הנחה", "מבצע"), plus any bottle deposit ("פיקדון") for it. Do not list discount or deposit lines on their own.
- Skip lines that are not products: subtotal, total, VAT (מע"מ), payment method, change, club points, cashier and so on.
- "qty" is the number of units; for items sold by weight use 1.
- "name" is the product name, cleaned up and readable, in the receipt's language.
- "total" is the final amount to pay printed on the receipt, "store" the store name, "date" the purchase date as YYYY-MM-DD. Use null for anything you can't read.

Our shopping list (id | name | qty), items not yet matched to a receipt:
${list}

For each receipt line, if it is clearly the same product as one of the list items (allow different wording, brand names, singular/plural), set "itemId" to that list id; otherwise null. Use each list id at most once.`;
}

async function scan({ image, mediaType, items }) {
  if (typeof image !== "string" || !image) return { error: "no_image" };
  if (!MEDIA_TYPES.includes(mediaType)) return { error: "bad_image_type" };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "no_api_key" };

  const listItems = (Array.isArray(items) ? items : [])
    .slice(0, 200)
    .map((i) => ({ id: String(i.id).slice(0, 64), name: String(i.name).slice(0, 80).replace(/[\n|]/g, " "), qty: Number(i.qty) || 1 }));

  const client = new Anthropic();
  try {
    const message = await client.beta.messages
      .stream({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
              { type: "text", text: buildPrompt(listItems) },
            ],
          },
        ],
      })
      .finalMessage();

    if (message.stop_reason === "refusal") return { error: "refused" };
    if (message.stop_reason === "max_tokens") return { error: "too_long" };
    const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    try {
      return { result: JSON.parse(text) };
    } catch {
      return { error: "unreadable" };
    }
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { error: "bad_api_key" };
    if (err instanceof Anthropic.RateLimitError) return { error: "rate_limited" };
    if (err instanceof Anthropic.BadRequestError) {
      console.error("scan bad request:", err.message);
      return { error: "bad_request" };
    }
    console.error("scan failed:", err);
    return { error: "upstream" };
  }
}

export default async (req) => {
  const denied = checkPasscode(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(enc.encode(" "));
      const keepAlive = setInterval(() => controller.enqueue(enc.encode(" ")), 3000);
      const out = await scan(body).catch((e) => {
        console.error(e);
        return { error: "upstream" };
      });
      clearInterval(keepAlive);
      controller.enqueue(enc.encode(JSON.stringify(out)));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
};

export const config = { path: "/api/scan" };
