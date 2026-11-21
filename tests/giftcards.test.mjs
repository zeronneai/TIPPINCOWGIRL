// Gift cards: the shared rules, the server logic against an in-memory
// database, the emails and the friend's page. See src/shop/giftCards.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  GIFT_CODE_PATTERN,
  giftMessage,
  giftStatus,
  isGiftCode,
  makeGiftCode,
  normalizeGiftCode,
  waNumber,
  whatsappLink,
} from "../src/shop/giftCards.js";
import { buildGiftEmail, buildGiftReminderEmail, buildGiverNudgeEmail } from "../src/shop/giftEmail.js";
import { buildCustomerEmail } from "../src/shop/customerEmail.js";
import { discountOf } from "../src/shop/promos.js";
import {
  checkGiftCard,
  createInStoreCard,
  ensureCardsForSession,
  redeemFromSession,
  runGiftReminders,
  sendOnlineCard,
  sendTokenFor,
  staffRedeem,
} from "../api/_lib/giftcards.js";
import { memoryDb, paidSession } from "./gift-fakes.mjs";

process.env.RESEND_API_KEY = "";
const LONG_DASH = new RegExp("[\\u2013\\u2014]");

test("codes: TC- plus six unambiguous characters, typed any way", () => {
  for (let i = 0; i < 200; i += 1) assert.match(makeGiftCode(), GIFT_CODE_PATTERN);
  assert.equal(normalizeGiftCode(" tc-8k4p2m "), "TC-8K4P2M");
  assert.equal(normalizeGiftCode("tc8k4p2m"), "TC-8K4P2M");
  assert.ok(isGiftCode("tc-8k4p2m"));
  assert.ok(!isGiftCode("GIVEAWAY10"));
  assert.ok(!isGiftCode("TC-8K4P2O"), "no letter O");
});

test("status: unsent, active, used, expired, cancelled", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  assert.equal(giftStatus({ created_at: "2026-11-30T00:00:00Z" }, now), "unsent");
  assert.equal(giftStatus({ created_at: "2026-09-01T00:00:00Z" }, now), "expired", "never sent within 60 days");
  assert.equal(giftStatus({ sent_at: "2026-11-30T00:00:00Z", expires_at: "2027-01-29T00:00:00Z" }, now), "active");
  assert.equal(giftStatus({ sent_at: "2026-09-30T00:00:00Z", expires_at: "2026-11-29T00:00:00Z" }, now), "expired");
  assert.equal(giftStatus({ sent_at: "x", redeemed_at: "y" }, now), "redeemed");
  assert.equal(giftStatus({ sent_at: "x", voided_at: "y" }, now), "void");
});

test("WhatsApp: US numbers get +1, Mexico keeps +52, the message is filled in", () => {
  assert.equal(waNumber("(915) 555-0100"), "19155550100");
  assert.equal(waNumber("+52 656 123 4567"), "526561234567");
  assert.equal(waNumber("123"), null);
  const msg = giftMessage({ to: "Ana Ruiz", from: "Sofia Lopez", code: "TC-8K4P2M", url: "https://tippincowgirl.com/gift/TC-8K4P2M", expiresAt: "2027-01-20T18:00:00Z" });
  assert.match(msg, /^Hi Ana! Sofia sent you a \$25 Tippin' Cowgirl gift card/);
  assert.match(msg, /Jan 20, 2027/);
  assert.doesNotMatch(msg, LONG_DASH);
  assert.match(whatsappLink("9155550100", msg), /^https:\/\/wa\.me\/19155550100\?text=Hi%20Ana/);
  assert.match(whatsappLink("", msg), /^https:\/\/wa\.me\/\?text=/, "no number: WhatsApp asks who");
});

test("a paid order makes one card per hat, once, and a gift card purchase makes none", async () => {
  const db = memoryDb();
  const s = paidSession({ hats: 2 });
  const a = await ensureCardsForSession(s, db);
  assert.equal(a.cards.length, 2);
  assert.equal(a.token, sendTokenFor(s.id));
  assert.ok(a.cards.every((c) => GIFT_CODE_PATTERN.test(c.code) && c.giver_email === "buyer@mail.com" && !c.sent_at));
  const b = await ensureCardsForSession(s, db);
  assert.equal(db.tables.gift_cards.length, 2, "a repeat delivery makes nothing new");
  assert.deepEqual(b.cards.map((c) => c.code), a.cards.map((c) => c.code));

  const withGift = await ensureCardsForSession(paidSession({ id: "cs_test_2", gift: "TC-8K4P2M" }), db);
  assert.equal(withGift.cards.length, 0);
  assert.equal(db.tables.gift_cards.length, 2);
});

test("sending: the friend, not the buyer, and only someone new", async () => {
  const db = memoryDb({ orders: [{ id: "o1", customer_email: "Old_Customer@mail.com" }] });
  const s = paidSession({ hats: 2 });
  const { token, cards } = await ensureCardsForSession(s, db);
  const send = (cardId, extra) => sendOnlineCard({ token, cardId, name: "Ana Ruiz", email: "ana@mail.com", ...extra }, { baseUrl: "https://tippincowgirl.com" }, db);

  assert.equal((await send(cards[0].id, { email: "BUYER@mail.com" })).reason, "same_email");
  assert.equal((await send(cards[0].id, { email: "old_customer@mail.com" })).reason, "not_new");
  assert.equal((await send(cards[0].id, { email: "nope" })).reason, "bad_email");
  assert.equal((await send(cards[0].id, { name: " " })).reason, "bad_name");
  assert.equal((await sendOnlineCard({ token: "wrong-token-xxxxxxxx", cardId: cards[0].id, name: "A", email: "a@b.co" }, {}, db)).reason, "unknown");

  const ok = await send(cards[0].id, { phone: "915 555 0100", note: "You need one!" });
  assert.equal(ok.ok, true);
  assert.equal(ok.card.recipient_email, "ana@mail.com");
  const days = (Date.parse(ok.card.expires_at) - Date.parse(ok.card.sent_at)) / 864e5;
  assert.equal(days, 60);
  assert.match(ok.whatsapp, /^https:\/\/wa\.me\/19155550100\?text=Hi%20Ana!%20Sofia/);

  assert.equal((await send(cards[0].id, { email: "maria@mail.com" })).reason, "already_sent");
  assert.equal((await send(cards[1].id)).reason, "already_has", "same friend twice");
  assert.equal((await send(cards[1].id, { name: "Maria", email: "maria@mail.com" })).ok, true);
});

test("checkout check: locked to the friend's email, new customers, not used", async () => {
  const db = memoryDb();
  const { token, cards } = await ensureCardsForSession(paidSession(), db);
  const code = cards[0].code;
  assert.equal((await checkGiftCard(code, "ana@mail.com", {}, db)).reason, "not_sent");
  await sendOnlineCard({ token, cardId: cards[0].id, name: "Ana", email: "ana@mail.com" }, {}, db);
  assert.equal((await checkGiftCard(code, "other@mail.com", {}, db)).reason, "wrong_email");
  assert.equal((await checkGiftCard("TC-ZZZZZZ", "ana@mail.com", {}, db)).reason, "unknown");
  const ok = await checkGiftCard(code.toLowerCase(), " ANA@mail.com ", {}, db);
  assert.equal(ok.ok, true);
  assert.equal(ok.email, "ana@mail.com");

  assert.equal((await redeemFromSession({ id: "cs_paid", metadata: { gift: code } }, db)).marked, true);
  assert.equal((await redeemFromSession({ id: "cs_paid", metadata: { gift: code } }, db)).marked, false, "idempotent");
  assert.equal((await checkGiftCard(code, "ana@mail.com", {}, db)).reason, "used");

  const later = new Date(Date.now() + 61 * 864e5);
  const db2 = memoryDb();
  const r2 = await ensureCardsForSession(paidSession({ id: "cs_x" }), db2);
  await sendOnlineCard({ token: r2.token, cardId: r2.cards[0].id, name: "B", email: "b@mail.com" }, {}, db2);
  assert.equal((await checkGiftCard(r2.cards[0].code, "b@mail.com", { now: later }, db2)).reason, "expired");
});

test("in store: WhatsApp only works, and the first new email to check out claims it", async () => {
  const db = memoryDb({ orders: [{ id: "o1", customer_email: "old@mail.com" }] });
  assert.equal((await createInStoreCard({ giver: { name: "Lupe" }, recipient: { name: "Caro" } }, {}, db)).reason, "no_contact");
  assert.equal((await createInStoreCard({ giver: { name: "Lupe" }, recipient: { name: "Caro", phone: "12" } }, {}, db)).reason, "bad_phone");
  const r = await createInStoreCard({ giver: { name: "Lupe Diaz" }, recipient: { name: "Caro", phone: "+52 656 123 4567" }, staffEmail: "deborah@tippin.com" }, { baseUrl: "https://tippincowgirl.com" }, db);
  assert.equal(r.ok, true);
  assert.equal(r.card.source, "in_store");
  assert.equal(r.card.sent_via, "whatsapp");
  assert.match(r.whatsapp, /^https:\/\/wa\.me\/526561234567\?text=Hi%20Caro!%20Lupe%20sent%20you/);
  assert.equal((await checkGiftCard(r.card.code, "old@mail.com", {}, db)).reason, "not_new");
  assert.equal((await checkGiftCard(r.card.code, "caro@mail.com", {}, db)).ok, true);
  assert.equal((await checkGiftCard(r.card.code, "someone@mail.com", {}, db)).reason, "wrong_email", "claimed by the first");
  assert.equal((await staffRedeem(r.card.id, "deborah@tippin.com", db)).ok, true);
  assert.equal((await staffRedeem(r.card.id, "deborah@tippin.com", db)).reason, "used");
});

test("reminders: the friend a week before, the buyer once after three days", async () => {
  const db = memoryDb();
  const now = new Date();
  const { token, cards } = await ensureCardsForSession(paidSession({ hats: 2 }), db);
  // one card sent 55 days ago (ends in 5), one never sent and bought 4 days ago
  await sendOnlineCard({ token, cardId: cards[0].id, name: "Ana", email: "ana@mail.com" }, { now: new Date(now.getTime() - 55 * 864e5) }, db);
  db.tables.gift_cards.forEach((c) => (c.created_at = new Date(now.getTime() - 4 * 864e5).toISOString()));
  const sent = [];
  const mailer = async (to, mail) => (sent.push({ to, subject: mail.subject, text: mail.text }), true);
  const r = await runGiftReminders({ baseUrl: "https://tippincowgirl.com", now, send: mailer }, db);
  assert.deepEqual(r, { reminded: 1, nudged: 1 });
  assert.equal(sent[0].to, "ana@mail.com");
  assert.match(sent[0].subject, /ends in 5 days/);
  assert.equal(sent[1].to, "buyer@mail.com");
  assert.match(sent[1].text, /send-gift\?t=/);
  const again = await runGiftReminders({ baseUrl: "https://tippincowgirl.com", now, send: mailer }, db);
  assert.deepEqual(again, { reminded: 0, nudged: 0 }, "once each");
});

test("emails: the card, the reminder, the nudge and the confirmation block, no long dashes", () => {
  const card = { code: "TC-8K4P2M", recipient_name: "Ana Ruiz", giver_name: "Sofia Lopez", note: "Te va a <b>encantar</b>", expires_at: "2027-01-20T18:00:00Z", sent_at: "2026-11-21T18:00:00Z" };
  const g = buildGiftEmail({ card, baseUrl: "https://tippincowgirl.com" });
  assert.match(g.subject, /^Sofia sent you \$25/);
  assert.match(g.html, /https:\/\/tippincowgirl\.com\/gift\/TC-8K4P2M/);
  assert.match(g.html, /Te va a &lt;b&gt;encantar/, "escaped");
  assert.match(g.text, /Code: TC-8K4P2M/);
  const r = buildGiftReminderEmail({ card, now: new Date("2027-01-15T18:00:00Z") });
  assert.match(r.subject, /ends in 5 days/);
  const n = buildGiverNudgeEmail({ giverName: "Sofia", count: 2, sendUrl: "https://tippincowgirl.com/send-gift?t=abc" });
  assert.match(n.html, /send-gift\?t=abc/);
  const c = buildCustomerEmail({ session: paidSession(), gift: { count: 1, sendUrl: "https://tippincowgirl.com/send-gift?t=abc" } });
  assert.match(c.html, /Gift a friend/);
  assert.match(c.text, /Send it here: https:\/\/tippincowgirl\.com\/send-gift\?t=abc/);
  assert.doesNotMatch(buildCustomerEmail({ session: paidSession() }).html, /Gift a friend/);
  for (const m of [g, r, n]) assert.doesNotMatch(m.html + m.text + m.subject, LONG_DASH);
});

test("the gift card shows as the order's discount code", () => {
  assert.deepEqual(discountOf({ metadata: { gift: "TC-8K4P2M" }, total_details: { amount_discount: 2500 } }), { amount: 2500, code: "TC-8K4P2M" });
});

test("wiring: rewrite for /gift/<code>, daily cron, portal section, no long dashes in the new files", () => {
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(vercel.rewrites[0], { source: "/gift/:code", destination: "/api/gift?view=:code" });
  assert.equal(vercel.crons[0].path, "/api/gift?cron=reminders");
  const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
  assert.match(schema, /create table if not exists public\.gift_cards/);
  assert.match(schema, /unique \(giver_session, seq\)/);
  for (const f of ["src/shop/giftCards.js", "src/shop/giftEmail.js", "api/gift.js", "api/_lib/giftcards.js", "src/components/GiftSender.jsx", "src/admin/GiftCardsScreen.jsx"])
    assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), LONG_DASH, f);
});
