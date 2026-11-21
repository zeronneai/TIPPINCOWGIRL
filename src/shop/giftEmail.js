// ---------------------------------------------------------------------------
// The gift card emails. Pure, server side only, same rules as
// customerEmail.js: tables, inline styles, readable with images blocked,
// everything a person typed escaped.
//
//   buildGiftEmail          to the friend: the card itself
//   buildGiftReminderEmail  to the friend, a week before it ends
//   buildGiverNudgeEmail    to the buyer who has not sent their card yet
//   giftBlockHtml/Text      the "you have $25 to give" block inside the
//                           buyer's order confirmation
// ---------------------------------------------------------------------------

import { esc } from "./orderEmail.js";
import { GIFT_VALID_DAYS, daysLeft, firstName, giftDate, giftUrl } from "./giftCards.js";

const SITE = "https://tippincowgirl.com";
const CARD_IMAGE = `${SITE}/email/gift-card.jpg`;

const CORAL = "#e8674a";
const CORAL_DEEP = "#b04e28";
const CREAM = "#faf1e2";
const INK = "#2b2118";
const MUTED = "#7a6a5c";
const LINE = "#e6d9c2";
const PANEL = "#fdf8ef";
const BROWN = "#3a2417";
const SERIF = "font-family: Georgia, 'Times New Roman', Times, serif;";
const SANS = "font-family: Arial, Helvetica, sans-serif;";

const p = (html, extra = "") => `<p style="${SANS} font-size: 15px; line-height: 1.6; color: ${INK}; margin: 0 0 14px 0;${extra}">${html}</p>`;
const h = (html, size = 24) => `<p style="${SERIF} font-size: ${size}px; line-height: 1.3; color: ${INK}; margin: 0 0 12px 0;">${html}</p>`;

const button = (href, label) => `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 6px 0 18px 0;">
                <tr><td style="background-color: ${CORAL}; border-radius: 8px;">
                  <a href="${esc(href)}" style="${SANS} display: inline-block; padding: 14px 26px; font-size: 16px; font-weight: bold; color: #ffffff; text-decoration: none;">${esc(label)}</a>
                </td></tr>
              </table>`;

/** The card picture plus its details as real text (the picture can be blocked). */
function cardBlock(card) {
  const cell = (label, value) => `
                    <td style="padding: 0 14px 0 0; vertical-align: top;">
                      <p style="${SANS} font-size: 10px; font-weight: bold; letter-spacing: 1.5px; text-transform: uppercase; color: ${CORAL}; margin: 0 0 3px 0;">${esc(label)}</p>
                      <p style="${SERIF} font-size: 17px; color: #fbf3e6; margin: 0;">${esc(value)}</p>
                    </td>`;
  const cells = [
    card.recipient_name ? cell("For", firstName(card.recipient_name)) : "",
    card.giver_name ? cell("From", firstName(card.giver_name)) : "",
    cell("Code", card.code),
    card.expires_at ? cell("Valid until", giftDate(card.expires_at)) : "",
  ].join("");
  return `
              <img src="${CARD_IMAGE}" width="552" alt="Tippin' Cowgirl gift card, $25 toward a custom hat" style="display: block; width: 100%; max-width: 552px; height: auto; border: 0; border-radius: 14px; margin: 0 0 0 0;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: ${BROWN}; border-radius: 12px; margin: 10px 0 18px 0;">
                <tr><td style="padding: 14px 16px;">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${cells}
                  </tr></table>
                </td></tr>
              </table>`;
}

function frame(title, inner, footerNote = "") {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin: 0; padding: 0; background-color: ${CREAM};">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: ${CREAM};">
    <tr>
      <td align="center" style="padding: 16px 12px 28px 12px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width: 100%; max-width: 600px; background-color: #ffffff; border: 1px solid ${LINE}; border-radius: 10px;">
          <tr>
            <td align="center" style="padding: 24px 24px 16px 24px; background-color: ${CREAM}; border-radius: 10px 10px 0 0;">
              <img src="${SITE}/email/logo.png" width="170" alt="Tippin' Cowgirl" style="display: block; width: 170px; max-width: 100%; height: auto; border: 0; margin: 0 auto 10px auto;">
              <p style="${SANS} font-size: 10px; font-weight: bold; color: ${CORAL_DEEP}; text-transform: uppercase; letter-spacing: 2px; margin: 0;">Custom Hat Bar &bull; El Paso, TX</p>
            </td>
          </tr>
          <tr><td style="height: 5px; background-color: ${CORAL}; font-size: 0; line-height: 0;">&nbsp;</td></tr>
          <tr>
            <td style="padding: 26px 24px 8px 24px;">${inner}
            </td>
          </tr>
          <tr>
            <td align="center" style="padding: 20px 24px; background-color: ${CREAM}; border-radius: 0 0 10px 10px; border-top: 1px solid ${LINE};">
              <p style="${SANS} font-size: 12px; line-height: 1.6; color: ${MUTED}; margin: 0;">${footerNote || "Questions? Just reply to this email."}<br>The Shoppes at Solana, 750 Sunland Park Dr, El Paso, TX</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const FINE_PRINT = `Good for $25 toward one custom hat, online or at the hat bar. For new customers, one card per person, locked to the email it was sent to. Not redeemable for cash.`;

/** To the friend: the card. */
export function buildGiftEmail({ card, baseUrl = SITE }) {
  const c = card || {};
  const to = firstName(c.recipient_name);
  const from = firstName(c.giver_name);
  const url = giftUrl(c.code, baseUrl);
  const subject = from ? `${from} sent you $25 toward a custom hat 🤠` : "You got $25 toward a custom hat 🤠";
  const note = String(c.note || "").trim();

  const inner = `
              ${h(esc(to ? `${to}, this one's for you.` : "This one's for you."), 26)}
              ${p(
                from
                  ? `<b>${esc(from)}</b> just got a custom hat at Tippin' Cowgirl and picked you for this: <b>$25 toward a hat of your own</b>, built your way at our hat bar.`
                  : `Here is <b>$25 toward a custom hat of your own</b>, built your way at our hat bar.`
              )}
              ${note ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin: 0 0 16px 0;"><tr><td style="border-left: 3px solid ${CORAL}; padding: 4px 0 4px 14px; ${SERIF} font-size: 16px; font-style: italic; color: ${INK};">&ldquo;${esc(note)}&rdquo;${from ? `<br><span style="${SANS} font-size: 13px; font-style: normal; color: ${MUTED};">${esc(from)}</span>` : ""}</td></tr></table>` : ""}
              ${cardBlock(c)}
              ${button(url, "Build your hat")}
              ${p(`Online, the $25 comes off at checkout when you use this email. At the hat bar, just show this email or say the code.`, ` font-size: 14px; color: ${MUTED};`)}
              ${p(esc(FINE_PRINT), ` font-size: 12px; color: ${MUTED};`)}`;

  const text = [
    to ? `${to}, this one's for you.` : "This one's for you.",
    "",
    from ? `${from} just got a custom hat at Tippin' Cowgirl and picked you for this: $25 toward a hat of your own.` : "Here is $25 toward a custom hat of your own.",
    ...(note ? ["", `"${note}"${from ? ` (${from})` : ""}`] : []),
    "",
    `Code: ${c.code}`,
    ...(c.expires_at ? [`Valid until: ${giftDate(c.expires_at)}`] : []),
    "",
    `Build your hat: ${url}`,
    "",
    "Online, the $25 comes off at checkout when you use this email. At the hat bar, show this email or say the code.",
    "",
    FINE_PRINT,
  ].join("\n");

  return { subject, html: frame(subject, inner), text };
}

/** To the friend, a few days before the card ends. */
export function buildGiftReminderEmail({ card, baseUrl = SITE, now = new Date() }) {
  const c = card || {};
  const to = firstName(c.recipient_name);
  const from = firstName(c.giver_name);
  const left = daysLeft(c, now);
  const url = giftUrl(c.code, baseUrl);
  const when = left <= 1 ? "tomorrow" : `in ${left} days`;
  const subject = `Your $25 hat gift card ends ${when}`;
  const inner = `
              ${h(esc(`${to ? `${to}, your` : "Your"} $25 ends ${when}.`))}
              ${p(`${from ? `The gift card ${esc(from)} sent you` : "Your Tippin' Cowgirl gift card"} is good until <b>${esc(giftDate(c.expires_at))}</b>. Build your hat before then and the $25 comes off.`)}
              ${cardBlock(c)}
              ${button(url, "Use my $25")}`;
  const text = [
    `${to ? `${to}, your` : "Your"} $25 ends ${when}.`,
    "",
    `${from ? `The gift card ${from} sent you` : "Your Tippin' Cowgirl gift card"} is good until ${giftDate(c.expires_at)}.`,
    `Code: ${c.code}`,
    "",
    `Use it: ${url}`,
  ].join("\n");
  return { subject, html: frame(subject, inner), text };
}

/** To a buyer who has not sent their card(s) yet. */
export function buildGiverNudgeEmail({ giverName, count = 1, sendUrl }) {
  const name = firstName(giverName);
  const cards = count === 1 ? "a $25 gift card" : `${count} gift cards of $25`;
  const subject = `You still have ${count === 1 ? "$25" : `${count} x $25`} to give 🤠`;
  const inner = `
              ${h(esc(`${name ? `${name}, you` : "You"} still have ${cards} to give.`))}
              ${p(`Your hat came with ${cards} for a friend who has never ordered from us. Tell us who and we email it straight to them. It takes ten seconds.`)}
              <img src="${CARD_IMAGE}" width="552" alt="$25 Tippin' Cowgirl gift card" style="display: block; width: 100%; max-width: 552px; height: auto; border: 0; border-radius: 14px; margin: 0 0 18px 0;">
              ${button(sendUrl, "Send my gift card")}`;
  const text = [`${name ? `${name}, you` : "You"} still have ${cards} to give.`, "", `Your hat came with ${cards} for a friend who has never ordered from us. Send it here: ${sendUrl}`].join("\n");
  return { subject, html: frame(subject, inner), text };
}

/** The block inside the buyer's order confirmation. */
export function giftBlockHtml({ count = 1, sendUrl }) {
  if (!sendUrl || !count) return "";
  const what = count === 1 ? "a $25 gift card" : `${count} gift cards of $25`;
  return `
          <tr>
            <td style="padding: 22px 24px 0 24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: ${PANEL}; border: 2px solid ${CORAL}; border-radius: 10px;">
                <tr><td style="padding: 18px 18px 4px 18px;">
                  <p style="${SANS} font-size: 11px; font-weight: bold; color: ${CORAL_DEEP}; text-transform: uppercase; letter-spacing: 1.5px; margin: 0 0 8px 0;">Gift a friend</p>
                  ${h(esc(`Your hat came with ${what} for a friend.`), 20)}
                  ${p(`Pick someone who has never ordered from us. Tell us who, and we email it straight to them. It is good for ${GIFT_VALID_DAYS} days from the day they get it.`, " font-size: 14px;")}
                  ${button(sendUrl, count === 1 ? "Send my $25 gift card" : "Send my gift cards")}
                </td></tr>
              </table>
            </td>
          </tr>`;
}

export function giftBlockText({ count = 1, sendUrl }) {
  if (!sendUrl || !count) return [];
  const what = count === 1 ? "a $25 gift card" : `${count} gift cards of $25`;
  return ["GIFT A FRIEND", `  Your hat came with ${what} for a friend who has never ordered from us.`, `  Send it here: ${sendUrl}`, ""];
}
