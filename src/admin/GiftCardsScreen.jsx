import { useEffect, useState } from "react";
import { GIFT_VALID_DAYS, giftDate, giftMessage, giftStatus, giftUrl, waNumber, whatsappLink } from "../shop/giftCards.js";
import { dateTime, searchTerm } from "./format.js";
import { supabase } from "./supabase.js";
import { Empty, Icon, PageHead, Panel, Skeleton } from "./ui.jsx";

// /admin/gifts: the $25 gift cards (src/shop/giftCards.js).
//
//   - online cards: one per hat bought on the site, sent by the buyer
//   - "New in-store gift card": Deborah sold a hat at the bar. She types
//     the buyer and the friend, the card is emailed to the friend, and a
//     WhatsApp button opens the message already written, from this computer
//   - per card: WhatsApp, email again, copy link, mark used in store, cancel
//
// Reads come straight from Supabase (staff only by RLS); every change goes
// through /api/gift, which checks the staff session and the rules.

const FILTERS = [
  { id: "active", name: "Active" },
  { id: "unsent", name: "Waiting to be sent" },
  { id: "redeemed", name: "Used" },
  { id: "expired", name: "Expired" },
  { id: "all", name: "All" },
];

const LOOK = {
  active: { label: "Active", bg: "#e3f1e6", ink: "#256b3a" },
  unsent: { label: "Not sent yet", bg: "#fff1d6", ink: "#8a5a00" },
  redeemed: { label: "Used", bg: "#e6ecf7", ink: "#2f4f8a" },
  expired: { label: "Expired", bg: "#efe9e2", ink: "#6d5b4b" },
  void: { label: "Cancelled", bg: "#f6dfdb", ink: "#9b3423" },
};

const site = () => (typeof window !== "undefined" ? window.location.origin : "https://tippincowgirl.com");
const waFor = (c) => whatsappLink(c.recipient_phone, giftMessage({ to: c.recipient_name, from: c.giver_name, code: c.code, url: giftUrl(c.code, site()), expiresAt: c.expires_at }));

async function api(body) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch("/api/gift", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token || ""}` },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "That did not go through. Try again.");
  return d;
}

export default function GiftCardsScreen() {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState("active");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = async () => {
    const { data, error: err } = await supabase.from("gift_cards").select("*").order("created_at", { ascending: false }).limit(2000);
    if (err) {
      setError("The gift cards could not be loaded. If this is new, run the gift_cards block of supabase/schema.sql in Supabase.");
      setRows([]);
      return;
    }
    setRows(data);
  };
  useEffect(() => {
    load();
  }, []);

  const act = async (c, body, done) => {
    setBusy(c.id);
    setError("");
    setNote("");
    try {
      const d = await api({ id: c.id, ...body });
      if (done) setNote(done(d));
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(null);
  };

  const all = (rows || []).map((c) => ({ ...c, status: giftStatus(c) }));
  const count = (id) => (id === "all" ? all.length : all.filter((c) => c.status === id).length);
  const sent = all.filter((c) => c.sent_at).length;
  const used = count("redeemed");
  const term = searchTerm(query).toLowerCase();
  const shown = all
    .filter((c) => filter === "all" || c.status === filter)
    .filter((c) => !term || [c.code, c.recipient_name, c.recipient_email, c.recipient_phone, c.giver_name, c.giver_email].some((x) => String(x || "").toLowerCase().includes(term)));

  return (
    <>
      <PageHead
        title="Gift cards"
        sub={`$25 toward a hat for a friend, ${GIFT_VALID_DAYS} days from the day it is sent. New customers only.`}
        actions={
          <button type="button" className="ad-btn ad-btn--coral" onClick={() => setCreating(true)} data-admin="new-gift">
            <Icon name="gift" size={18} /> New in-store gift card
          </button>
        }
      />

      <div className="ad-kpis">
        <Tile id="active" label="Active" value={count("active")} sub="sent and waiting to be used" icon="gift" />
        <Tile id="unsent" label="Not sent yet" value={count("unsent")} sub="online buyers who have not picked a friend" icon="clock" />
        <Tile id="used" label="Used" value={used} sub={sent ? `${Math.round((used / sent) * 100)}% of the ${sent} sent` : "none sent yet"} icon="check" />
        <Tile id="expired" label="Expired" value={count("expired")} sub="never used in time" icon="alert" />
      </div>

      <div className="ad-toolbar">
        <label className="ad-search" style={{ maxWidth: 520 }}>
          <span className="ad-sr">Search by code, name, email or phone</span>
          <Icon name="search" size={18} />
          <input type="search" className="ad-input" placeholder="Search code, name, email or phone" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="ad-chips" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className="ad-fchip" aria-pressed={filter === f.id} data-filter={f.id} onClick={() => setFilter(f.id)}>
              {f.name}
              <span className="ad-fchip-n">{rows ? count(f.id) : "·"}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="ad-msg-err">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="ad-msg-ok">
          {note}
        </p>
      )}

      {!rows ? (
        <div className="ad-rows" role="status" aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={92} r={16} />
          ))}
        </div>
      ) : shown.length ? (
        <ul className="ad-rows">
          {shown.map((c) => (
            <li key={c.id}>
              <GiftRow c={c} busy={busy === c.id} act={act} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="ad-card">
          {all.length ? (
            <Empty icon="search" title="No gift cards match">
              Try another search, or another filter.
            </Empty>
          ) : (
            <Empty icon="gift" title="No gift cards yet">
              Every hat bought online makes one, and you can send one for a sale at the bar with New in-store gift card.
            </Empty>
          )}
        </div>
      )}

      {creating && (
        <NewGiftPanel
          onClose={() => setCreating(false)}
          onCreated={() => {
            setFilter("active");
            load();
          }}
        />
      )}
    </>
  );
}

function Tile({ id, label, value, sub, icon }) {
  return (
    <div className="ad-card ad-kpi" data-kpi={id}>
      <div className="ad-kpi-top">
        <span className="ad-kpi-label">{label}</span>
        <span className="ad-kpi-icon">
          <Icon name={icon} size={17} />
        </span>
      </div>
      <div className="ad-kpi-value">{value}</div>
      <div className="ad-kpi-sub">{sub}</div>
    </div>
  );
}

function copy(text) {
  try {
    navigator.clipboard?.writeText(text);
  } catch {
    /* no clipboard: the link is on screen anyway */
  }
}

function GiftRow({ c, busy, act }) {
  const look = LOOK[c.status] || LOOK.active;
  const to = c.recipient_name ? `${c.recipient_name}${c.recipient_email ? ` · ${c.recipient_email}` : ""}${c.recipient_phone ? ` · ${c.recipient_phone}` : ""}` : "No friend picked yet";
  return (
    <div className="ad-card ad-ticket" data-gift={c.code}>
      <div className="ad-ticket-folio">{c.code}</div>
      <div className="ad-ticket-main">
        <div className="ad-row-title">
          For {to}
        </div>
        <div className="ad-row-meta">
          From {c.giver_name || c.giver_email || "unknown"} · {c.source === "in_store" ? "In store" : "Online order"}
          {c.created_by ? ` · by ${c.created_by}` : ""}
        </div>
        <div className="ad-row-meta">
          {c.redeemed_at
            ? `Used ${dateTime(c.redeemed_at)} ${c.redeemed_via === "in_store" ? "at the bar" : "online"}`
            : c.sent_at
              ? `Sent ${dateTime(c.sent_at)} · good until ${giftDate(c.expires_at)}`
              : `Bought ${dateTime(c.created_at)}${c.giver_nudged_at ? " · reminder sent" : ""}`}
          {c.note ? ` · "${c.note}"` : ""}
        </div>
      </div>
      <div className="ad-ticket-side">
        <span className="ad-ticket-status" style={{ background: look.bg, color: look.ink }}>
          {look.label}
        </span>
        {c.status === "active" && (
          <>
            <a className="ad-btn ad-btn--sm" style={{ background: "#25d366", color: "#fff", borderColor: "#1c9e4f" }} href={waFor(c)} target="_blank" rel="noopener noreferrer" data-admin="whatsapp">
              <Icon name="whatsapp" size={16} /> {waNumber(c.recipient_phone) ? "WhatsApp" : "Share on WhatsApp"}
            </a>
            {c.recipient_email && (
              <button type="button" className="ad-btn ad-btn--sm ad-btn--ghost" disabled={busy} onClick={() => act(c, { action: "resend" }, (d) => (d.emailed ? `Emailed ${c.code} to ${c.recipient_email} again.` : "The email did not go out. Check the address."))}>
                <Icon name="mail" size={16} /> Email again
              </button>
            )}
            <button
              type="button"
              className="ad-btn ad-btn--sm ad-btn--coral"
              disabled={busy}
              onClick={() => window.confirm(`Mark ${c.code} as used here at the bar? Take $25 off their hat.`) && act(c, { action: "redeem" }, () => `${c.code} marked as used. Take $25 off.`)}
              data-admin="redeem"
            >
              Use in store
            </button>
            <button type="button" className="ad-linkbtn" onClick={() => copy(giftUrl(c.code, site()))}>
              Copy link
            </button>
          </>
        )}
        {(c.status === "active" || c.status === "unsent") && (
          <button type="button" className="ad-linkbtn" disabled={busy} onClick={() => window.confirm(`Cancel gift card ${c.code}? It can no longer be used.`) && act(c, { action: "void" }, () => `${c.code} cancelled.`)}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

const field = { display: "grid", gap: 5, marginBottom: 12 };

function NewGiftPanel({ onClose, onCreated }) {
  const [f, setF] = useState({ giverName: "", giverEmail: "", giverPhone: "", name: "", email: "", phone: "", note: "", sendEmail: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await api({
        action: "in_store",
        giver: { name: f.giverName, email: f.giverEmail, phone: f.giverPhone },
        recipient: { name: f.name, email: f.email, phone: f.phone },
        note: f.note,
        sendEmail: f.sendEmail,
      });
      setDone(d);
      onCreated();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  if (done) {
    const c = done.card;
    return (
      <Panel title={`Gift card ${c.code}`} onClose={onClose}>
        <div data-gift-created>
          <p className="ad-muted" style={{ marginTop: 0 }}>
            Ready for {c.recipient_name}. Good until {giftDate(c.expires_at)}.
          </p>
          <img src="/email/gift-card.jpg" alt="" style={{ width: "100%", borderRadius: 12, display: "block", margin: "6px 0 14px" }} />
          <div className="ad-ticket-folio" style={{ display: "inline-block", marginBottom: 14, fontSize: 22 }}>
            {c.code}
          </div>
          {c.recipient_email && <p className={done.emailed ? "ad-msg-ok" : "ad-msg-err"}>{done.emailed ? `✓ Emailed to ${c.recipient_email}` : `The email to ${c.recipient_email} did not go out. Use WhatsApp or try Email again from the list.`}</p>}
          <a className="ad-btn" href={done.whatsapp} target="_blank" rel="noopener noreferrer" style={{ width: "100%", background: "#25d366", color: "#fff", borderColor: "#1c9e4f", justifyContent: "center", marginTop: 6 }} data-admin="send-whatsapp">
            <Icon name="whatsapp" size={19} /> {waNumber(c.recipient_phone) ? `Send on WhatsApp to ${c.recipient_phone}` : "Send on WhatsApp"}
          </a>
          <p className="ad-muted" style={{ fontSize: 12.5, marginTop: 8 }}>
            Opens WhatsApp on this computer with the message already written. Just press send.
          </p>
          <button type="button" className="ad-btn ad-btn--ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => copy(giftUrl(c.code, site()))}>
            <Icon name="copy" size={17} /> Copy the card link
          </button>
          <button type="button" className="ad-btn ad-btn--ghost" style={{ width: "100%", marginTop: 10 }} onClick={onClose}>
            Done
          </button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="New in-store gift card" onClose={onClose}>
      <form onSubmit={submit} data-gift-new>
        <p className="ad-muted" style={{ marginTop: 0 }}>
          For a hat sold here at the bar. The $25 goes to a friend of the buyer who has never ordered from us.
        </p>
        <h3 style={{ fontSize: 15, margin: "16px 0 10px" }}>Who bought the hat</h3>
        <label style={field}>
          <span className="ad-label">Name</span>
          <input className="ad-input" value={f.giverName} onChange={set("giverName")} required maxLength={80} />
        </label>
        <label style={field}>
          <span className="ad-label">Email (optional)</span>
          <input className="ad-input" type="email" value={f.giverEmail} onChange={set("giverEmail")} maxLength={120} />
        </label>
        <label style={field}>
          <span className="ad-label">Phone (optional)</span>
          <input className="ad-input" type="tel" value={f.giverPhone} onChange={set("giverPhone")} maxLength={30} />
        </label>

        <h3 style={{ fontSize: 15, margin: "18px 0 10px" }}>The friend who gets the $25</h3>
        <label style={field}>
          <span className="ad-label">Name</span>
          <input className="ad-input" value={f.name} onChange={set("name")} required maxLength={80} />
        </label>
        <label style={field}>
          <span className="ad-label">WhatsApp</span>
          <input className="ad-input" type="tel" value={f.phone} onChange={set("phone")} maxLength={30} placeholder="915 555 0100, or +52 656 ... for Mexico" />
        </label>
        <label style={field}>
          <span className="ad-label">Email</span>
          <input className="ad-input" type="email" value={f.email} onChange={set("email")} maxLength={120} />
        </label>
        <p className="ad-muted" style={{ fontSize: 12.5, marginTop: -4 }}>
          One of the two is enough. With an email, only that email can use it online.
        </p>
        <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "10px 0 12px", fontSize: 14 }}>
          <input type="checkbox" checked={f.sendEmail} onChange={set("sendEmail")} /> Email the card to the friend
        </label>
        <label style={field}>
          <span className="ad-label">Note from the buyer (optional)</span>
          <input className="ad-input" value={f.note} onChange={set("note")} maxLength={240} />
        </label>
        {error && (
          <p role="alert" className="ad-msg-err">
            {error}
          </p>
        )}
        <button type="submit" className="ad-btn ad-btn--coral" disabled={busy} style={{ width: "100%", marginTop: 8 }}>
          {busy ? "Creating" : "Create gift card"}
        </button>
      </form>
    </Panel>
  );
}
