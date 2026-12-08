// ---------------------------------------------------------------------------
// /pilates: "Merry Little Pilates", Tippin' Cowgirl x House of Beauty, and
// /pilates/ticket?session_id=... after Stripe.
//
// $85 per person, paid in full online: a hat, charcuterie trays, a wellness
// shot, a Pilates class and a line dancing class. Same page, form and Stripe
// flow as the other events (TicketedEvent.jsx); the tickets land in the
// portal under Tickets. Wine and cream, like the invitation flyers.
//
// Opening the page: the invitation arrives as a letter (EnvelopeIntro). The
// red envelope ("You've got mail"), tap or swipe and the invitation slides
// out of it, swipe again for the details, then straight to the tickets. It
// shows once per visit; "Skip" or Escape closes it.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react";
import { getTicketedEvent, money } from "../events/ticketed.js";
import TicketedEvent from "./TicketedEvent.jsx";
import "./MerryLittlePilates.css";

// dos clases (9:00 y 10:30 AM), cada una con sus lugares; el comprador escoge la hora en el formulario
const EVENT = getTicketedEvent("merry-little-pilates-2026-0900");
const PRICE = money(EVENT.priceCents);

const INCLUDED = [
  { icon: "🤠", label: "Your hat" },
  { icon: "🧘‍♀️", label: "30 min of Pilates" },
  { icon: "👢", label: "30 min of line dancing" },
  { icon: "🥂", label: "Wellness shot" },
  { icon: "🧀", label: "Charcuterie trays" },
];

const IMG = "/events/merry-little-pilates";
const SLIDES = [
  { src: `${IMG}/mail.webp`, alt: "A wine red envelope that says You've got mail, from Tippin Cowgirl." },
  { src: `${IMG}/invite.webp`, alt: "You're invited: Merry Little Pilates, Saturday, December 19." },
  {
    src: `${IMG}/details.webp`,
    alt: "Merry Little Pilates, Tippin Cowgirl x House of Beauty. Saturday, December 19, 2026. Ticketed event, limited seats, $85. Includes a hat, charcuterie trays, a wellness shot, Pilates and a line dancing class. The Shoppes at Solana, 750 Sunland Park Dr, El Paso, TX.",
  },
];
const SEEN_KEY = "mlp-letter-opened";

function seenAlready() {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** The letter: three slides over the page, the first one opens like an envelope. */
function EnvelopeIntro() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const touch = useRef(null);
  const closeBtn = useRef(null);

  useEffect(() => {
    // solo en la página del evento, nunca en /pilates/ticket
    if (window.location.pathname.endsWith("/ticket") || seenAlready()) return;
    setOpen(true);
  }, []);

  const close = (toTickets) => {
    setOpen(false);
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* private mode: it shows again next time, nothing breaks */
    }
    if (toTickets) setTimeout(() => document.getElementById("tickets")?.scrollIntoView({ behavior: "smooth" }), 80);
  };
  const next = () => (step < SLIDES.length - 1 ? setStep(step + 1) : close(true));
  const prev = () => step > 0 && setStep(step - 1);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") close(false);
      else if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") next();
      else if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  });

  if (!open) return null;

  const onPointerDown = (e) => (touch.current = { x: e.clientX, y: e.clientY });
  const onPointerUp = (e) => {
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) (dx < 0 ? next : prev)();
    else if (dy < -40) next(); // pull the letter up
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) next(); // a tap
  };

  return (
    <div className={`mlp-letter mlp-letter--s${step}`} role="dialog" aria-modal="true" aria-label="Merry Little Pilates invitation">
      <div className="mlp-letter-bg" style={{ "--bg": `url(${SLIDES[step].src})` }} aria-hidden />
      <div className="mlp-letter-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        {SLIDES.map((sl, i) => (
          <img
            key={sl.src}
            src={sl.src}
            alt={i === step ? sl.alt : ""}
            aria-hidden={i !== step}
            className={`mlp-slide${i === step ? " is-on" : ""}${i < step ? " is-past" : ""}`}
            draggable={false}
            decoding="async"
            fetchpriority={i === 0 ? "high" : undefined}
          />
        ))}
      </div>
      <div className="mlp-letter-ui">
        <div className="mlp-dots" aria-hidden>
          {SLIDES.map((sl, i) => (
            <span key={sl.src} className={i === step ? "is-on" : ""} />
          ))}
        </div>
        {step === SLIDES.length - 1 ? (
          <button type="button" className="mlp-letter-cta" onClick={() => close(true)}>
            Get your ticket, {PRICE}
          </button>
        ) : (
          <button type="button" className="mlp-letter-cta mlp-letter-cta--soft" onClick={next}>
            {step === 0 ? "Open the letter" : "See the details"}
          </button>
        )}
        <button type="button" className="mlp-letter-skip" ref={closeBtn} onClick={() => close(false)}>
          Skip
        </button>
      </div>
    </div>
  );
}

const CONTENT = {
  pageClass: "byb--mlp",
  decor: <EnvelopeIntro />,
  kicker: "Tippin' Cowgirl x House of Beauty Medspa",
  title: (
    <>
      Merry Little <span>Pilates</span>
    </>
  ),
  facts: [
    { b: EVENT.dateLabel, span: "9 AM to 1 PM" },
    { b: "Two classes", span: "9:00 or 10:30 AM" },
  ],
  // hecha con código: el sombrero crema sobre terciopelo vino con luces
  media: { poster: "/events/merry-little-pilates/hero.jpg" },
  heroCta: "Get your ticket",
  marquee: "✦ Pilates ✦ Line dancing ✦ Your hat ✦ Wellness shot ✦ Charcuterie ✦ Merry Little Pilates",
  intro: (
    <>
      <p>
        Pilates, line dancing and a brand new hat, all with a little Christmas magic 🎄 We're teaming up with{" "}
        <b>House of Beauty Medspa</b> for a very merry morning at the hat bar.
      </p>
      <p className="byb-special">
        <b>Two classes: 9:00 AM or 10:30 AM.</b> Each one is an hour, 30 minutes of Pilates and 30 minutes of line
        dancing. Pick your time when you get your ticket.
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
  flyer: { src: SLIDES[2].src, width: 1080, height: 1346, alt: SLIDES[2].alt },
  deal: {
    heading: "Your ticket",
    body: (
      <>
        <p>
          <b>{PRICE} per person</b>, everything included: your class (Pilates and line dancing), a wellness shot,
          charcuterie trays and your cowgirl hat.
        </p>
        <p>📍 {EVENT.venue}, The Shoppes at Solana, El Paso.</p>
        <p className="byb-special">
          <b>Seats are limited in each class,</b> so grab yours before they're gone.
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
    "Merry Little Pilates, Tippin' Cowgirl x House of Beauty Medspa. Bring your ticket number. Your ticket includes your class (30 minutes of Pilates and 30 of line dancing), a wellness shot, charcuterie trays and your cowgirl hat.",
};

export default function MerryLittlePilates({ path }) {
  return <TicketedEvent event={EVENT} content={CONTENT} path={path} />;
}
