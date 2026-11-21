// ---------------------------------------------------------------------------
// "Gift a friend $25": the buyer picks who gets each of the gift cards their
// order came with (src/shop/giftCards.js). Shown on /order-confirmed (by the
// Stripe session id) and on /send-gift?t=... (the link in the confirmation
// email and the reminder). The server checks everything again.
// ---------------------------------------------------------------------------

import { useEffect, useState } from "react";
import { GIFT_VALID_DAYS, giftDate } from "../shop/giftCards.js";

const input = {
  width: "100%",
  boxSizing: "border-box",
  padding: "12px 13px",
  border: "2px solid rgba(43,26,16,.3)",
  borderRadius: 9,
  background: "#fffaf2",
  font: "inherit",
  fontSize: 16,
  color: "var(--ink)",
};
const label = { display: "grid", gap: 5, fontSize: 12.5, fontWeight: 800, color: "#4a3a2c", textAlign: "left" };

/** query: { session_id } or { t } */
export default function GiftSender({ query, compact = false }) {
  const [state, setState] = useState({ loading: true });
  const key = query?.session_id || query?.t || "";

  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    const qs = query.session_id ? `session_id=${encodeURIComponent(query.session_id)}` : `t=${encodeURIComponent(query.t)}`;
    fetch(`/api/gift?${qs}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => alive && setState(ok ? { loading: false, ...d } : { loading: false, error: d.error || "Could not load your gift cards.", cards: [] }))
      .catch(() => alive && setState({ loading: false, cards: [] }));
    return () => {
      alive = false;
    };
  }, [key, query?.session_id, query?.t]);

  if (!key || state.loading) return null;
  if (state.error && !compact) return <p style={{ fontSize: 15, color: "var(--coral-deep)", fontWeight: 700 }}>{state.error}</p>;
  const cards = state.cards || [];
  if (!cards.length) return null;

  const update = (id, patch) => setState((s) => ({ ...s, cards: s.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const left = cards.filter((c) => c.status === "unsent").length;

  return (
    <section
      data-gift-sender
      style={{
        margin: "34px auto 8px",
        maxWidth: 560,
        textAlign: "left",
        background: "#fffaf2",
        border: "2px solid var(--ink)",
        borderRadius: 16,
        boxShadow: "6px 6px 0 var(--coral)",
        padding: "22px 18px 20px",
      }}
    >
      <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".22em", textTransform: "uppercase", color: "var(--coral-deep)", marginBottom: 8 }}>Gift a friend</div>
      <h2 className="tc-sticker" style={{ margin: "0 0 10px", fontSize: "clamp(26px,5vw,34px)", lineHeight: 1.1 }}>
        {cards.length === 1 ? "Your hat came with $25 for a friend" : `Your hats came with ${cards.length} gift cards of $25`}
      </h2>
      <p style={{ margin: "0 0 14px", fontSize: 15.5, lineHeight: 1.6, color: "#4a3a2c" }}>
        Pick someone who has never ordered from us and we email it straight to them. It is good for {GIFT_VALID_DAYS} days from the day they get it.
        {left === 0 ? " All sent, thank you!" : ""}
      </p>
      <img src="/email/gift-card.jpg" alt="$25 Tippin' Cowgirl gift card" width="1050" height="600" style={{ width: "100%", height: "auto", borderRadius: 12, display: "block", margin: "0 0 16px" }} />
      <div style={{ display: "grid", gap: 14 }}>
        {cards.map((c, i) => (
          <CardForm key={c.id} card={c} index={i} many={cards.length > 1} token={state.token} onSent={(patch) => update(c.id, patch)} />
        ))}
      </div>
    </section>
  );
}

function CardForm({ card, index, many, token, onSent }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [whatsapp, setWhatsapp] = useState(null);
  const title = many ? `Gift card ${index + 1}` : "Who gets it?";

  if (card.status === "sent" || card.sentAt || card.status === "active" || card.status === "redeemed") {
    return (
      <div data-gift-sent style={{ border: "2px solid rgba(34,164,147,.5)", background: "#eef8f5", borderRadius: 12, padding: "14px 14px" }}>
        <b style={{ fontSize: 15.5 }}>
          ✓ Sent{card.recipientName ? ` to ${card.recipientName}` : ""}
        </b>
        <div style={{ fontSize: 13.5, color: "#4a3a2c", marginTop: 4 }}>
          Code {card.code}
          {card.expiresAt ? ` · good until ${giftDate(card.expiresAt)}` : ""}. We emailed it to them.
        </div>
        {whatsapp && (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="tc-btn" style={{ marginTop: 12, background: "#25d366", borderColor: "#128c4a", fontSize: 15 }}>
            Send on WhatsApp too
          </a>
        )}
      </div>
    );
  }
  if (card.status === "expired")
    return <p style={{ margin: 0, fontSize: 14, color: "#7a6a5c" }}>{title}: this card was not sent in time and is no longer available.</p>;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/gift", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", token, cardId: card.id, name, email, phone, note }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || "That did not go through. Try again.");
        setBusy(false);
        return;
      }
      setWhatsapp(d.whatsapp || null);
      onSent({ ...d.card, status: "active" });
    } catch {
      setError("Check your connection and try again.");
    }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} data-gift-form style={{ display: "grid", gap: 10, borderTop: index ? "1px dashed rgba(43,26,16,.25)" : "none", paddingTop: index ? 14 : 0 }}>
      {many && <b style={{ fontSize: 14 }}>{title}</b>}
      <label style={label}>
        Friend's name
        <input style={input} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="off" />
      </label>
      <label style={label}>
        Friend's email
        <input style={input} type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={120} autoComplete="off" />
      </label>
      <label style={label}>
        <span>
          Friend's WhatsApp <span style={{ fontWeight: 600, color: "#7a6a5c" }}>(optional, so you can send it there too)</span>
        </span>
        <input style={input} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} placeholder="915 555 0100" autoComplete="off" />
      </label>
      <label style={label}>
        <span>
          A note from you <span style={{ fontWeight: 600, color: "#7a6a5c" }}>(optional)</span>
        </span>
        <input style={input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} placeholder="You need one of these!" />
      </label>
      {error && (
        <p role="alert" style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--coral-deep)" }}>
          {error}
        </p>
      )}
      <button type="submit" className="tc-btn" disabled={busy} style={{ width: "100%" }}>
        {busy ? "Sending..." : "Send my $25 gift card"}
      </button>
    </form>
  );
}
