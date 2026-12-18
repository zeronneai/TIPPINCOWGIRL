import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildEntries, cleanHandle, fairIndex, jsonToComments, mentionsIn, parseCsv, parseHandles, parseXlsx, rowsToComments, textToComments } from "../src/admin/giveaway.js";

test("giveaway: handles from names, @names and profile links", () => {
  assert.equal(cleanHandle("@Maria.Lopez"), "maria.lopez");
  assert.equal(cleanHandle("https://www.instagram.com/sofi.boots/"), "sofi.boots");
  assert.equal(cleanHandle("not a handle!"), "");
  assert.deepEqual(mentionsIn("hi @Ana_G and @lucy.r. and @kim22!"), ["ana_g", "lucy.r", "kim22"]);
  assert.deepEqual([...parseHandles("tippincowgirl, @staff1  staff2")], ["tippincowgirl", "staff1", "staff2"]);
});

test("giveaway: CSV from an exporter, quotes and commas inside comments", () => {
  const csv = 'Username,Comment Text,Date\nmaria.lopez,"Me, me! @a @b @c",2026-12-12\n"ana_g","He said ""hi"" @x",2026-12-12\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 3);
  const c = rowsToComments(rows);
  assert.deepEqual(c.map((x) => x.user), ["maria.lopez", "ana_g"]);
  assert.equal(c[0].text, "Me, me! @a @b @c");
  assert.equal(c[1].text, 'He said "hi" @x');
});

test("giveaway: Excel (.xlsx) file", async () => {
  const buf = await readFile(new URL("./fixtures/giveaway-comments.xlsx", import.meta.url));
  const rows = await parseXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const c = rowsToComments(rows);
  assert.equal(c.length, 5);
  assert.equal(c[0].user, "maria.lopez");
  assert.match(c[0].text, /@kim22/);
});

test("giveaway: JSON and pasted text", () => {
  const j = jsonToComments({ comments: [{ owner: { username: "Kim22" }, text: "@a @b @c" }] });
  assert.deepEqual(j, [{ user: "kim22", text: "@a @b @c", date: "" }]);
  const pasted = textToComments("maria.lopez\n2d\nMe!! @a @b @c\nReply\nana_g\n1d\nyay @maria.lopez\n3 likes\nReply");
  assert.deepEqual(pasted.map((p) => [p.user, p.text]), [["maria.lopez", "Me!! @a @b @c"], ["ana_g", "yay @maria.lopez"]]);
  const lines = textToComments("@kim22: @a @b @c\nlucy.r so cute @z");
  assert.deepEqual(lines.map((p) => p.user), ["kim22", "lucy.r"]);
});

test("giveaway: rules, tags across comments, our account and past winners out", async () => {
  const buf = await readFile(new URL("./fixtures/giveaway-comments.xlsx", import.meta.url));
  const comments = rowsToComments(await parseXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  const r = buildEntries(comments, { minTags: 3, exclude: parseHandles("tippincowgirl") });
  assert.deepEqual(r.entries.map((e) => e.user).sort(), ["maria.lopez", "sofi.boots"]); // sofi tagged 3 over two comments
  assert.equal(r.people, 4);
  assert.deepEqual(Object.fromEntries(r.out.map((o) => [o.user, o.reason])), { ana_g: "Tagged 1 of 3 friends", tippincowgirl: "Left out (our account or staff)" });
  const again = buildEntries(comments, { minTags: 3, exclude: parseHandles("tippincowgirl"), pastWinners: new Set(["maria.lopez"]) });
  assert.deepEqual(again.entries.map((e) => e.user), ["sofi.boots"]);
  const any = buildEntries(comments, { minTags: 0, exclude: new Set() });
  assert.equal(any.entries.length, 4);
  const each = buildEntries([{ user: "a", text: "@x @y @z" }, { user: "a", text: "@q @r @s" }, { user: "b", text: "@x @y @z" }], { minTags: 3, perPerson: "each" });
  assert.equal(each.entries.length, 3);
});

test("giveaway: fair index stays in range and covers every slot", () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const k = fairIndex(7);
    assert.ok(k >= 0 && k < 7);
    seen.add(k);
  }
  assert.equal(seen.size, 7);
  assert.equal(fairIndex(0), -1);
});
