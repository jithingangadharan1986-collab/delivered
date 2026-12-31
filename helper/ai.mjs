// Pays for visitors' AI use, so they need no key. The three websites send their agents'
// requests here. This adds the site's Claude key, which never reaches a browser, and
// streams Claude's reply back. build-all.mjs copies it to dist/functions for Netlify.
//
// Settings in Netlify, on the marketplace's site only:
//   DELIVERED_CLAUDE_KEY   the Claude key, marked secret
//   DAILY_LIMIT_USD        optional: most to spend in a day on everyone
//   VISITOR_LIMIT_USD      optional: most to spend in a day on one visitor
// With neither limit set, nothing is counted, and the spending limit in the Claude Console
// is what caps the cost.
import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";

const SITES = []; // Filled in by build-all.mjs: the only websites that may use this.
const AGENTS = []; // Filled in too: words from each agent's instructions.
const MODEL = "claude-sonnet-5-6";
// Dollars for a million tokens, which is also millionths of a dollar for one token.
const PRICE = { input: 2, output: 10 };
const MAX_REPLY_TOKENS = 4000;
const MAX_REQUEST_BYTES = 160_000;
const OWN_KEY = "To keep going, add your own key in ⚙ AI model settings.";

export const config = {
  path: "/api/ai/v1/*",
  // Netlify's own limiter stops a flood before this code runs.
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

/** A limit from the settings, in millionths of a dollar, or Infinity when it is not set. */
const limit = (name) => {
  const value = Number.parseFloat(process.env[name] ?? "");
  return Number.isFinite(value) && value >= 0 ? value * 1e6 : Infinity;
};

/** The day's spending, in millionths of a dollar, kept in one small record. */
class Ledger {
  constructor(visitor) {
    this.store = getStore({ name: "ai-spending", consistency: "strong" });
    this.day = new Date().toISOString().slice(0, 10);
    this.visitor = visitor;
  }

  /**
   * Add to the day's spending. A check against the limits comes first, unless this only
   * corrects an earlier amount.
   *
   * :return: "" when added, or the limit it would break: "day" or "visitor".
   */
  async add(amount, limits = null) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const kept = await this.store.getWithMetadata(this.day, { type: "json" });
      const spent = kept?.data ?? { total: 0, visitors: {} };
      const own = spent.visitors[this.visitor] ?? 0;
      if (limits && spent.total + amount > limits.day) {
        return "day";
      }
      if (limits && own + amount > limits.visitor) {
        return "visitor";
      }
      const next = { total: spent.total + amount, visitors: { ...spent.visitors, [this.visitor]: own + amount } };
      // Written only if nobody else wrote since the read, so two requests both count.
      const { modified } = await this.store.setJSON(this.day, next, kept ? { onlyIfMatch: kept.etag } : { onlyIfNew: true });
      if (modified) {
        return "";
      }
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60 * (attempt + 1)));
    }
    throw new Error("The spending record is busy");
  }
}

export default async function ai(request, context) {
  const origin = request.headers.get("origin") ?? "";
  if (!SITES.includes(origin)) {
    return new Response("This address only serves Delivered and its partners.", { status: 403 });
  }
  const shared = { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Cache-Control": "no-store" };
  // The chat shows a plain-text refusal to the visitor as it is written here.
  const refuse = (status, text) => new Response(text, { status, headers: { ...shared, "Content-Type": "text/plain; charset=utf-8" } });
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...shared, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });
  }
  const path = new URL(request.url).pathname;
  if (request.method === "GET" && path.endsWith("/models")) {
    return Response.json({ object: "list", data: [{ id: MODEL, object: "model" }] }, { headers: shared });
  }
  if (request.method !== "POST" || !path.endsWith("/chat/completions")) {
    return refuse(404, "There is nothing at this address.");
  }

  const key = process.env.DELIVERED_CLAUDE_KEY;
  if (!key) {
    return refuse(503, `Delivered's free AI use isn't switched on yet. ${OWN_KEY}`);
  }
  const text = await request.text();
  if (text.length > MAX_REQUEST_BYTES) {
    return refuse(413, "This chat has become too long. Select New chat and ask again.");
  }
  let asked;
  try {
    asked = JSON.parse(text);
  } catch {
    asked = null;
  }
  const messages = Array.isArray(asked?.messages) ? asked.messages : [];
  const rules = messages[0]?.role === "system" ? JSON.stringify(messages[0].content) : "";
  if (!AGENTS.some((words) => rules.includes(words))) {
    return refuse(400, "This address only runs Delivered's own agents and its partners'.");
  }
  // Only these fields go on. The model and the reply's length are set here.
  const body = { model: MODEL, messages, max_tokens: MAX_REPLY_TOKENS, stream: true, stream_options: { include_usage: true } };
  if (Array.isArray(asked.tools) && asked.tools.length) {
    body.tools = asked.tools;
    body.tool_choice = "auto";
  }

  // When a limit is set, set aside the most this request could cost, then correct it once
  // the real use is known.
  // The visitor's address is kept only as a scrambled code that changes daily.
  const today = new Date().toISOString().slice(0, 10);
  const visitor = createHash("sha256").update(`${key}|${today}|${context.ip}`).digest("hex").slice(0, 16);
  const held = Math.ceil((text.length / 3) * PRICE.input + MAX_REPLY_TOKENS * PRICE.output);
  const limits = { day: limit("DAILY_LIMIT_USD"), visitor: limit("VISITOR_LIMIT_USD") };
  let ledger = null;
  let over = "";
  try {
    if (Number.isFinite(limits.day) || Number.isFinite(limits.visitor)) {
      ledger = new Ledger(visitor);
      over = await ledger.add(held, limits);
    }
  } catch (error) {
    console.error("Spending record failed", error);
    return refuse(503, "Delivered couldn't check today's free allowance. Try again in a minute.");
  }
  if (over) {
    return refuse(429, `${over === "day" ? "Today's free allowance on this site is used up. It starts again tomorrow." : "You've used today's free allowance. It starts again tomorrow."} ${OWN_KEY}`);
  }
  const settle = async (usage) => {
    if (!ledger) {
      return;
    }
    try {
      await ledger.add(usage.prompt_tokens * PRICE.input + usage.completion_tokens * PRICE.output - held);
    } catch (error) {
      // The amount set aside then stands, which is never too low.
      console.error("Spending correction failed", error);
    }
  };

  let reply;
  try {
    reply = await fetch("https://api.anthropic.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (error) {
    console.error("Claude did not answer", error?.name);
    return refuse(502, "Claude didn't answer in time. Try again.");
  }
  if (!reply.ok || !reply.body) {
    console.error("Claude refused", reply.status, (await reply.text().catch(() => "")).slice(0, 300));
    await settle({ prompt_tokens: 0, completion_tokens: 0 });
    return reply.status === 429 || reply.status === 529
      ? refuse(503, "Claude is busy right now. Wait a minute, then try again.")
      : refuse(502, `Delivered's AI isn't working right now. ${OWN_KEY}`);
  }

  // Pass the reply on unchanged, and read the token counts from its last lines.
  let tail = "";
  let usage = null;
  const decoder = new TextDecoder();
  const counted = new TransformStream({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      const lines = (tail + decoder.decode(chunk, { stream: true })).split("\n");
      tail = lines.pop();
      for (const line of lines) {
        if (line.startsWith("data:") && line.includes('"usage"')) {
          try {
            const seen = JSON.parse(line.slice(5)).usage;
            if (Number.isFinite(seen?.prompt_tokens) && Number.isFinite(seen?.completion_tokens)) {
              usage = seen;
            }
          } catch {
            // Not a token count.
          }
        }
      }
    },
    async flush() {
      if (usage) {
        await settle(usage);
      }
    },
  });
  return new Response(reply.body.pipeThrough(counted), { status: 200, headers: { ...shared, "Content-Type": "text/event-stream; charset=utf-8" } });
}
