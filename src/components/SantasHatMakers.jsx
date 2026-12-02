// ---------------------------------------------------------------------------
// /hatmakers: "Santa's Little Hat Makers", the kids' Christmas afternoon at
// the hat bar, and /hatmakers/ticket?session_id=... after Stripe.
//
// One $75 ticket per child, paid in full online (priceCents in
// src/events/ticketed.js). Same page, form and Stripe flow as the other
// ticketed events (TicketedEvent.jsx); the tickets land in the portal under
// Tickets on their own.
//
// What is only here: the Christmas dress (SantasHatMakers.css) and its
// motion, all CSS so it costs nothing: falling snow and little stars, a
// string of lights across the stage, the "what's included" tiles. Visitors
// who ask for less motion get none of it.
// ---------------------------------------------------------------------------

import { useEffect, useRef } from "react";
import { getTicketedEvent, money } from "../events/ticketed.js";
import flyer from "../assets/upcoming/santas-little-hat-makers.webp";
import TicketedEvent from "./TicketedEvent.jsx";
import "./SantasHatMakers.css";

const EVENT = getTicketedEvent("santas-little-hat-makers-2026");
const PRICE = money(EVENT.priceCents);

// ---- the snow ---------------------------------------------------------------------------------
// Fixed numbers instead of Math.random so the page looks the same on every
// load (and in tests). Every fifth flake is a little star, for the western.
const FLAKES = Array.from({ length: 34 }, (_, i) => {
  // stable pseudo random in 0..1, different for every flake and every n
  const r = (n) => {
    const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    left: `${(r(1) * 100).toFixed(2)}%`,
    size: `${(4 + r(2) * 7).toFixed(1)}px`,
    duration: `${(9 + r(3) * 11).toFixed(1)}s`,
    delay: `${(-r(4) * 20).toFixed(1)}s`,
    drift: `${(-30 + r(5) * 60).toFixed(0)}px`,
    opacity: (0.45 + r(6) * 0.5).toFixed(2),
    star: i % 5 === 0,
  };
});

function Snow() {
  return (
    <div className="xm-snow" aria-hidden>
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className={f.star ? "xm-flake xm-flake--star" : "xm-flake"}
          style={{
            left: f.left,
            "--size": f.size,
            "--drift": f.drift,
            opacity: f.opacity,
            animationDuration: f.duration,
            animationDelay: f.delay,
          }}
        >
          {f.star ? "✦" : ""}
        </span>
      ))}
    </div>
  );
}

// ---- the string of lights across the top of the stage ----------------------------------------
// The wire hangs from three nails (two sags). It is an SVG stretched to the
// stage width; the bulbs are plain elements placed on the same curve, so
// they keep their shape on a phone and on a wide screen.
const BULB_COLORS = ["#e2473b", "#f2c14e", "#3fa66b", "#faf1e2"];
const WIRE_HEIGHT = 74; // px, matches .xm-lights in the CSS
const BULBS = Array.from({ length: 13 }, (_, i) => {
  const t = (i + 0.5) / 13;
  const u = (t * 2) % 1; // position inside its sag
  const y = 8 + 88 * u * (1 - u); // the same quadratic the path draws, in viewBox units (0..44)
  return { left: `${(t * 100).toFixed(2)}%`, top: `${((y / 44) * WIRE_HEIGHT).toFixed(1)}px`, color: BULB_COLORS[i % BULB_COLORS.length], delay: `${(i % 4) * 0.45}s` };
});

function Lights() {
  return (
    <div className="xm-lights" aria-hidden>
      <svg viewBox="0 0 100 44" preserveAspectRatio="none">
        <path d="M0 8 Q 25 52 50 8 T 100 8" fill="none" stroke="#0a1a12" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {BULBS.map((b, i) => (
        <span key={i} className="xm-bulb" style={{ left: b.left, top: b.top, color: b.color, animationDelay: b.delay }} />
      ))}
    </div>
  );
}

// ---- what the ticket includes ------------------------------------------------------------------
const INCLUDED = [
  { icon: "🤠", title: "A kids' hat to customize", text: "Every child picks a hat, dresses it up with ribbons, charms and Christmas trims, and takes it home." },
  { icon: "🧝", title: "Meet the elves", text: "A meet and greet with Santa's elves. They are here from 2 to 4 PM only." },
  { icon: "✨", title: "Elf makeover", text: "A little sparkle to turn every child into one of Santa's helpers." },
  { icon: "🍪", title: "Christmas treats", text: "Festive sweets while the hats come together." },
  { icon: "☕", title: "Hot cocoa", text: "A warm cup for every little hat maker." },
];

// The toy drive rules and gift ideas, from the hospital toy drive's own guide.
const TOY_RULES = [
  "All toys must be brand new and unwrapped",
  "No medical toys or weapon toys",
  "Nothing that breaks easily or takes batteries",
  "No food, candy or drinks",
  "No scented items",
];

const GIFT_IDEAS = [
  {
    ages: "Babies and tots, 1 to 4",
    items: "Sensory toys (rattles, soft board books, shape stackers, light up toys, teethers), big size Lego sets, Barbie and baby dolls, monster trucks, soft soccer balls and footballs",
  },
  {
    ages: "Littles, 5 to 9",
    items: "Lego sets, Barbies and action figures, Hot Wheels and tracks, monster trucks, coloring books, art supplies (Crayola crayons, markers), toy tool kits, wooden blocks",
  },
  {
    ages: "Big kiddos, 10 to 13",
    items: "Advanced Lego sets, Barbie and Bratz dolls, action figures, art supplies (color pencils, sketchbooks, watercolors, paintbrushes), coloring books, board games, Rubik's cubes",
  },
  {
    ages: "Teens, 13 and up",
    items: "Board games, puzzles and card games, art supplies (charcoal sets, watercolors, sketchbooks, color pencils), accessories (bracelets, sunglasses), electronics (wired headphones, digital cameras, speakers), knitting and crochet kits, keychain making kits, diamond painting",
  },
];

// The raffle for the toy drive: what each business put in, in Deborah's words.
const PRIZES = [
  { who: "Tippin Cowgirl", what: "$150 gift card" },
  { who: "House of Beauty", what: "$150 gift card" },
  { who: "Magenta Room", what: "$100 gift card or two Christmas centerpieces" },
  { who: "Taylor'd Creations", what: "Medium Christmas charcuterie board" },
  { who: "Sun City Brew", what: "Four drink vouchers" },
  { who: "Beauty by Grace", what: "Hair care basket and a haircut" },
];

/** The tiles pop in one after another the first time they scroll into view. */
function Included() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      el?.classList.add("is-in");
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.classList.add("is-in");
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <ul className="xm-included" ref={ref}>
      {INCLUDED.map((x, i) => (
        <li key={x.title} style={{ "--i": i }}>
          <span className="xm-included-icon" aria-hidden>
            {x.icon}
          </span>
          <b>{x.title}</b>
          <span>{x.text}</span>
        </li>
      ))}
    </ul>
  );
}

const CONTENT = {
  pageClass: "byb--xmas",
  decor: <Snow />,
  stageDecor: <Lights />,
  kicker: "Kids' Christmas at the hat bar",
  title: (
    <>
      Santa's Little <span>Hat Makers</span>
    </>
  ),
  facts: [
    { b: EVENT.dateLabel, span: EVENT.timeLabel },
    { b: "Elves 2 to 4 PM", span: "Come early to meet them" },
  ],
  // Santa, Mrs. Claus and the elf at the hat bar (photo from Deborah), with
  // pine green below so the title reads on top
  media: { poster: "/events/santas-little-hat-makers/hero.jpg" },
  heroCta: "Reserve your spot",
  marquee: "✦ Hat decorating ✦ Meet the elves ✦ Elf makeovers ✦ Hot cocoa ✦ Christmas treats ✦ Toy drive ✦ Santa's Little Hat Makers",
  intro: (
    <>
      <p>
        Santa's workshop is going western this year! Bring your little ones to the hat bar for an afternoon of <b>Christmas hat decorating</b>,
        festive treats, hot cocoa and a visit from Santa's elves. <b>Santa and Mrs. Claus will be there too!</b> 🎄🤠
      </p>
      <p className="byb-special">
        <b>The event runs 2 to 6 PM. The elves are here from 2 to 4 PM only</b>, so come early to meet them.
      </p>
      <p>
        📍 <b>{EVENT.venue}</b>, The Shoppes at Solana, El Paso.
      </p>
      <h2 className="xm-h2">What's included</h2>
      <Included />
    </>
  ),
  flyer: {
    src: flyer,
    width: 900,
    height: 1205,
    alt: "Santa's Little Hat Makers flyer: kids' Christmas hat decorating, festive treats and character photos. Sunday, December 6, 2 to 6 PM at Tippin' Cowgirl.",
  },
  deal: {
    heading: "The ticket",
    body: (
      <>
        <p>
          <b>{PRICE} per child</b>, everything included: a kids' hat to customize, Christmas treats, hot cocoa, a meet and greet with the elves
          and an elf makeover.
        </p>
        <p>
          <b>Grown-ups come along free.</b> Only the kids need a ticket.
        </p>
        <p className="byb-special">
          <b>Spots are limited.</b> Your ticket saves your child's place at the workshop.
        </p>
      </>
    ),
  },
  extra: (
    <section className="byb-card xm-toys" id="toy-drive" aria-labelledby="xm-toys-h">
      <h2 id="xm-toys-h">
        <span aria-hidden>🎁</span> Toy drive
      </h2>
      <p>
        We're collecting toys for <b>El Paso Children's Hospital</b>, for kids from babies to teens. Anyone can donate, even without a ticket to
        the event.
      </p>
      <p className="byb-special">
        <b>Drop your toy off at Tippin' Cowgirl</b> (The Shoppes at Solana) to get your raffle entry. Toys dropped off anywhere else don't count
        for the raffle.
      </p>
      <p className="xm-raffle">
        <b>Each toy donated gets one raffle entry</b> for the full holiday prize bundle:
      </p>
      <ul className="xm-prizes">
        {PRIZES.map((x) => (
          <li key={x.who}>
            <b>{x.who}</b>
            <span>{x.what}</span>
          </li>
        ))}
      </ul>
      <h3 className="xm-h3">Toy guidelines</h3>
      <ul className="xm-rules">
        {TOY_RULES.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <h3 className="xm-h3">Gift ideas by age</h3>
      {/* phones: tap to open; desktop (CSS): four open cards in a row */}
      <div className="xm-ideas xm-ideas--m">
        {GIFT_IDEAS.map((g, i) => (
          <details key={g.ages} open={i === 0}>
            <summary>{g.ages}</summary>
            <p>{g.items}</p>
          </details>
        ))}
      </div>
      <div className="xm-ideas--d">
        {GIFT_IDEAS.map((g) => (
          <div key={g.ages}>
            <b>{g.ages}</b>
            <p>{g.items}</p>
          </div>
        ))}
      </div>
    </section>
  ),
  form: {
    heading: "Reserve your spot",
    guestLabel: "Your little hat maker's name",
    guestPlaceholder: "Child's name (or names)",
    quantityLabel: "Children",
    totalLabel: "Total",
    defaultQuantity: 1,
    quantityHint: () => "One ticket per child. Grown-ups come along free.",
    payLabel: (total) => `Pay ${total} and reserve our spot`,
  },
  calendarDetails:
    "Santa's Little Hat Makers at Tippin' Cowgirl. Bring your ticket number. The elves are there from 2 to 4 PM only. Each ticket covers one child: a hat to customize, treats, hot cocoa, a meet and greet with the elves and an elf makeover. Toy drive: bring a new, unwrapped toy for El Paso Children's Hospital.",
};

/** /hatmakers#toy-drive (and /toydrive) lands on the toy drive once the page has drawn. */
function useHashScroll() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return undefined;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
    return () => clearTimeout(t);
  }, []);
}

export default function SantasHatMakers({ path }) {
  useHashScroll();
  return <TicketedEvent event={EVENT} content={CONTENT} path={path} />;
}
