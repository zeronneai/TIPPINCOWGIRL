// A friend arrived from their gift card page (/?gift=TC-XXXXXX): say once
// that the $25 is saved and comes off at checkout. See src/shop/giftSaved.js.

import { useEffect, useState } from "react";
import { captureGiftFromUrl } from "../shop/giftSaved.js";

export default function GiftNotice() {
  const [code, setCode] = useState("");
  useEffect(() => {
    setCode(captureGiftFromUrl());
  }, []);
  if (!code) return null;
  return (
    <div
      role="status"
      data-gift-notice
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        bottom: 16,
        zIndex: "var(--z-overlay)",
        maxWidth: 520,
        margin: "0 auto",
        display: "flex",
        alignItems: "center",
        gap: 12,
        background: "#3a2417",
        color: "#fbf3e6",
        borderRadius: 14,
        padding: "13px 14px 13px 16px",
        boxShadow: "0 12px 30px rgba(43,26,16,.35)",
        fontSize: 14.5,
        lineHeight: 1.45,
      }}
    >
      <span aria-hidden style={{ fontSize: 22 }}>
        🎁
      </span>
      <span style={{ flex: 1 }}>
        <b>Your $25 gift card is saved.</b> Build your hat and it comes off at checkout with the email it was sent to.
      </span>
      <button
        type="button"
        onClick={() => setCode("")}
        aria-label="Close"
        style={{ flex: "none", background: "transparent", border: "1.5px solid rgba(251,243,230,.5)", color: "inherit", borderRadius: 8, width: 32, height: 32, cursor: "pointer" }}
      >
        ✕
      </button>
    </div>
  );
}
