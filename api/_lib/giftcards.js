// ---------------------------------------------------------------------------
// Gift cards on the server (rules: src/shop/giftCards.js). SERVER ONLY: the
// service role client from ./orders.js, and Resend for the emails.
//
// Table public.gift_cards (supabase/schema.sql). Every write is conditional
// (".is(sent_at, null)", ".is(redeemed_at, null)"), so two clicks or a
// repeated Stripe delivery can never send, use or create a card twice.
// ---------------------------------------------------------------------------

import { createHmac, randomInt } from "node:crypto";
import { Resend } from "resend";
import { EMAIL_PATTERN, normalizeEmail } from "../../src/shop/promos.js";
import { parseCartFromMetadata } from "../../src/shop/orderMetadata.js";
import {
  GIFT_AMOUNT_CENTS,
  GIFT_COUPON_ID,
  GIFT_EMAIL_METADATA_KEY,
  GIFT_METADATA_KEY,
  GIFT_NUDGE_AFTER_DAYS,
  GIFT_REMIND_DAYS_BEFORE,
  GIFT_VALID_DAYS,
  addDays,
  giftMessage,
  giftStatus,
  giftUrl,
  makeGiftCode,
  normalizeGiftCode,
  waNumber,
  whatsappLink,
} from "../../src/shop/giftCards.js";
import { buildGiftEmail, buildGiftReminderEmail, buildGiverNudgeEmail } from "../../src/shop/giftEmail.js";
import { supabaseAdmin } from "./orders.js";

export const GIFT_FROM = "Tippin' Cowgirl <orders@tippincowgirl.com>";
const ALPHABET_SIZE = 31;
const cryptoRandom = () => randomInt(ALPHABET_SIZE) / ALPHABET_SIZE;
const clean = (v, max = 80) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const cleanNote = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
/** ilike pattern for an exact, case insensitive email ("_" and "%" are wildcards in ilike). */
const exactLike = (email) => email.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The send link token for an order: derived from its Stripe session, so a retry gets the same one. */
export function sendTokenFor(sessionId) {
  const secret = process.env.GIFT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "tippin-gift";
  return createHmac("sha256", secret).update(String(sessionId)).digest("base64url").slice(0, 24);
}

export const sendUrlFor = (token, base) => `${String(base || "https://tippincowgirl.com").replace(/\/+$/, "")}/send-gift?t=${encodeURIComponent(token)}`;

/** How many hats a paid session bought (every line in the online cart is a hat). */
export function hatsIn(session) {
  const { cart } = parseCartFromMetadata(session?.metadata || {});
  const n = cart.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  return n || Number(session?.metadata?.total_quantity) || 0;
}

/** A session paid with a gift card never makes new cards. */
export const paidWithGift = (session) => Boolean(session?.metadata?.[GIFT_METADATA_KEY]);

/** What the browser may see of a card. */
export function publicCard(c, now = new Date()) {
  return {
    id: c.id,
    code: c.code,
    seq: c.seq,
    status: giftStatus(c, now),
    recipientName: c.recipient_name || null,
    sentAt: c.sent_at || null,
    expiresAt: c.expires_at || null,
  };
}

/**
 * The cards a paid hat order comes with: one per hat, made once. Safe to call
 * from the webhook and from the thank you page at the same time.
 * @returns {Promise<{token: string, cards: object[]} | null>}
 */
export async function ensureCardsForSession(session, client = supabaseAdmin()) {
  if (!client || !session?.id) return null;
  if (session.payment_status && session.payment_status !== "paid") return null;
  if (paidWithGift(session)) return { token: null, cards: [] };
  const count = hatsIn(session);
  if (!count) return { token: null, cards: [] };
  const token = sendTokenFor(session.id);

  const existing = await client.from("gift_cards").select("*").eq("giver_session", session.id).order("seq", { ascending: true });
  if (existing.error) throw new Error(`gift card lookup failed: ${existing.error.message}`);
  if (existing.data?.length >= count) return { token, cards: existing.data };

  const have = new Set((existing.data || []).map((c) => c.seq));
  const customer = session.customer_details || {};
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows = [];
    for (let seq = 1; seq <= count; seq += 1) {
      if (have.has(seq)) continue;
      rows.push({
        code: makeGiftCode(cryptoRandom),
        amount_cents: GIFT_AMOUNT_CENTS,
        source: "online",
        giver_name: clean(customer.name) || null,
        giver_email: normalizeEmail(customer.email) || null,
        giver_phone: clean(customer.phone, 30) || null,
        giver_session: session.id,
        seq,
        send_token: token,
      });
    }
    const { error } = await client.from("gift_cards").upsert(rows, { onConflict: "giver_session,seq", ignoreDuplicates: true });
    if (!error) break;
    // a code that happened to exist already: new codes, try again
    if (!/code/i.test(error.message || "") || attempt === 2) throw new Error(`gift cards insert failed: ${error.message}`);
  }
  const after = await client.from("gift_cards").select("*").eq("giver_session", session.id).order("seq", { ascending: true });
  if (after.error) throw new Error(`gift card lookup failed: ${after.error.message}`);
  return { token, cards: after.data || [] };
}

export async function cardsForToken(token, client = supabaseAdmin()) {
  if (!client || !token || String(token).length < 16) return [];
  const { data, error } = await client.from("gift_cards").select("*").eq("send_token", String(token)).order("seq", { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function cardByCode(code, client = supabaseAdmin()) {
  const c = normalizeGiftCode(code);
  if (!client || !c) return null;
  const { data, error } = await client.from("gift_cards").select("*").eq("code", c).maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

/** Has this email ever paid for an order? */
export async function hasOrdered(email, client) {
  const { data, error } = await client.from("orders").select("id").ilike("customer_email", exactLike(email)).limit(1);
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

/** Another card already waiting for this email (sent, not used, not expired). */
async function hasActiveCard(email, client, exceptId = null, now = new Date()) {
  const { data, error } = await client.from("gift_cards").select("*").ilike("recipient_email", exactLike(email)).limit(20);
  if (error) throw new Error(error.message);
  return (data || []).some((c) => c.id !== exceptId && giftStatus(c, now) === "active");
}

/**
 * Check a friend before a card goes to them.
 * @returns {Promise<{ok: true, recipient: object} | {ok: false, reason: string}>}
 */
export async function checkRecipient({ name, email, phone, giverEmail, requireEmail = true, cardId = null }, client) {
  const recipient = { name: clean(name), email: normalizeEmail(email) || null, phone: clean(phone, 30) || null };
  if (!recipient.name) return { ok: false, reason: "bad_name" };
  if (!recipient.email && !recipient.phone) return { ok: false, reason: requireEmail ? "bad_email" : "no_contact" };
  if (requireEmail && !recipient.email) return { ok: false, reason: "bad_email" };
  if (recipient.email && !EMAIL_PATTERN.test(recipient.email)) return { ok: false, reason: "bad_email" };
  if (recipient.phone && !waNumber(recipient.phone)) return { ok: false, reason: "bad_phone" };
  if (recipient.email) {
    if (giverEmail && normalizeEmail(giverEmail) === recipient.email) return { ok: false, reason: "same_email" };
    if (await hasOrdered(recipient.email, client)) return { ok: false, reason: "not_new" };
    if (await hasActiveCard(recipient.email, client, cardId)) return { ok: false, reason: "already_has" };
  }
  return { ok: true, recipient };
}

/** Email the card to the friend. Never throws: returns whether it went out. */
export async function emailCard(card, { baseUrl, replyTo } = {}) {
  if (!card?.recipient_email) return false;
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error(`[gift] card ${card.code} not emailed: RESEND_API_KEY is missing.`);
    return false;
  }
  try {
    const mail = buildGiftEmail({ card, baseUrl });
    const { error } = await new Resend(key).emails.send({ from: GIFT_FROM, to: card.recipient_email, replyTo: replyTo || process.env.ORDER_NOTIFICATION_EMAIL || undefined, ...mail });
    if (error) {
      console.error(`[gift] Resend refused card ${card.code}:`, error);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[gift] card ${card.code} email failed:`, err?.message || err);
    return false;
  }
}

/** The ready to send WhatsApp link for a sent card. */
export const whatsappFor = (card, baseUrl) =>
  whatsappLink(card.recipient_phone, giftMessage({ to: card.recipient_name, from: card.giver_name, code: card.code, url: giftUrl(card.code, baseUrl), expiresAt: card.expires_at }));

/**
 * The buyer sends one of their online cards to a friend.
 * @returns {Promise<{ok: true, card, emailed, whatsapp} | {ok: false, reason}>}
 */
export async function sendOnlineCard({ token, cardId, name, email, phone, note }, { baseUrl, now = new Date() } = {}, client = supabaseAdmin()) {
  if (!client) return { ok: false, reason: "unavailable" };
  const cards = await cardsForToken(token, client);
  const card = cards.find((c) => c.id === cardId);
  if (!card) return { ok: false, reason: "unknown" };
  const status = giftStatus(card, now);
  if (status !== "unsent") return { ok: false, reason: status === "expired" ? "expired" : "already_sent" };

  const check = await checkRecipient({ name, email, phone, giverEmail: card.giver_email, cardId: card.id }, client);
  if (!check.ok) return check;
  // the same friend twice from one order is one card too many
  if (cards.some((c) => c.id !== card.id && c.recipient_email && c.recipient_email === check.recipient.email)) return { ok: false, reason: "already_has" };

  const patch = {
    recipient_name: check.recipient.name,
    recipient_email: check.recipient.email,
    recipient_phone: check.recipient.phone,
    note: cleanNote(note) || null,
    sent_at: now.toISOString(),
    expires_at: addDays(now, GIFT_VALID_DAYS).toISOString(),
    sent_via: check.recipient.phone ? "email+whatsapp" : "email",
  };
  const { data, error } = await client.from("gift_cards").update(patch).eq("id", card.id).is("sent_at", null).select("*");
  if (error) throw new Error(error.message);
  const sent = data?.[0];
  if (!sent) return { ok: false, reason: "already_sent" };
  const emailed = await emailCard(sent, { baseUrl, replyTo: card.giver_email || undefined });
  return { ok: true, card: sent, emailed, whatsapp: whatsappFor(sent, baseUrl) };
}

/**
 * In store: Deborah sold a hat at the bar and sends the card from the portal.
 * The friend needs an email or a WhatsApp number (or both).
 */
export async function createInStoreCard({ giver = {}, recipient = {}, note, staffEmail, sendEmail = true }, { baseUrl, now = new Date() } = {}, client = supabaseAdmin()) {
  if (!client) return { ok: false, reason: "unavailable" };
  const check = await checkRecipient({ ...recipient, giverEmail: giver.email, requireEmail: false }, client);
  if (!check.ok) return check;
  const via = [check.recipient.email && sendEmail ? "email" : null, check.recipient.phone ? "whatsapp" : null].filter(Boolean).join("+") || "in_person";
  let row = null;
  for (let attempt = 0; attempt < 3 && !row; attempt += 1) {
    const { data, error } = await client
      .from("gift_cards")
      .insert({
        code: makeGiftCode(cryptoRandom),
        amount_cents: GIFT_AMOUNT_CENTS,
        source: "in_store",
        giver_name: clean(giver.name) || null,
        giver_email: normalizeEmail(giver.email) || null,
        giver_phone: clean(giver.phone, 30) || null,
        recipient_name: check.recipient.name,
        recipient_email: check.recipient.email,
        recipient_phone: check.recipient.phone,
        note: cleanNote(note) || null,
        sent_at: now.toISOString(),
        expires_at: addDays(now, GIFT_VALID_DAYS).toISOString(),
        sent_via: via,
        created_by: staffEmail || null,
      })
      .select("*");
    if (!error) row = data?.[0];
    else if (!/code/i.test(error.message || "") || attempt === 2) throw new Error(error.message);
  }
  const emailed = sendEmail && row.recipient_email ? await emailCard(row, { baseUrl }) : false;
  return { ok: true, card: row, emailed, whatsapp: whatsappFor(row, baseUrl) };
}

/**
 * May this email use this card at checkout? A card sent only by WhatsApp has
 * no email yet: the first new customer email to use it claims it.
 */
export async function checkGiftCard(rawCode, rawEmail, { now = new Date() } = {}, client = supabaseAdmin()) {
  const email = normalizeEmail(rawEmail);
  if (!email || !EMAIL_PATTERN.test(email)) return { ok: false, reason: "bad_email" };
  if (!client) return { ok: false, reason: "unavailable" };
  let card;
  try {
    card = await cardByCode(rawCode, client);
  } catch (err) {
    console.error("[gift] lookup failed:", err?.message || err);
    return { ok: false, reason: "unavailable" };
  }
  if (!card) return { ok: false, reason: "unknown" };
  const status = giftStatus(card, now);
  if (status === "unsent") return { ok: false, reason: "not_sent" };
  if (status === "redeemed") return { ok: false, reason: "used" };
  if (status === "expired" || status === "void") return { ok: false, reason: status };
  if (card.recipient_email && card.recipient_email !== email) return { ok: false, reason: "wrong_email" };
  try {
    if (await hasOrdered(email, client)) return { ok: false, reason: "not_new" };
    if (!card.recipient_email) {
      const { data, error } = await client.from("gift_cards").update({ recipient_email: email }).eq("id", card.id).is("recipient_email", null).select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) return { ok: false, reason: "wrong_email" };
    }
  } catch (err) {
    console.error("[gift] checkout check failed:", err?.message || err);
    return { ok: false, reason: "unavailable" };
  }
  return { ok: true, card, email };
}

/** The $25 coupon in Stripe, created the first time it is needed. */
let couponReady = false;
export async function ensureGiftCoupon(stripe) {
  if (couponReady) return GIFT_COUPON_ID;
  try {
    await stripe.coupons.retrieve(GIFT_COUPON_ID);
  } catch (err) {
    if (err?.statusCode !== 404 && err?.code !== "resource_missing") throw err;
    await stripe.coupons.create({ id: GIFT_COUPON_ID, amount_off: GIFT_AMOUNT_CENTS, currency: "usd", duration: "once", name: "Tippin' gift card $25" });
  }
  couponReady = true;
  return GIFT_COUPON_ID;
}
export const resetCouponCache = () => {
  couponReady = false;
};

/** The webhook: the card on a paid session is used. Idempotent. */
export async function redeemFromSession(session, client = supabaseAdmin()) {
  const code = normalizeGiftCode(session?.metadata?.[GIFT_METADATA_KEY]);
  if (!code) return { marked: false, reason: "no gift" };
  if (!client) return { marked: false, reason: "no database" };
  const { data, error } = await client
    .from("gift_cards")
    .update({ redeemed_at: new Date().toISOString(), redeemed_session: String(session.id || ""), redeemed_via: "online" })
    .eq("code", code)
    .is("redeemed_at", null)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return { marked: false, reason: "already used or unknown" };
  return { marked: true, email: session.metadata?.[GIFT_EMAIL_METADATA_KEY] || null };
}

// ---- staff actions (portal) ---------------------------------------------------------

export async function staffRedeem(id, staffEmail, client = supabaseAdmin(), now = new Date()) {
  const { data: card } = await client.from("gift_cards").select("*").eq("id", id).maybeSingle();
  if (!card) return { ok: false, reason: "unknown" };
  const status = giftStatus(card, now);
  if (status !== "active") return { ok: false, reason: status === "redeemed" ? "used" : status === "unsent" ? "not_sent" : status };
  const { data, error } = await client
    .from("gift_cards")
    .update({ redeemed_at: now.toISOString(), redeemed_via: "in_store", redeemed_session: staffEmail ? `in store, ${staffEmail}` : "in store" })
    .eq("id", id)
    .is("redeemed_at", null)
    .select("*");
  if (error) throw new Error(error.message);
  return data?.[0] ? { ok: true, card: data[0] } : { ok: false, reason: "used" };
}

export async function staffVoid(id, client = supabaseAdmin(), now = new Date()) {
  const { data, error } = await client.from("gift_cards").update({ voided_at: now.toISOString() }).eq("id", id).is("redeemed_at", null).is("voided_at", null).select("*");
  if (error) throw new Error(error.message);
  return data?.[0] ? { ok: true, card: data[0] } : { ok: false, reason: "used" };
}

/** Email the card again, and give back the WhatsApp link. */
export async function staffResend(id, { baseUrl } = {}, client = supabaseAdmin(), now = new Date()) {
  const { data: card } = await client.from("gift_cards").select("*").eq("id", id).maybeSingle();
  if (!card) return { ok: false, reason: "unknown" };
  if (giftStatus(card, now) !== "active") return { ok: false, reason: giftStatus(card, now) };
  const emailed = card.recipient_email ? await emailCard(card, { baseUrl }) : false;
  return { ok: true, card, emailed, whatsapp: whatsappFor(card, baseUrl) };
}

// ---- reminders (daily cron) ---------------------------------------------------------

/**
 * One pass: friends whose card ends within a week hear from us once, and
 * buyers who have not sent their card after a few days get one nudge.
 */
export async function runGiftReminders({ baseUrl, now = new Date(), send } = {}, client = supabaseAdmin()) {
  if (!client) return { reminded: 0, nudged: 0, skipped: "no database" };
  const mailer =
    send ||
    (async (to, mail, replyTo) => {
      const key = process.env.RESEND_API_KEY;
      if (!key) return false;
      const { error } = await new Resend(key).emails.send({ from: GIFT_FROM, to, replyTo, ...mail });
      if (error) console.error("[gift] reminder refused:", error);
      return !error;
    });
  const replyTo = process.env.ORDER_NOTIFICATION_EMAIL || undefined;
  let reminded = 0;
  let nudged = 0;

  // 1. friends: ends within GIFT_REMIND_DAYS_BEFORE days, not reminded yet
  const soon = addDays(now, GIFT_REMIND_DAYS_BEFORE).toISOString();
  const { data: ending, error: e1 } = await client
    .from("gift_cards")
    .select("*")
    .is("redeemed_at", null)
    .is("voided_at", null)
    .is("reminded_at", null)
    .not("recipient_email", "is", null)
    .gt("expires_at", now.toISOString())
    .lte("expires_at", soon)
    .limit(200);
  if (e1) throw new Error(e1.message);
  for (const card of ending || []) {
    const { data: claimed } = await client.from("gift_cards").update({ reminded_at: now.toISOString() }).eq("id", card.id).is("reminded_at", null).select("id");
    if (!claimed?.length) continue;
    if (await mailer(card.recipient_email, buildGiftReminderEmail({ card, baseUrl, now }), replyTo)) reminded += 1;
  }

  // 2. buyers: online cards never sent, bought more than GIFT_NUDGE_AFTER_DAYS ago, one nudge per order
  const before = addDays(now, -GIFT_NUDGE_AFTER_DAYS).toISOString();
  const { data: unsent, error: e2 } = await client
    .from("gift_cards")
    .select("*")
    .eq("source", "online")
    .is("sent_at", null)
    .is("voided_at", null)
    .is("giver_nudged_at", null)
    .lte("created_at", before)
    .limit(300);
  if (e2) throw new Error(e2.message);
  const byOrder = new Map();
  for (const c of unsent || []) {
    if (giftStatus(c, now) !== "unsent" || !c.giver_email || !c.send_token) continue;
    if (!byOrder.has(c.send_token)) byOrder.set(c.send_token, []);
    byOrder.get(c.send_token).push(c);
  }
  for (const [token, cards] of byOrder) {
    const ids = cards.map((c) => c.id);
    const { data: claimed } = await client.from("gift_cards").update({ giver_nudged_at: now.toISOString() }).in("id", ids).is("giver_nudged_at", null).select("id");
    if (!claimed?.length) continue;
    const mail = buildGiverNudgeEmail({ giverName: cards[0].giver_name, count: claimed.length, sendUrl: sendUrlFor(token, baseUrl) });
    if (await mailer(cards[0].giver_email, mail, replyTo)) nudged += 1;
  }
  return { reminded, nudged };
}
