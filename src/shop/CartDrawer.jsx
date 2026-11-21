import { useEffect, useRef, useState } from "react";
import HatStack from "./HatStack.jsx";
import { useCart } from "./cart.jsx";
import { useDialog } from "./useDialog.js";
import { FREE_SHIPPING_MIN_QTY, MAX_QUANTITY, MIN_QUANTITY, buildOrder, formatCents, pickConfig } from "./pricing.js";
import { findPromo, normalizePromoCode } from "./promos.js";
import { GIFT_AMOUNT_CENTS, isGiftCode, normalizeGiftCode } from "./giftCards.js";
import { readSavedGift } from "./giftSaved.js";
import { pixel } from "../metaPixel.js";

// ---------------------------------------------------------------------------
// The cart drawer. Mounted once at the app root so the nav can open it from
// any section and any route, using the same panel system as the booking
// drawer. Every amount here is read off the order buildOrder() computed for
// the whole cart; nothing is summed locally.
//
// Checkout posts ONLY the configuration of each line. The server revalidates
// with validateCart() and recomputes with buildOrder() before charging, so
// nothing about the price travels from this browser.
// ---------------------------------------------------------------------------

const fmt = formatCents;

const rowAction = {
  border: 0,
  background: "none",
  padding: 0,
  color: "var(--coral-deep)",
  fontWeight: 800,
  fontSize: 12.5,
  cursor: "pointer",
  textDecoration: "underline",
};

function CartRow({ line, invalid, canEdit, onQuantity, onEdit, onRemove }) {
  return (
    <div
      style={{
        display: "flex",
        gap: 12,
        padding: "14px 10px",
        margin: "0 -10px",
        borderBottom: "1px solid rgba(43,26,16,.12)",
        // a line the server refused is called out where it lives
        background: invalid ? "rgba(176,78,40,.09)" : undefined,
        borderRadius: invalid ? 10 : undefined,
      }}
    >
      {/* the very same layer stack as the builder stage, just small */}
      <div
        style={{
          position: "relative",
          flex: "none",
          width: 74,
          height: 74,
          borderRadius: 10,
          overflow: "hidden",
          border: "2px solid var(--ink)",
          background: "var(--cream-2)",
        }}
      >
        <HatStack config={line.config} alt={line.description} />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
          <strong style={{ fontSize: 14, lineHeight: 1.35, color: "var(--ink)" }}>{line.description}</strong>
          <span style={{ fontWeight: 800, fontSize: 14, whiteSpace: "nowrap" }}>{fmt(line.lineSubtotal)}</span>
        </div>
        {invalid && (
          <p role="alert" style={{ margin: "6px 0 0", fontSize: 12.5, fontWeight: 700, color: "var(--coral-deep)" }}>
            {invalid}
          </p>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
          <label htmlFor={`qty-${line.id}`} style={{ fontSize: 12, color: "#8a7460", fontWeight: 700 }}>
            Qty
          </label>
          <select
            id={`qty-${line.id}`}
            value={line.quantity}
            onChange={(e) => onQuantity(line.id, Number(e.target.value))}
            style={{
              padding: "4px 8px",
              borderRadius: 7,
              border: "1.5px solid rgba(43,26,16,.5)",
              background: "#fffaf0",
              fontFamily: "'Satoshi',sans-serif",
              fontWeight: 700,
              fontSize: 13.5,
              color: "var(--ink)",
            }}
          >
            {Array.from({ length: MAX_QUANTITY - MIN_QUANTITY + 1 }, (_, i) => MIN_QUANTITY + i).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          {canEdit && (
            <button type="button" onClick={() => onEdit(line.id)} style={rowAction}>
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => onRemove(line.id)}
            style={{ ...rowAction, color: "#8a5a4a" }}
            aria-label={`Remove ${line.description}`}
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

// "Have a code?": the code and the email it belongs to. Nothing is checked
// here; the server checks both at checkout and Stripe shows the discount.
const promoInput = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  border: "2px solid rgba(43,26,16,.35)",
  borderRadius: 8,
  background: "#fffaf2",
  font: "inherit",
  fontSize: 15,
  color: "var(--ink)",
};

function PromoField({ open, onToggle, code, email, error, onCode, onEmail }) {
  const known = findPromo(code);
  const gift = isGiftCode(code);
  return (
    <div style={{ marginTop: 14 }}>
      <button type="button" onClick={onToggle} aria-expanded={open} style={{ ...rowAction, fontSize: 13.5 }}>
        {open ? "Hide code" : "Have a code?"}
      </button>
      {open && (
        <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 800, color: "#4a3a2c" }}>
            Code
            <input
              type="text"
              value={code}
              onChange={(e) => onCode(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              style={{ ...promoInput, textTransform: "uppercase", letterSpacing: ".06em" }}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 800, color: "#4a3a2c" }}>
            {gift ? "Email your gift card was sent to" : "Email you entered with"}
            <input
              type="email"
              value={email}
              onChange={(e) => onEmail(e.target.value)}
              autoComplete="email"
              inputMode="email"
              maxLength={120}
              style={promoInput}
            />
          </label>
          {gift && !error && (
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--teal)", fontWeight: 700 }}>
              $25 gift card. It comes off at checkout.
            </p>
          )}
          {known && !error && (
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--teal)", fontWeight: 700 }}>
              {known.blurb} Applied at checkout.
            </p>
          )}
          {error && (
            <p role="alert" style={{ margin: 0, fontSize: 13, lineHeight: 1.5, fontWeight: 700, color: "var(--coral-deep)" }}>
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function CartDrawer({ canEdit = true, onAddAnother }) {
  const { cart, cartOpen, closeCart, setLineQuantity, removeLine, requestEdit } = useCart();
  const panelRef = useRef(null);
  const returnRef = useRef(null);
  const [status, setStatus] = useState("idle"); // idle | sending | error
  const [errorMsg, setErrorMsg] = useState("");
  // server reported problems, keyed by cart line index
  const [lineErrors, setLineErrors] = useState({});
  // promo code: typed here, checked and applied by the server at checkout
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoEmail, setPromoEmail] = useState("");
  const [promoError, setPromoError] = useState("");

  useDialog(cartOpen, closeCart, panelRef, returnRef);
  // a friend's gift card from /gift/<code> waits in the code field
  useEffect(() => {
    if (!cartOpen || promoCode) return;
    const saved = readSavedGift();
    if (saved) {
      setPromoCode(saved);
      setPromoOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartOpen]);
  useEffect(() => {
    if (cartOpen) {
      setStatus("idle");
      setErrorMsg("");
      setLineErrors({});
    }
  }, [cartOpen]);
  // Any edit to the cart clears every stale complaint about it, the row
  // flags and the message under the button alike: she just changed the
  // thing the server objected to.
  useEffect(() => {
    setLineErrors({});
    setErrorMsg("");
    setStatus((s) => (s === "error" ? "idle" : s));
  }, [cart]);

  if (!cartOpen) return null;

  const order = buildOrder(cart);
  const empty = order.lines.length === 0;
  const totalLine = {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    fontSize: 14.5,
    padding: "6px 0",
  };

  const onCheckout = async () => {
    if (status === "sending" || empty) return;
    setStatus("sending");
    setErrorMsg("");
    setLineErrors({});
    setPromoError("");
    const code = isGiftCode(promoCode) ? normalizeGiftCode(promoCode) : normalizePromoCode(promoCode);
    try {
      pixel("InitiateCheckout", { value: order.total / 100, currency: "USD", num_items: order.totalQuantity });
      const res = await fetch("/api/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // configuration only, never prices; the line id stays home
        body: JSON.stringify({
          cart: order.lines.map((line) => pickConfig({ ...line.config, quantity: line.quantity })),
          ...(code ? { promo: { code, email: promoEmail } } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.href = data.url;
        return; // leave the button in its sending state during the redirect
      }
      if (res.status === 400 && data.promoError) {
        setPromoOpen(true);
        setPromoError(data.promoError);
        setStatus("error");
        return;
      }
      if (res.status === 400 && Array.isArray(data.errors)) {
        const byLine = {};
        let cartWide = "";
        for (const err of data.errors) {
          if (err.index === null || err.index === undefined) cartWide = err.message;
          else byLine[err.index] = err.message;
        }
        setLineErrors(byLine);
        setErrorMsg(
          cartWide ||
            (Object.keys(byLine).length
              ? "One of these hats needs another look."
              : "Something is off with this cart.")
        );
      } else {
        setErrorMsg("We could not open checkout just now. Please try again in a moment.");
      }
      setStatus("error");
    } catch {
      setErrorMsg("Check your connection and try again.");
      setStatus("error");
    }
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: "var(--z-overlay)" }}>
      <div onClick={closeCart} aria-hidden style={{ position: "absolute", inset: 0, background: "rgba(43,26,16,.5)" }} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="cart-title" className="tc-drawer">
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
          <h2 id="cart-title" className="tc-sticker" style={{ margin: 0, fontSize: "clamp(28px,6vw,36px)" }}>
            Your cart
          </h2>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Close cart"
            style={{
              flex: "none",
              width: 38,
              height: 38,
              border: "2px solid rgba(43,26,16,.4)",
              borderRadius: 8,
              background: "transparent",
              color: "var(--ink)",
              fontSize: 16,
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </div>

        {empty ? (
          <div>
            <p style={{ fontSize: 15.5, lineHeight: 1.6, color: "#4a3a2c" }}>
              Nothing in here yet. Build a hat and it lands in your cart.
            </p>
            <button type="button" className="tc-btn" style={{ width: "100%", marginTop: 8 }} onClick={onAddAnother}>
              Start building
            </button>
          </div>
        ) : (
          <>
            <div>
              {order.lines.map((line, index) => (
                <CartRow
                  key={line.id}
                  line={line}
                  invalid={lineErrors[index]}
                  canEdit={canEdit}
                  onQuantity={setLineQuantity}
                  onEdit={requestEdit}
                  onRemove={removeLine}
                />
              ))}
            </div>

            <div style={{ marginTop: 14 }}>
              <div style={totalLine}>
                <span style={{ color: "#4a3a2c" }}>Subtotal</span>
                <span style={{ fontWeight: 700 }}>{fmt(order.subtotal)}</span>
              </div>
              <div style={totalLine}>
                <span style={{ color: "#4a3a2c" }}>Shipping</span>
                <span style={{ fontWeight: 700, color: order.freeShippingApplied ? "var(--teal)" : undefined }}>
                  {order.freeShippingApplied ? "FREE SHIPPING" : fmt(order.shipping)}
                </span>
              </div>
              {isGiftCode(promoCode) && (
                <div style={totalLine} data-gift-line>
                  <span style={{ color: "#4a3a2c" }}>Gift card {normalizeGiftCode(promoCode)}</span>
                  <span style={{ fontWeight: 700, color: "var(--teal)" }}>-{fmt(GIFT_AMOUNT_CENTS)}</span>
                </div>
              )}
              {order.totalQuantity < FREE_SHIPPING_MIN_QTY && (
                <p style={{ margin: "2px 0 0", fontSize: 12.5, lineHeight: 1.5, color: "#6f5b48" }}>
                  Add one more hat and shipping is on us.
                </p>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  marginTop: 10,
                  paddingTop: 12,
                  borderTop: "2px solid var(--ink)",
                  fontWeight: 800,
                  fontSize: 18,
                }}
              >
                <span>Total</span>
                <span style={{ color: "var(--coral-deep)" }}>{fmt(isGiftCode(promoCode) ? Math.max(order.total - GIFT_AMOUNT_CENTS, 0) : order.total)}</span>
              </div>
            </div>

            <PromoField
              open={promoOpen}
              onToggle={() => setPromoOpen((v) => !v)}
              code={promoCode}
              email={promoEmail}
              error={promoError}
              onCode={(v) => {
                setPromoCode(v);
                setPromoError("");
              }}
              onEmail={(v) => {
                setPromoEmail(v);
                setPromoError("");
              }}
            />

            <button
              type="button"
              className="tc-btn"
              style={{ width: "100%", marginTop: 18 }}
              onClick={onCheckout}
              disabled={status === "sending" || empty}
            >
              {status === "sending" ? "Taking you to checkout..." : "Checkout"}
            </button>
            {/* The drawer is a modal, so following a link has to close it or
                the page would open underneath, hidden. */}
            <p style={{ margin: "10px 0 0", textAlign: "center", fontSize: 12.5, lineHeight: 1.5, color: "#6f5b48" }}>
              By checking out you agree to our{" "}
              <a href="/terms" onClick={closeCart} style={{ color: "var(--coral-deep)", fontWeight: 800 }}>
                Terms
              </a>{" "}
              and{" "}
              <a href="/shipping-returns" onClick={closeCart} style={{ color: "var(--coral-deep)", fontWeight: 800 }}>
                Shipping &amp; Returns
              </a>
              . We ship within the US only.
            </p>
            {status === "error" && errorMsg && (
              <p
                role="alert"
                style={{ margin: "10px 0 0", textAlign: "center", fontSize: 13.5, fontWeight: 700, color: "var(--coral-deep)" }}
              >
                {errorMsg}
              </p>
            )}
            <button
              type="button"
              className="tc-btn tc-btn--ghost"
              style={{ width: "100%", marginTop: 10 }}
              onClick={onAddAnother}
            >
              Add another hat
            </button>
          </>
        )}
      </div>
    </div>
  );
}
