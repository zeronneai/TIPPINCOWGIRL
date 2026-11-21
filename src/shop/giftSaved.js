// The gift card a friend arrived with (/gift/<code> -> "Build my hat" ->
// /?gift=<code>), kept in this browser so it is waiting in the cart at
// checkout. Storage can be blocked: then it simply is not remembered.

import { isGiftCode, normalizeGiftCode } from "./giftCards.js";

const KEY = "tc-gift-code";

export function readSavedGift() {
  try {
    const v = window.localStorage.getItem(KEY);
    return v && isGiftCode(v) ? normalizeGiftCode(v) : "";
  } catch {
    return "";
  }
}

export function saveGift(code) {
  try {
    if (isGiftCode(code)) window.localStorage.setItem(KEY, normalizeGiftCode(code));
  } catch {
    /* blocked storage */
  }
}

export function clearSavedGift() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* blocked storage */
  }
}

/** Take ?gift=CODE off the address bar and remember it. Returns the code or "". */
export function captureGiftFromUrl() {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("gift");
    if (!code) return "";
    url.searchParams.delete("gift");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (!isGiftCode(code)) return "";
    saveGift(code);
    return normalizeGiftCode(code);
  } catch {
    return "";
  }
}
