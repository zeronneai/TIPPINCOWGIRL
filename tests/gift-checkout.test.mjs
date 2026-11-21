// The checkout endpoint with a gift card code, Stripe and Supabase faked.
// Its own file: the mocks must be in place before api/_lib/orders.js loads.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./gift-fakes.mjs";

test("a gift card applies $25 only for its email, creates the coupon once, and tags the session", async () => {
  const db = memoryDb({
    gift_cards: [
      { id: "g1", code: "TC-8K4P2M", sent_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), recipient_email: "ana@mail.com", created_at: new Date().toISOString() },
    ],
    orders: [{ id: "o1", customer_email: "old@mail.com" }],
  });
  const calls = [];
  const coupons = [];
  mock.module("@supabase/supabase-js", { namedExports: { createClient: () => db } });
  mock.module("stripe", {
    defaultExport: class Stripe {
      constructor() {
        this.checkout = { sessions: { create: async (p) => (calls.push(p), { id: "cs_test_g", url: "https://checkout.stripe.com/g" }) } };
        this.coupons = {
          retrieve: async (id) => {
            if (!coupons.includes(id)) throw Object.assign(new Error("No such coupon"), { statusCode: 404, code: "resource_missing" });
            return { id };
          },
          create: async (c) => (coupons.push(c.id), c),
        };
      }
    },
  });
  process.env.STRIPE_SECRET_KEY = "sk_test_recorder";
  process.env.PUBLIC_BASE_URL = "https://tippincowgirl.com";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  const { default: handler } = await import("../api/create-checkout-session.js");
  const post = async (promo) => {
    const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {} };
    const body = { cart: [{ baseId: "ivory", size: "m", quantity: 1 }], promo };
    await handler({ method: "POST", headers: { host: "tippincowgirl.com", "content-length": String(JSON.stringify(body).length) }, body }, res);
    return res;
  };

  let r = await post({ code: "tc-8k4p2m", email: "someone@mail.com" });
  assert.equal(r.code, 400);
  assert.equal(r.body.promoReason, "wrong_email");
  assert.equal(calls.length, 0);

  r = await post({ code: "tc-8k4p2m", email: "Ana@mail.com" });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.deepEqual(calls[0].discounts, [{ coupon: "TC-GIFT-25" }]);
  assert.equal(calls[0].customer_email, "ana@mail.com");
  assert.equal(calls[0].metadata.gift, "TC-8K4P2M");
  assert.equal(calls[0].metadata.promo, undefined);
  assert.deepEqual(coupons, ["TC-GIFT-25"]);

  r = await post({ code: "TC-8K4P2M", email: "ana@mail.com" });
  assert.equal(r.code, 200);
  assert.deepEqual(coupons, ["TC-GIFT-25"], "the coupon is made once");
});
