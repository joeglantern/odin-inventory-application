import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { checkBolt, checkShelf, metres, parseMetres, parseShillings, tapeMetres, worth } from "./cloth.js";
import { adminCheck } from "./admin.js";

// Tests never touch the real stock: they empty and refill their own database.
if (!process.env.TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL (see .env.example).");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { makeApp, passwordTries } = await import("./app.js");
const { default: pool } = await import("./db/pool.js");
const { populate } = await import("./db/populatedb.js");

const ADMIN = "test-admin-password-123";
let clock = 0;
const tries = passwordTries({ now: () => clock });
const app = makeApp({ adminPassword: ADMIN, tries });

const reset = async () => {
  await pool.query("DROP TABLE IF EXISTS bolts; DROP TABLE IF EXISTS shelves");
  await populate(process.env.TEST_DATABASE_URL);
  tries.clear("127.0.0.1");
  tries.clear("::ffff:127.0.0.1");
  clock = 0;
};
const one = async (sql, args = []) => (await pool.query(sql, args)).rows[0];
const idOf = async (table, name) => (await one(`SELECT id FROM ${table} WHERE name = $1`, [name])).id;

let server;
let base;
before(async () => {
  server = await new Promise((done) => { const s = app.listen(0, "127.0.0.1", () => done(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await pool.end();
});
beforeEach(reset);

const get = async (path) => {
  const res = await fetch(base + path, { redirect: "manual" });
  return { status: res.status, html: await res.text(), headers: res.headers };
};
const post = async (path, fields) => {
  const res = await fetch(base + path, { method: "POST", body: new URLSearchParams(fields), redirect: "manual" });
  return { status: res.status, html: await res.text(), headers: res.headers };
};
const bolt = (extra = {}) => ({ name: "Mustard linen", shelf: "", colour: "turmeric", pattern: "plain", price: "700", metres: "20", notes: "", ...extra });

// Rules on their own

test("metres are whole tenths, prices whole shillings", () => {
  assert.equal(parseMetres("12.5"), 125);
  assert.equal(parseMetres("12,5"), 125);
  assert.equal(parseMetres("0"), 0);
  for (const bad of ["", "12.55", "-1", "1e3", "12.", ".5", "abc", "12 m", "99999"]) assert.equal(parseMetres(bad), null, bad);
  assert.equal(parseShillings("1,250"), 1250);
  assert.equal(parseShillings("KSh 450"), 450);
  for (const bad of ["", "4.50", "-3", "four", "1,25"]) assert.equal(parseShillings(bad), null, bad);
  assert.equal(metres(375), "37.5");
  assert.equal(metres(120), "12");
  assert.equal(worth(450, 375), 16875);
  assert.equal(tapeMetres([{ tenths: 375 }]), 50);
  assert.equal(tapeMetres([{ tenths: 731 }]), 80);
  assert.equal(tapeMetres([]), 50);
});

test("form rules: required fields, limits, one string per field", () => {
  assert.deepEqual(checkShelf({ name: "   ", about: "" }).errors, { name: "Give the shelf a name." });
  assert.equal(checkShelf({ name: "Wool  and   felt" }).values.name, "Wool and felt");
  assert.ok(checkShelf({ name: "x".repeat(41) }).errors.name);
  assert.ok(!checkShelf({ name: "😀".repeat(40) }).errors.name, "emoji count as one character");
  assert.ok(checkShelf({ name: ["a", "b"] }).errors.name, "a repeated field is refused");
  const ok = checkBolt(bolt({ shelf: "3" }), [3]);
  assert.deepEqual(ok.errors, {});
  assert.deepEqual(ok.row, { name: "Mustard linen", shelfId: 3, colour: "turmeric", pattern: "plain", price: 700, tenths: 200, notes: "" });
  const bad = checkBolt(bolt({ shelf: "9", colour: "purple", pattern: "paisley", price: "0", metres: "501" }), [3]);
  assert.deepEqual(Object.keys(bad.errors).sort(), ["colour", "metres", "pattern", "price", "shelf"]);
  assert.equal(bad.row, null);
});

test("the admin check wants the exact password and refuses to start without a real one", () => {
  const isAdmin = adminCheck(ADMIN);
  assert.equal(isAdmin(ADMIN), true);
  for (const wrong of ["", ADMIN.toUpperCase(), ADMIN + " ", ADMIN.slice(0, -1), undefined, ["x"], "x".repeat(201)]) assert.equal(isAdmin(wrong), false);
  assert.throws(() => adminCheck(undefined), /ADMIN_PASSWORD/);
  assert.throws(() => adminCheck("short"), /12 characters/);
});

// Seed

test("the seed fills an empty shop once, and a second run changes nothing", async () => {
  assert.deepEqual(await one("SELECT (SELECT count(*) FROM shelves)::int AS s, (SELECT count(*) FROM bolts)::int AS b"), { s: 4, b: 9 });
  await populate(process.env.TEST_DATABASE_URL);
  await Promise.all([populate(process.env.TEST_DATABASE_URL), populate(process.env.TEST_DATABASE_URL)]);
  assert.deepEqual(await one("SELECT (SELECT count(*) FROM shelves)::int AS s, (SELECT count(*) FROM bolts)::int AS b"), { s: 4, b: 9 });
});

// Reading

test("the shelves page lists every shelf in name order with its totals", async () => {
  const { status, html } = await get("/");
  assert.equal(status, 200);
  const names = [...html.matchAll(/<h2><a href="\/shelves\/\d+">([^<]+)<\/a><\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(names, ["Kikoi", "Kitenge", "Linen", "Plain cotton"]);
  assert.match(html, /4 shelves, 9 bolts, 161 m of cloth/);
  assert.match(html, /4 bolts, 74.5 m/);
  assert.match(html, /<p class="facts">Empty<\/p>/);
});

test("a shelf shows its bolts on the tape, longest bar for the most cloth", async () => {
  const id = await idOf("shelves", "Kitenge");
  const { status, html } = await get(`/shelves/${id}`);
  assert.equal(status, 200);
  assert.match(html, /<h1>Kitenge<\/h1>/);
  const runs = [...html.matchAll(/<h2><a href="\/bolts\/\d+">([^<]+)<\/a><\/h2>[\s\S]*?<rect width="([\d.]+)%"/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(runs, [["Green leaf print", 6], ["Indigo circles", 44], ["Red dot wax print", 24], ["Yellow wax print", 75]]);
  assert.match(html, /3 m<\/span> left, <strong class="warn">running low<\/strong>/);
  const plain = await get(`/shelves/${await idOf("shelves", "Plain cotton")}`);
  assert.match(plain.html, /0 m<\/span> left, <strong class="warn">sold out<\/strong>/);
});

test("a bolt page shows its facts and worth", async () => {
  const id = await idOf("bolts", "Yellow wax print");
  const { status, html } = await get(`/bolts/${id}`);
  assert.equal(status, 200);
  assert.match(html, /<h1>Yellow wax print<\/h1>/);
  assert.match(html, /37.5 m/);
  assert.match(html, /KSh 16,875/);
  assert.match(html, /Turmeric, waves/);
});

test("ids that are not plain numbers, or not there, are a 404 page", async () => {
  for (const path of ["/shelves/999", "/shelves/0", "/shelves/01", "/shelves/abc", "/bolts/1.5", "/bolts/-1", "/bolts/99999", "/Shelves/1", "/shelves/1/", "/nope", "/%", "/bolts/9999999999"]) {
    const got = await get(path);
    assert.equal(got.status, 404, path);
    assert.match(got.html, /Not on any shelf/, path);
  }
  const odd = await get("/%3Cscript%3E");
  assert.ok(!odd.html.includes("<script>"), "the path is escaped");
  assert.match(odd.html, /&lt;script&gt;/);
});

// Creating

test("a new shelf is saved and opens; a blank or taken name is refused with the text kept", async () => {
  const made = await post("/shelves/new", { name: "  Wool ", about: "Winter stock" });
  assert.equal(made.status, 303);
  const id = await idOf("shelves", "Wool");
  assert.equal(made.headers.get("location"), `/shelves/${id}?done=shelf-added`);
  assert.match((await get(made.headers.get("location"))).html, /<p class="done" role="status">Shelf put up.<\/p>/);
  assert.ok(!(await get(`/shelves/${id}?done=Paid in full`)).html.includes('class="done"'), "only known words are shown");
  const blank = await post("/shelves/new", { name: " ", about: "kept" });
  assert.equal(blank.status, 400);
  assert.match(blank.html, /Give the shelf a name./);
  assert.match(blank.html, />kept<\/textarea>/);
  const taken = await post("/shelves/new", { name: "kitenge" });
  assert.equal(taken.status, 400);
  assert.match(taken.html, /There is already a shelf with that name./);
  assert.match(taken.html, /value="kitenge"/);
});

test("a new bolt is saved on its shelf; mistakes come back named, with what was typed", async () => {
  const shelf = await idOf("shelves", "Linen");
  const form = await get(`/bolts/new?shelf=${shelf}`);
  assert.match(form.html, new RegExp(`<option value="${shelf}" selected>Linen</option>`));
  const made = await post("/bolts/new", bolt({ shelf: String(shelf), metres: "12.5", price: "1,250" }));
  assert.equal(made.status, 303);
  const row = await one("SELECT shelf_id, price_ksh, tenths FROM bolts WHERE name = 'Mustard linen'");
  assert.deepEqual(row, { shelf_id: shelf, price_ksh: 1250, tenths: 125 });
  const bad = await post("/bolts/new", bolt({ shelf: String(shelf), name: "", price: "four", metres: "1.25" }));
  assert.equal(bad.status, 400);
  assert.match(bad.html, /3 things to fix/);
  assert.match(bad.html, /Name the cloth./);
  assert.match(bad.html, /value="four"/);
  assert.match(bad.html, /value="1.25"/);
  const twin = await post("/bolts/new", bolt({ shelf: String(shelf), name: "MUSTARD LINEN" }));
  assert.equal(twin.status, 400);
  assert.match(twin.html, /That shelf already has a bolt with this name./);
});

test("everything typed is escaped on every page", async () => {
  const evil = `<img src=x onerror=alert(1)>"'`;
  await post("/shelves/new", { name: evil.slice(0, 40), about: evil });
  const id = (await one("SELECT id FROM shelves WHERE name LIKE '<img%'")).id;
  await post("/bolts/new", bolt({ shelf: String(id), name: evil, notes: evil }));
  for (const path of ["/", `/shelves/${id}`, `/shelves/${id}/edit`, `/shelves/${id}/remove`, `/bolts/${await idOf("bolts", evil)}`]) {
    const { html } = await get(path);
    assert.ok(!html.includes("<img src=x"), path);
  }
});

// Editing and removing need the admin password

test("editing a shelf needs the password; a wrong one keeps the change unsaved and the text typed", async () => {
  const id = await idOf("shelves", "Linen");
  const wrong = await post(`/shelves/${id}/edit`, { name: "Linen and hemp", about: "", password: "guess" });
  assert.equal(wrong.status, 403);
  assert.match(wrong.html, /That is not the admin password./);
  assert.match(wrong.html, /value="Linen and hemp"/);
  assert.ok(!wrong.html.includes("guess"), "the password is never sent back");
  assert.equal((await one("SELECT name FROM shelves WHERE id = $1", [id])).name, "Linen");
  const right = await post(`/shelves/${id}/edit`, { name: "Linen and hemp", about: "", password: ADMIN });
  assert.equal(right.status, 303);
  assert.equal((await one("SELECT name FROM shelves WHERE id = $1", [id])).name, "Linen and hemp");
});

test("editing a bolt needs the password and can move it to another shelf", async () => {
  const id = await idOf("bolts", "Sea stripe");
  const to = await idOf("shelves", "Linen");
  const form = await get(`/bolts/${id}/edit`);
  assert.match(form.html, /value="16"/);
  assert.match(form.html, /type="password"/);
  const fields = bolt({ name: "Sea stripe", shelf: String(to), colour: "sky", pattern: "stripes", price: "650", metres: "15.5" });
  assert.equal((await post(`/bolts/${id}/edit`, { ...fields, password: "" })).status, 403);
  assert.equal((await one("SELECT tenths FROM bolts WHERE id = $1", [id])).tenths, 160);
  const ok = await post(`/bolts/${id}/edit`, { ...fields, password: ADMIN });
  assert.equal(ok.status, 303);
  assert.deepEqual(await one("SELECT shelf_id, price_ksh, tenths FROM bolts WHERE id = $1", [id]), { shelf_id: to, price_ksh: 650, tenths: 155 });
});

test("removing a bolt asks on its own page, needs the password, and never happens on GET", async () => {
  const id = await idOf("bolts", "Black drill");
  const page = await get(`/bolts/${id}/remove`);
  assert.equal(page.status, 200);
  assert.match(page.html, /This can't be undone./);
  assert.equal((await post(`/bolts/${id}/remove`, { password: "nope" })).status, 403);
  assert.ok(await one("SELECT 1 AS here FROM bolts WHERE id = $1", [id]));
  const gone = await post(`/bolts/${id}/remove`, { password: ADMIN });
  assert.equal(gone.status, 303);
  assert.equal(gone.headers.get("location"), `/shelves/${await idOf("shelves", "Plain cotton")}?done=bolt-removed`);
  assert.equal(await one("SELECT 1 AS here FROM bolts WHERE id = $1", [id]), undefined);
  assert.equal((await post(`/bolts/${id}/remove`, { password: ADMIN })).status, 404);
});

test("an empty shelf comes down with the password", async () => {
  const id = await idOf("shelves", "Linen");
  const res = await post(`/shelves/${id}/remove`, { password: ADMIN });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/?done=shelf-removed");
  assert.equal(await one("SELECT 1 AS here FROM shelves WHERE id = $1", [id]), undefined);
});

test("a shelf with bolts comes down only by moving them, all in one go", async () => {
  const id = await idOf("shelves", "Kikoi");
  const to = await idOf("shelves", "Linen");
  const page = await get(`/shelves/${id}/remove`);
  assert.match(page.html, /These 2 bolts move to the shelf you pick, then the empty shelf comes down/);
  assert.match(page.html, /Move 2 bolts and remove shelf/);
  const noTarget = await post(`/shelves/${id}/remove`, { password: ADMIN });
  assert.equal(noTarget.status, 400);
  assert.match(noTarget.html, /Pick the shelf the bolts go to./);
  const itself = await post(`/shelves/${id}/remove`, { password: ADMIN, moveTo: String(id) });
  assert.equal(itself.status, 400);
  assert.equal((await one("SELECT count(*)::int AS n FROM bolts WHERE shelf_id = $1", [id])).n, 2);
  const moved = await post(`/shelves/${id}/remove`, { password: ADMIN, moveTo: String(to) });
  assert.equal(moved.status, 303);
  assert.equal(moved.headers.get("location"), `/shelves/${to}?done=moved`);
  assert.equal((await one("SELECT count(*)::int AS n FROM bolts WHERE shelf_id = $1", [to])).n, 2);
  assert.equal(await one("SELECT 1 AS here FROM shelves WHERE id = $1", [id]), undefined);
});

test("the database itself refuses to drop a shelf that holds bolts", async () => {
  const id = await idOf("shelves", "Kitenge");
  await assert.rejects(pool.query("DELETE FROM shelves WHERE id = $1", [id]), { code: "23001" });
});

test("five wrong passwords lock the guarded forms for ten minutes, even the right one", async () => {
  const id = await idOf("shelves", "Linen");
  for (let i = 0; i < 4; i += 1) assert.equal((await post(`/shelves/${id}/remove`, { password: "wrong" })).status, 403);
  const fifth = await post(`/shelves/${id}/remove`, { password: "wrong" });
  assert.equal(fifth.status, 429);
  assert.match(fifth.html, /Too many wrong passwords/);
  assert.equal((await post(`/shelves/${id}/remove`, { password: ADMIN })).status, 429);
  assert.ok(await one("SELECT 1 AS here FROM shelves WHERE id = $1", [id]));
  clock += 10 * 60 * 1000 + 1;
  assert.equal((await post(`/shelves/${id}/remove`, { password: ADMIN })).status, 303);
});

test("adding stays open without a password, as the lesson guards only destructive actions", async () => {
  assert.ok(!(await get("/shelves/new")).html.includes('type="password"'));
  assert.ok(!(await get("/bolts/new")).html.includes('type="password"'));
});

test("an oversized form is refused and the server keeps going", async () => {
  const big = await post("/shelves/new", { name: "x", about: "y".repeat(20000) });
  assert.equal(big.status, 413);
  assert.equal((await get("/")).status, 200);
});

test("every page sends the security headers and no X-Powered-By", async () => {
  const { headers } = await get("/");
  assert.match(headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(headers.get("content-security-policy"), /form-action 'self'/);
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("x-powered-by"), null);
});

test("a database that is down gives a plain error page, not its message", async () => {
  const broken = makeApp({ adminPassword: ADMIN });
  const original = pool.query.bind(pool);
  pool.query = async () => { throw new Error("connect ECONNREFUSED secret-host:5432"); };
  const quiet = console.error;
  console.error = () => {};
  try {
    const s = await new Promise((done) => { const x = broken.listen(0, "127.0.0.1", () => done(x)); });
    const res = await fetch(`http://127.0.0.1:${s.address().port}/`);
    const html = await res.text();
    s.close();
    assert.equal(res.status, 500);
    assert.match(html, /Something broke on our side/);
    assert.ok(!html.includes("secret-host"));
  } finally {
    pool.query = original;
    console.error = quiet;
  }
});
