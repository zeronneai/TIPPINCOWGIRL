// ---------------------------------------------------------------------------
// /pilates: "Merry Little Pilates", Tippin' Cowgirl x House of Beauty, and
// /pilates/ticket?session_id=... after Stripe.
//
// $85 per person, paid in full online: a hat, charcuterie trays, a wellness
// shot, a Pilates class and a line dancing class. Same page, form and Stripe
// flow as the other events (TicketedEvent.jsx); the tickets land in the
// portal under Tickets. Red tones only (House of Beauty asked for red).
// ---------------------------------------------------------------------------

import { getTicketedEvent, money } from "../events/ticketed.js";
import TicketedEvent from "./TicketedEvent.jsx";
import "./MerryLittlePilates.css";

const EVENT = getTicketedEvent("merry-little-pilates-2026");
const PRICE = money(EVENT.priceCents);

const INCLUDED = [
  { icon: "🤠", label: "Your hat" },
  { icon: "🧘‍♀️", label: "Pilates class" },
  { icon: "👢", label: "Line dancing class" },
  { icon: "🥂", label: "Wellness shot" },
  { icon: "🧀", label: "Charcuterie trays" },
];

const CONTENT = {
  pageClass: "byb--mlp",
  kicker: "Tippin' Cowgirl x House of Beauty",
  title: (
    <>
      Merry Little <span>Pilates</span>
    </>
  ),
  facts: [
    { b: EVENT.dateLabel, span: EVENT.timeLabel },
    { b: EVENT.venue, span: "Limited seats" },
  ],
  // hecha con código: el sombrero rojo sobre terciopelo rojo con luces
  media: { poster: "/events/merry-little-pilates/hero.jpg" },
  heroCta: "Get your ticket",
  marquee: "✦ Pilates ✦ Line dancing ✦ Your hat ✦ Wellness shot ✦ Charcuterie ✦ Merry Little Pilates",
  intro: (
    <>
      <p>
        Pilates, line dancing and a brand new hat, all with a little Christmas magic 🎄 We're teaming up with{" "}
        <b>House of Beauty</b> for a very merry day at the hat bar.
      </p>
      <ul className="mlp-included">
        {INCLUDED.map((it) => (
          <li key={it.label}>
            <span aria-hidden>{it.icon}</span>
            {it.label}
          </li>
        ))}
      </ul>
    </>
  ),
  deal: {
    heading: "Your ticket",
    body: (
      <>
        <p>
          <b>{PRICE} per person</b>, everything included: your hat, charcuterie trays, a wellness shot, a Pilates class
          and a line dancing class.
        </p>
        <p className="byb-special">
          <b>Seats are limited,</b> so grab yours before they're gone.
        </p>
      </>
    ),
  },
  form: {
    heading: "Get your ticket",
    guestLabel: "Bringing friends? Their names",
    guestPlaceholder: "Your friends' names",
    quantityLabel: "Tickets",
    totalLabel: "Total",
    defaultQuantity: 1,
    quantityHint: () => "One ticket per person. Each one includes a hat.",
    payLabel: (total) => `Pay ${total} and save my spot`,
  },
  calendarDetails:
    "Merry Little Pilates, Tippin' Cowgirl x House of Beauty. Bring your ticket number. Your ticket includes your hat, charcuterie trays, a wellness shot, a Pilates class and a line dancing class.",
};

export default function MerryLittlePilates({ path }) {
  return <TicketedEvent event={EVENT} content={CONTENT} path={path} />;
}
