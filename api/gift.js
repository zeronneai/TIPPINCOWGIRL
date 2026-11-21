// ---------------------------------------------------------------------------
// /api/gift: everything about gift cards in one function (rules in
// src/shop/giftCards.js, database work in api/_lib/giftcards.js).
//
//   GET  ?session_id=cs_...   the thank you page: the cards this order came
//                             with (made here if the webhook has not yet)
//   GET  ?t=<token>           /send-gift, the link in the confirmation email
//   GET  ?view=TC-XXXXXX      the friend's card page, as HTML. /gift/<code>
//                             is rewritten here (vercel.json) so WhatsApp and
//                             iMessage show the card in the link preview.
//   GET  ?cron=reminders      the daily reminders (vercel.json crons).
//                             Authorization: Bearer <CRON_SECRET>
//   POST {action:"send", token, cardId, name, email, phone?, note?}
//                             the buyer sends a card to a friend
//   POST {action:"in_store"|"resend"|"redeem"|"void", ...}
//                             staff only (Authorization: Bearer <the staff
//                             member's Supabase access token>), the portal
//
// ENVIRONMENT VARIABLES (Vercel, then redeploy):
//   CRON_SECRET    required for the reminders. Any long random text; Vercel
//                  sends it to the cron on its own.
//   GIFT_SECRET    optional. Signs the send links; defaults to the service key.
//   already set: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
//   RESEND_API_KEY, ORDER_NOTIFICATION_EMAIL, PUBLIC_BASE_URL
// ---------------------------------------------------------------------------

import Stripe from "stripe";
import { esc } from "../src/shop/orderEmail.js";
import { GIFT_MESSAGES, GIFT_VALID_DAYS, firstName, giftDate, giftStatus, normalizeGiftCode } from "../src/shop/giftCards.js";
import {
  cardByCode,
  cardsForToken,
  createInStoreCard,
  ensureCardsForSession,
  publicCard,
  runGiftReminders,
  sendOnlineCard,
  staffRedeem,
  staffResend,
  staffVoid,
} from "./_lib/giftcards.js";
import { supabaseAdmin } from "./_lib/orders.js";
import { isTicketSession } from "./_lib/tickets.js";
import { staffFor } from "./web-stats.js";

const send = (res, code, body) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(code).json(body);
};

function origin(req) {
  const configured = process.env.PUBLIC_BASE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  if (!/^[A-Za-z0-9.\-:]+$/.test(host)) return "https://tippincowgirl.com";
  return `${proto === "http" ? "http" : "https"}://${host}`;
}

const query = (req) => {
  if (req.query && typeof req.query === "object") return req.query;
  try {
    return Object.fromEntries(new URL(req.url || "/", "http://x").searchParams);
  } catch {
    return {};
  }
};

function bodyOf(req) {
  let b = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
  if (typeof b === "string") {
    try {
      b = JSON.parse(b);
    } catch {
      return null;
    }
  }
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
}

const refuse = (res, reason, code = 400) => send(res, code, { error: GIFT_MESSAGES[reason] || GIFT_MESSAGES.unavailable, reason });

export default async function handler(req, res) {
  const q = query(req);
  try {
    if (req.method === "GET") {
      if (q.view) return viewPage(req, res, q.view);
      if (q.cron) return cron(req, res);
      if (q.session_id) return forSession(req, res, String(q.session_id));
      if (q.t) {
        const cards = await cardsForToken(String(q.t));
        if (!cards.length) return send(res, 404, { error: "We could not find these gift cards. Use the link in your order email." });
        return send(res, 200, { token: String(q.t), giverName: firstName(cards[0].giver_name), cards: cards.map((c) => publicCard(c)) });
      }
      return send(res, 400, { error: "Nothing asked" });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return send(res, 405, { error: "Method not allowed" });
    }
    const body = bodyOf(req);
    if (!body) return send(res, 400, { error: "Invalid request body" });
    const baseUrl = origin(req);

    if (body.action === "send") {
      const r = await sendOnlineCard(
        { token: String(body.token || ""), cardId: String(body.cardId || ""), name: body.name, email: body.email, phone: body.phone, note: body.note },
        { baseUrl }
      );
      if (!r.ok) return refuse(res, r.reason);
      return send(res, 200, { card: publicCard(r.card), emailed: r.emailed, whatsapp: r.whatsapp });
    }

    // ---- staff ----
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    const staff = await staffFor(token, supabaseAdmin()).catch(() => null);
    if (!staff) return send(res, 401, { error: "Sign in again to manage gift cards." });
    const id = String(body.id || "");
    let r;
    if (body.action === "in_store")
      r = await createInStoreCard({ giver: body.giver || {}, recipient: body.recipient || {}, note: body.note, staffEmail: staff.email, sendEmail: body.sendEmail !== false }, { baseUrl });
    else if (body.action === "resend") r = await staffResend(id, { baseUrl });
    else if (body.action === "redeem") r = await staffRedeem(id, staff.email);
    else if (body.action === "void") r = await staffVoid(id);
    else return send(res, 400, { error: "Unknown action" });
    if (!r.ok) return refuse(res, r.reason);
    return send(res, 200, { card: r.card, emailed: r.emailed ?? null, whatsapp: r.whatsapp ?? null });
  } catch (err) {
    console.error("[gift] failed:", err?.message || err);
    return send(res, 500, { error: GIFT_MESSAGES.unavailable });
  }
}

/** The thank you page: read the session from Stripe so the cards exist even before the webhook lands. */
async function forSession(req, res, sessionId) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return send(res, 400, { error: "Invalid session" });
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return send(res, 503, { error: GIFT_MESSAGES.unavailable });
  let session;
  try {
    session = await new Stripe(key).checkout.sessions.retrieve(sessionId);
  } catch {
    return send(res, 404, { error: "Order not found" });
  }
  if (session.payment_status !== "paid" || isTicketSession(session)) return send(res, 200, { cards: [] });
  const made = await ensureCardsForSession(session);
  if (!made) return send(res, 503, { error: GIFT_MESSAGES.unavailable });
  return send(res, 200, { token: made.token, giverName: firstName(session.customer_details?.name), cards: made.cards.map((c) => publicCard(c)) });
}

async function cron(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[gift] CRON_SECRET is not set: reminders are off.");
    return send(res, 503, { error: "Reminders are not configured" });
  }
  if (String(req.headers.authorization || "") !== `Bearer ${secret}`) return send(res, 401, { error: "Unauthorized" });
  const r = await runGiftReminders({ baseUrl: origin(req) });
  console.log("[gift] reminders:", JSON.stringify(r));
  return send(res, 200, r);
}

// ---- the friend's page ------------------------------------------------------------

const STATE_COPY = {
  active: null,
  unsent: { title: "This card is on its way", body: "It has not been sent to anyone yet." },
  redeemed: { title: "This card was used", body: "Hope the hat came out perfect. See you at the bar." },
  expired: { title: "This card has expired", body: "Come say hi at the hat bar anyway, we would love to build you a hat." },
  void: { title: "This card is no longer active", body: "Questions? Reply to the email it came in, or DM us on Instagram." },
};

async function viewPage(req, res, rawCode) {
  const base = origin(req);
  const code = normalizeGiftCode(rawCode);
  let card = null;
  try {
    card = await cardByCode(code);
  } catch (err) {
    console.error("[gift] page lookup failed:", err?.message || err);
  }
  const status = card ? giftStatus(card) : "missing";
  const to = firstName(card?.recipient_name);
  const from = firstName(card?.giver_name);
  const title = card ? (from ? `${from} sent you $25 toward a custom hat` : "$25 toward a custom hat") : "Tippin' Cowgirl gift card";
  const desc = "A Tippin' Cowgirl gift card: $25 toward your own custom hat, built your way at our hat bar in El Paso.";
  const state = status === "missing" ? { title: "We could not find this card", body: "Check the link, or ask the person who sent it." } : STATE_COPY[status];
  const useUrl = `/?gift=${encodeURIComponent(code)}#builder`;

  const details = card
    ? [
        to && ["For", to],
        from && ["From", from],
        ["Code", card.code],
        card.expires_at && ["Valid until", giftDate(card.expires_at)],
      ]
        .filter(Boolean)
        .map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`)
        .join("")
    : "";

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Tippin' Cowgirl</title>
<meta name="robots" content="noindex, nofollow">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Tippin' Cowgirl">
<meta property="og:title" content="${esc(title)} 🤠">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(base)}/email/gift-og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700,900&display=swap" rel="stylesheet">
<link href="https://fonts.googleapis.com/css2?family=Alfa+Slab+One&display=swap" rel="stylesheet">
<style>
  :root { --ink:#2b1a10; --cream:#f6ecdc; --coral:#e8674a; --deep:#b04e28; --brown:#3a2417; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--cream); color:var(--ink); font-family:'Satoshi',Arial,sans-serif; }
  main { max-width:640px; margin:0 auto; padding:28px 16px 56px; text-align:center; }
  .logo { width:120px; height:auto; display:block; margin:0 auto 18px; }
  .kick { font-size:11.5px; font-weight:800; letter-spacing:.24em; text-transform:uppercase; color:var(--deep); margin:0 0 10px; }
  h1 { font-family:'Alfa Slab One',Georgia,serif; font-weight:400; font-size:clamp(30px,7vw,46px); line-height:1.08; margin:0 0 14px; }
  p.lead { font-size:17px; line-height:1.6; margin:0 auto 22px; max-width:520px; color:#4a3a2c; }
  .card { width:100%; height:auto; border-radius:18px; display:block; box-shadow:0 18px 40px rgba(43,26,16,.25); transform:rotate(-1.5deg); }
  .details { display:grid; grid-template-columns:repeat(auto-fit,minmax(120px,1fr)); gap:10px; background:var(--brown); color:#fbf3e6; border-radius:14px; padding:14px 16px; margin:18px 0 22px; text-align:left; }
  .details span { display:block; font-size:10.5px; font-weight:800; letter-spacing:.14em; text-transform:uppercase; color:var(--coral); margin-bottom:3px; }
  .details b { font-family:'Alfa Slab One',Georgia,serif; font-weight:400; font-size:18px; }
  .note { font-family:Georgia,serif; font-style:italic; font-size:18px; border-left:3px solid var(--coral); text-align:left; padding:4px 0 4px 14px; margin:0 0 22px; }
  .btn { display:inline-block; background:var(--coral); color:#fff; font-weight:900; font-size:17px; padding:16px 30px; border-radius:10px; text-decoration:none; box-shadow:0 4px 0 var(--deep); }
  .how { margin:26px auto 0; max-width:520px; text-align:left; font-size:14.5px; line-height:1.6; color:#4a3a2c; }
  .how li { margin-bottom:6px; }
  .fine { margin-top:22px; font-size:12.5px; color:#7a6a5c; line-height:1.5; }
</style>
</head>
<body>
<main>
  <a href="/"><img class="logo" src="/logo.png" alt="Tippin' Cowgirl"></a>
  ${
    state
      ? `<p class="kick">Gift card</p><h1>${esc(state.title)}</h1><p class="lead">${esc(state.body)}</p><a class="btn" href="/">Visit Tippin' Cowgirl</a>`
      : `<p class="kick">${from ? `A gift from ${esc(from)}` : "A gift for you"}</p>
  <h1>${to ? `${esc(to)}, you've got $25 toward a custom hat` : "You've got $25 toward a custom hat"}</h1>
  <p class="lead">Pick your base, your band, feathers, pins and more. Built by hand at our hat bar in El Paso.</p>
  ${card.note ? `<p class="note">&ldquo;${esc(card.note)}&rdquo;${from ? `<br><small style="font-family:Satoshi,Arial;font-style:normal;color:#7a6a5c">${esc(from)}</small>` : ""}</p>` : ""}
  <img class="card" src="/email/gift-card.jpg" width="1050" height="600" alt="Tippin' Cowgirl gift card, $25 toward a custom hat">
  <div class="details">${details}</div>
  <a class="btn" href="${esc(useUrl)}">Build my hat</a>
  <ol class="how">
    <li>Build your hat on the site. Your card is saved in your cart.</li>
    <li>At checkout use ${card.recipient_email ? "the email this card was sent to" : "your email"} and the $25 comes off.</li>
    <li>Rather do it in person? Show this page at the hat bar, The Shoppes at Solana.</li>
  </ol>
  <p class="fine">$25 toward one custom hat, valid ${GIFT_VALID_DAYS} days from the day it was sent. For new customers, one card per person. Not redeemable for cash.</p>`
  }
</main>
</body>
</html>`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.status(status === "missing" ? 404 : 200).send(html);
}
