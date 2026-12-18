// Giveaway helpers for /admin/giveaway: read the comments of an Instagram
// post (a CSV, Excel, JSON or TXT file from a comment exporter, or text
// pasted straight from Instagram), turn them into entries and apply the
// rules (tag N friends, one entry per person, accounts left out).
// Pure functions, no React, so tests/giveaway.test.mjs can run them in Node.

export const HANDLE = /^@?([a-z0-9._]{1,30})$/i;
const MENTION = /@([a-z0-9._]{1,30})/gi;

export const cleanHandle = (s) => {
  let v = String(s ?? "").trim();
  const url = v.match(/instagram\.com\/([a-z0-9._]{1,30})/i);
  if (url) v = url[1];
  v = v.replace(/^@/, "").replace(/[.\s]+$/, "").toLowerCase();
  return HANDLE.test(v) ? v : "";
};

// ---- CSV ------------------------------------------------------------------------------
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] || "";
  const delim = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

// ---- XLSX (a zip of XML files), read with the browser's own inflate --------------------
async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = u8.subarray(start, start + size);
    files[name] = { method, data };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    async text(name) {
      const f = files[name];
      if (!f) return null;
      const raw = f.method === 0 ? f.data : await inflate(f.data);
      return dec.decode(raw);
    },
    names: Object.keys(files),
  };
}

const xmlText = (s) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");

const colIndex = (ref) => {
  const letters = ref.replace(/\d+/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export async function parseXlsx(buf) {
  const zip = await unzip(buf);
  const shared = [];
  const ss = await zip.text("xl/sharedStrings.xml");
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, "")));
  const sheetName = zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  const sheet = sheetName ? await zip.text(sheetName) : null;
  if (!sheet) return [];
  const rows = [];
  for (const r of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1];
      const type = (attrs.match(/t="(\w+)"/) || [])[1];
      const inner = c[2] || "";
      let v = "";
      if (type === "s") v = shared[+(inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1]] ?? "";
      else if (type === "inlineStr") v = xmlText((inner.match(/<is>([\s\S]*?)<\/is>/) || [])[1] || "");
      else v = xmlText((inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "");
      row[ref ? colIndex(ref) : row.length] = v;
    }
    rows.push(Array.from(row, (x) => x ?? ""));
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

// ---- rows with a header -> comments ------------------------------------------------------
const USER_COLS = [/^user ?name$/i, /^username/i, /^nombre de usuario$/i, /^(ig |instagram )?handle$/i, /^usuario$/i, /^owner.?user ?name/i, /^author$/i, /user ?name|usuario/i, /profile.?url|profile.?link|perfil|url/i, /^name$/i];
const TEXT_COLS = [/^comment( text| content)?$/i, /^(contenido del )?comentario$/i, /^text$/i, /^message$/i, /^content$/i, /comment|comentario|text|message|content|contenido/i];
const DATE_COLS = [/date|time|fecha|timestamp|created/i];
// never the username or the comment: ids, pictures, dates, counts
const NOT_MAIN = /(^|[\s_.-])id$|^id([\s_.-]|$)|avatar|picture|foto|image|date|fecha|time|likes?$|count|followers|seguidores|full ?name|nombre completo/i;

const findCol = (header, patterns, skip = [], avoid = null) => {
  for (const re of patterns) {
    const i = header.findIndex((h, idx) => !skip.includes(idx) && !(avoid && avoid.test(String(h).trim())) && re.test(String(h).trim()));
    if (i >= 0) return i;
  }
  return -1;
};

export function rowsToComments(rows) {
  if (!rows.length) return [];
  const header = rows[0].map((h) => String(h).trim());
  let u = findCol(header, USER_COLS, [], NOT_MAIN);
  let t = findCol(header, TEXT_COLS, [u], NOT_MAIN);
  const d = findCol(header, DATE_COLS, [u, t]);
  let body = rows.slice(1);
  if (u < 0 || t < 0) {
    // no usable header: guess by content
    body = rows;
    const width = Math.max(...rows.map((r) => r.length));
    const share = (i, test) => rows.filter((r) => test(String(r[i] ?? ""))).length / rows.length;
    const handleLike = (v) => !!cleanHandle(v) && !/^\d+$/.test(v.trim()); // ids are numbers, usernames are not
    const cols = [...Array(width).keys()];
    u = cols.sort((a, b) => share(b, handleLike) - share(a, handleLike))[0];
    const avg = (i) => rows.reduce((s, r) => s + String(r[i] ?? "").length, 0);
    t = [...Array(width).keys()].filter((i) => i !== u).sort((a, b) => avg(b) - avg(a))[0];
    if (u === undefined || share(u, handleLike) < 0.5) return [];
  }
  return body
    .map((r) => ({ user: cleanHandle(r[u]), text: String(r[t] ?? "").trim(), date: d >= 0 ? String(r[d] ?? "") : "" }))
    .filter((c) => c.user);
}

// ---- JSON (array of comments, or { comments: [...] }) ---------------------------------------
export function jsonToComments(data) {
  const list = Array.isArray(data) ? data : data?.comments || data?.data || data?.items || [];
  const pick = (o, keys) => {
    for (const k of keys) {
      const v = k.split(".").reduce((x, p) => (x == null ? x : x[p]), o);
      if (v != null && v !== "") return v;
    }
    return "";
  };
  return list
    .map((c) => ({
      user: cleanHandle(pick(c, ["username", "user.username", "owner.username", "from.username", "ownerUsername", "author", "user", "handle", "name"])),
      text: String(pick(c, ["text", "comment", "message", "content", "body"])).trim(),
      date: String(pick(c, ["timestamp", "date", "created_at", "createdAt", "time"])),
    }))
    .filter((c) => c.user);
}

// ---- text pasted from Instagram, or one "username comment" per line -------------------------
const NOISE = /^(reply|replies|see translation|like|likes|\d+ likes?|\d+[smhdw]|\d+ (sec|min|hour|day|week)s?( ago)?|edited|view (all )?\d* ?repl(y|ies)|hide replies|verified|follow|following|author|pinned|· ?\d+[smhdw])$/i;

export function textToComments(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => !NOISE.test(l) && !/^[-–·•\s]+$/.test(l));
  const bare = lines.filter((l) => HANDLE.test(l) && !/^\d+$/.test(l));
  if (bare.length >= Math.max(2, lines.length * 0.25)) {
    // Instagram's own layout: the username alone on a line, then the comment
    const out = [];
    let cur = null;
    for (const l of lines) {
      if (HANDLE.test(l) && !/^\d+$/.test(l)) {
        if (cur) out.push(cur);
        cur = { user: cleanHandle(l), text: "", date: "" };
      } else if (cur) cur.text = cur.text ? `${cur.text} ${l}` : l;
    }
    if (cur) out.push(cur);
    return out.filter((c) => c.user && c.text);
  }
  return lines
    .map((l) => l.match(/^@?([a-z0-9._]{1,30})[\s:,;|-]+(.+)$/i))
    .filter(Boolean)
    .map((m) => ({ user: cleanHandle(m[1]), text: m[2].trim(), date: "" }))
    .filter((c) => c.user);
}

// ---- any file ------------------------------------------------------------------------------
export async function readCommentsFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) return rowsToComments(await parseXlsx(await file.arrayBuffer()));
  if (name.endsWith(".xls")) throw new Error("old-excel");
  const text = await file.text();
  if (name.endsWith(".json") || /^\s*[[{]/.test(text)) {
    try {
      return jsonToComments(JSON.parse(text));
    } catch {
      /* not JSON after all */
    }
  }
  if (name.endsWith(".csv") || name.endsWith(".tsv")) return rowsToComments(parseCsv(text));
  const asCsv = rowsToComments(parseCsv(text));
  return asCsv.length ? asCsv : textToComments(text);
}

// ---- entries and rules ---------------------------------------------------------------------
export const mentionsIn = (text) => [...String(text).matchAll(MENTION)].map((m) => m[1].toLowerCase().replace(/\.+$/, ""));

export const parseHandles = (s) =>
  new Set(
    String(s || "")
      .split(/[\s,;]+/)
      .map(cleanHandle)
      .filter(Boolean),
  );

/**
 * comments: [{ user, text }]
 * rules: { minTags, perPerson ("one" | "each"), exclude: Set, pastWinners: Set }
 * Returns { entries: [{ id, user, texts, tags, comments }], out: [{ user, reason }], people, comments }
 */
export function buildEntries(comments, { minTags = 3, perPerson = "one", exclude = new Set(), pastWinners = new Set() } = {}) {
  const byUser = new Map();
  for (const c of comments) {
    if (!byUser.has(c.user)) byUser.set(c.user, []);
    byUser.get(c.user).push(c);
  }
  const entries = [];
  const out = [];
  for (const [user, list] of byUser) {
    if (exclude.has(user)) {
      out.push({ user, reason: "Left out (our account or staff)" });
      continue;
    }
    if (pastWinners.has(user)) {
      out.push({ user, reason: "Already won before" });
      continue;
    }
    const tagsOf = (cs) => new Set(cs.flatMap((c) => mentionsIn(c.text)).filter((h) => h !== user && !exclude.has(h)));
    const allTags = tagsOf(list);
    if (allTags.size < minTags) {
      out.push({ user, reason: minTags === 1 ? "Did not tag anyone" : `Tagged ${allTags.size} of ${minTags} friends` });
      continue;
    }
    if (perPerson === "each") {
      // every comment with its own N tags is one more ticket
      const good = list.filter((c) => tagsOf([c]).size >= Math.max(1, minTags));
      const tickets = good.length ? good : [list[0]];
      tickets.forEach((c, i) => entries.push({ id: `${user}#${i}`, user, texts: [c.text], tags: [...tagsOf([c])], comments: list.length }));
    } else {
      entries.push({ id: user, user, texts: list.map((c) => c.text), tags: [...allTags], comments: list.length });
    }
  }
  return { entries, out, people: byUser.size, comments: comments.length };
}

/** A fair random index, from the browser's crypto when it has it. */
export function fairIndex(n, rand = null) {
  if (n <= 0) return -1;
  if (rand) return Math.floor(rand() * n);
  const c = globalThis.crypto;
  if (c?.getRandomValues) {
    const limit = Math.floor(0x100000000 / n) * n;
    const a = new Uint32Array(1);
    do c.getRandomValues(a);
    while (a[0] >= limit);
    return a[0] % n;
  }
  return Math.floor(Math.random() * n);
}

// ---- the console script: paste it in Chrome's console on the Instagram post ----------------
// Reads the comments the way instagram.com itself does (the signed in session, a few seconds
// between pages so the account is not flagged) and downloads them as a CSV for this screen.
export const CONSOLE_SCRIPT = `(async () => {
  const code = (location.pathname.match(/\\/(?:p|reel|reels|tv)\\/([A-Za-z0-9_-]+)/) || [])[1];
  if (!code) return alert("Open the giveaway post first (instagram.com/p/...), then paste this again.");
  const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let id = 0n;
  for (const ch of code.slice(0, 11)) id = id * 64n + BigInt(ABC.indexOf(ch));
  const headers = { "X-IG-App-ID": "936619743392459", "X-Requested-With": "XMLHttpRequest" };
  const rows = [], seen = new Set();
  let cursor = "", page = 0;
  while (true) {
    const r = await fetch("/api/v1/media/" + id + "/comments/?can_support_threading=true&permalink_enabled=false" + cursor, { headers, credentials: "include" });
    if (!r.ok) { console.warn("Instagram answered " + r.status + ", saving what we have."); break; }
    const j = await r.json();
    for (const c of j.comments || []) {
      if (seen.has(c.pk)) continue;
      seen.add(c.pk);
      rows.push([c.user && c.user.username || "", String(c.text || "").replace(/\\s+/g, " "), new Date((c.created_at || 0) * 1000).toISOString()]);
    }
    page++;
    console.log("Page " + page + ": " + rows.length + " comments so far");
    if (j.next_min_id) cursor = "&min_id=" + encodeURIComponent(j.next_min_id);
    else if (j.next_max_id) cursor = "&max_id=" + encodeURIComponent(j.next_max_id);
    else break;
    await new Promise((s) => setTimeout(s, 2000 + Math.random() * 1500));
  }
  const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  const csv = "Username,Comment,Date\\n" + rows.map((r) => r.map(q).join(",")).join("\\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\\uFEFF" + csv], { type: "text/csv" }));
  a.download = "giveaway-comments-" + code + ".csv";
  a.click();
  console.log("Done: " + rows.length + " comments downloaded. Drop the file in the portal.");
})();`;
