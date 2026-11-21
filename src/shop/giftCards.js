// ---------------------------------------------------------------------------
// Gift cards: "Buy a hat, gift a friend $25". Shared by the browser (cart,
// thank you page, staff portal) and the server (checkout, webhook, api/gift).
// Pure: no database, no Stripe, no fetch.
//
// THE RULES (agreed with Deborah and Nadim, Nov 2026):
//   - every hat bought online comes with ONE $25 card, and it is for a
//     friend: the buyer types the friend's name and email after paying and
//     the card is emailed straight to the friend. The buyer gets nothing.
//   - a hat bought WITH a gift card does not create another card.
//   - the friend must be new: no paid order under that email. One card per
//     person waiting at a time.
//   - the card is locked to the friend's email: checkout only applies it to
//     that email, and Stripe's page is locked to it.
//   - 60 days from the day the friend receives it. Hats only (every line in
//     the online cart is a hat, so the $25 Stripe coupon covers that).
//   - in store: Deborah registers the sale in the portal and sends the card
//     from the same computer, by email and/or a WhatsApp message already
//     written for her.
//   - reminders: the friend hears from us 7 days before it ends, and a buyer
//     who never sent their card gets one nudge after 3 days.
// ---------------------------------------------------------------------------

export const GIFT_AMOUNT_CENTS = 2500;
export const GIFT_VALID_DAYS = 60;
/** An online card not sent this long after the purchase can no longer be sent. */
export const GIFT_SEND_WINDOW_DAYS = 60;
export const GIFT_REMIND_DAYS_BEFORE = 7;
export const GIFT_NUDGE_AFTER_DAYS = 3;

/** The Stripe coupon behind every card ($25 off once). Created on first use. */
export const GIFT_COUPON_ID = "TC-GIFT-25";
/** Checkout session metadata key that carries the card code. */
export const GIFT_METADATA_KEY = "gift";
export const GIFT_EMAIL_METADATA_KEY = "gift_email";

// No 0/O, 1/I/L: the code gets read out loud and typed off a phone.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const GIFT_CODE_PATTERN = /^TC-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

/** "  tc-8k4p2m " -> "TC-8K4P2M". Also accepts "TC8K4P2M". */
export function normalizeGiftCode(code) {
  const raw = String(code ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, "");
  const m = raw.match(/^TC-?([A-Z0-9]{6})$/);
  return m ? `TC-${m[1]}` : raw.slice(0, 20);
}

export const isGiftCode = (code) => GIFT_CODE_PATTERN.test(normalizeGiftCode(code));

/** A fresh code. `random` returns a float in [0, 1) (crypto backed on the server). */
export function makeGiftCode(random = Math.random) {
  let s = "";
  for (let i = 0; i < 6; i += 1) s += ALPHABET[Math.floor(random() * ALPHABET.length) % ALPHABET.length];
  return `TC-${s}`;
}

const DAY = 24 * 60 * 60 * 1000;
export const addDays = (date, days) => new Date(new Date(date).getTime() + days * DAY);

/**
 * Where a card stands:
 *   unsent    bought, the buyer has not sent it yet
 *   active    sent, can be used
 *   redeemed  used (online or in store)
 *   expired   sent and past its date, or never sent in time
 *   void      cancelled by staff
 */
export function giftStatus(card, now = new Date()) {
  const c = card || {};
  const t = new Date(now).getTime();
  if (c.voided_at) return "void";
  if (c.redeemed_at) return "redeemed";
  if (!c.sent_at) {
    if (c.created_at && addDays(c.created_at, GIFT_SEND_WINDOW_DAYS).getTime() < t) return "expired";
    return "unsent";
  }
  if (c.expires_at && new Date(c.expires_at).getTime() < t) return "expired";
  return "active";
}

/** Whole days left before a card ends (0 on its last day), or null. */
export function daysLeft(card, now = new Date()) {
  if (!card?.expires_at) return null;
  return Math.max(0, Math.ceil((new Date(card.expires_at).getTime() - new Date(now).getTime()) / DAY));
}

/** "Jan 20, 2027", in El Paso time. */
export const giftDate = (iso) =>
  iso ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Denver" }).format(new Date(iso)) : "";

export const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

/** The friend's page for a card. */
export const giftUrl = (code, base = "https://tippincowgirl.com") => `${String(base).replace(/\/+$/, "")}/gift/${normalizeGiftCode(code)}`;

/**
 * Digits for wa.me. Ten digits are taken as a US number (+1); anything with
 * a country code (+52 for Mexico) is kept as typed. Null when it cannot be a
 * phone number.
 */
export function waNumber(phone) {
  const raw = String(phone || "").trim();
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  if (digits.length === 10 && !raw.startsWith("+")) return `1${digits}`;
  return digits;
}

/** The message that goes with the card, by WhatsApp or as a text. */
export function giftMessage({ to, from, code, url, expiresAt }) {
  const hi = firstName(to) ? `Hi ${firstName(to)}! ` : "Hi! ";
  const who = firstName(from) ? `${firstName(from)} sent you` : "You just got";
  const until = expiresAt ? ` It is good until ${giftDate(expiresAt)}.` : "";
  return `${hi}${who} a $25 Tippin' Cowgirl gift card toward your own custom hat 🤠${until} Build your hat here: ${url} (code ${code})`;
}

/** wa.me link with the message filled in. Without a number WhatsApp asks who to send it to. */
export function whatsappLink(phone, text) {
  const n = waNumber(phone);
  return `https://wa.me/${n || ""}?text=${encodeURIComponent(text)}`;
}

/** What the customer reads when a card is refused at checkout or when sending, by reason. */
export const GIFT_MESSAGES = {
  unknown: "We could not find that gift card. Check the code and try again.",
  bad_email: "Enter the email your gift card was sent to.",
  wrong_email: "This gift card belongs to a different email. Use the email it was sent to.",
  not_sent: "This gift card has not been sent to anyone yet.",
  used: "This gift card was already used.",
  expired: "This gift card has expired.",
  void: "This gift card is no longer active.",
  not_new: "Gift cards are for new customers, and this email has already ordered with us.",
  unavailable: "Gift cards cannot be applied right now. Try again in a moment, or check out without it.",
  // sending
  same_email: "That is your own email. The $25 is for a friend.",
  already_has: "That friend already has a Tippin' gift card waiting. Pick someone else.",
  already_sent: "This gift card was already sent.",
  no_contact: "Add your friend's email or WhatsApp.",
  bad_phone: "That WhatsApp number does not look right. Include the country code for numbers outside the US (+52 for Mexico).",
  bad_name: "Add your friend's name.",
};
