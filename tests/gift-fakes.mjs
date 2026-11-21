// An in-memory stand in for the bits of the Supabase query builder the gift
// card code uses. Shared by the gift tests (not a test file itself).
import { randomUUID } from "node:crypto";

export function memoryDb(seed = {}) {
  const tables = { gift_cards: [], orders: [], ...structuredClone(seed) };
  const like = (pattern) => new RegExp(`^${pattern.replace(/\\([\\%_])/g, "$1").replace(/[.*+?^${}()|[\]]/g, "\\$&")}$`, "i");
  const from = (name) => {
    const rows = (tables[name] ||= []);
    const q = { filters: [], op: "select", payload: null, opts: {}, limit: Infinity, order: null, returning: false };
    const test = (r) =>
      q.filters.every(([op, k, v]) => {
        const x = r[k] ?? null;
        if (op === "eq") return x === v;
        if (op === "is") return x === v;
        if (op === "notnull") return x !== null;
        if (op === "ilike") return x !== null && like(v).test(x);
        if (op === "gt") return x !== null && x > v;
        if (op === "lte") return x !== null && x <= v;
        if (op === "in") return v.includes(x);
        return true;
      });
    const run = () => {
      if (q.op === "insert" || q.op === "upsert") {
        const list = Array.isArray(q.payload) ? q.payload : [q.payload];
        const out = [];
        for (const raw of list) {
          const row = { id: randomUUID(), created_at: new Date().toISOString(), ...raw };
          if (name === "gift_cards") {
            if (rows.some((r) => r.code === row.code)) return { data: null, error: { message: 'duplicate key value violates unique constraint "gift_cards_code_key"' } };
            if (row.giver_session && rows.some((r) => r.giver_session === row.giver_session && r.seq === row.seq)) {
              if (q.opts.ignoreDuplicates) continue;
              return { data: null, error: { message: "duplicate giver_session seq" } };
            }
          }
          rows.push(row);
          out.push(row);
        }
        return { data: out, error: null };
      }
      let hit = rows.filter(test);
      if (q.op === "update") {
        hit.forEach((r) => Object.assign(r, q.payload));
        return { data: hit.map((r) => ({ ...r })), error: null };
      }
      if (q.order) hit = [...hit].sort((a, b) => (a[q.order] > b[q.order] ? 1 : -1));
      return { data: hit.slice(0, q.limit).map((r) => ({ ...r })), error: null };
    };
    const api = {
      select: () => api,
      insert: (p) => ((q.op = "insert"), (q.payload = p), api),
      upsert: (p, opts) => ((q.op = "upsert"), (q.payload = p), (q.opts = opts || {}), api),
      update: (p) => ((q.op = "update"), (q.payload = p), api),
      eq: (k, v) => (q.filters.push(["eq", k, v]), api),
      is: (k, v) => (q.filters.push(["is", k, v]), api),
      not: (k) => (q.filters.push(["notnull", k]), api),
      ilike: (k, v) => (q.filters.push(["ilike", k, v]), api),
      gt: (k, v) => (q.filters.push(["gt", k, v]), api),
      lte: (k, v) => (q.filters.push(["lte", k, v]), api),
      in: (k, v) => (q.filters.push(["in", k, v]), api),
      order: (k) => ((q.order = k), api),
      limit: (n) => ((q.limit = n), api),
      maybeSingle: async () => {
        const r = run();
        return { data: r.data?.[0] || null, error: r.error };
      },
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return api;
  };
  return { tables, from };
}

/** A paid Stripe session for N hats (metadata v3 lines). */
export function paidSession({ id = "cs_test_gift", hats = 1, email = "buyer@mail.com", name = "Sofia Lopez", gift = null } = {}) {
  const metadata = { hat_count: "1", hat_1: `v3|wool|ivory|none|none||none||none|none||M|${hats}`, total_quantity: String(hats) };
  if (gift) metadata.gift = gift;
  return { id, payment_status: "paid", metadata, customer_details: { email, name, phone: "+19155550100" } };
}
