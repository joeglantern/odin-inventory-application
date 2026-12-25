// Rules for shelves and bolts, kept apart from Express so the tests can call them directly.

export const DYES = [
  { id: "madder", name: "Madder red", hex: "#b3261e" },
  { id: "turmeric", name: "Turmeric", hex: "#e3a008" },
  { id: "leaf", name: "Leaf green", hex: "#2f7d32" },
  { id: "sky", name: "Sky blue", hex: "#3d8fd1" },
  { id: "indigo", name: "Indigo", hex: "#3a3f9e" },
  { id: "rose", name: "Rose", hex: "#d4477a" },
  { id: "black", name: "Black", hex: "#1f1d1a" },
  { id: "white", name: "Bleached white", hex: "#f4f1ea" },
];
export const PATTERNS = [
  { id: "plain", name: "Plain" },
  { id: "stripes", name: "Stripes" },
  { id: "checks", name: "Checks" },
  { id: "dots", name: "Dots" },
  { id: "waves", name: "Waves" },
];
export const LIMITS = { shelf: 40, about: 200, bolt: 60, notes: 300, price: 100000, tenths: 5000 };
// Under this many metres a bolt is marked as running low.
export const LOW_TENTHS = 50;
export const TAPE_METRES = 50;

const dye = (id) => DYES.find((d) => d.id === id);
const pattern = (id) => PATTERNS.find((p) => p.id === id);
export const dyeOf = (id) => dye(id) ?? DYES[0];
export const patternName = (id) => pattern(id)?.name ?? "Plain";

// One string per field: a field sent twice arrives as an array and is refused.
export const text = (value) => (typeof value === "string" ? value : "")
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
  .trim();
export const length = (value) => [...value].length;

export function checkShelf(body) {
  const name = text(body.name).replace(/\s+/g, " ");
  const about = text(body.about);
  const errors = {};
  if (!name) errors.name = "Give the shelf a name.";
  else if (length(name) > LIMITS.shelf) errors.name = `Keep the name to ${LIMITS.shelf} characters.`;
  if (length(about) > LIMITS.about) errors.about = `Keep this to ${LIMITS.about} characters.`;
  return { values: { name, about }, errors };
}

// "12.5", "12,5" and "12" are all metres; at most one decimal place.
export function parseMetres(raw) {
  const s = text(raw).replace(",", ".");
  if (!/^\d{1,4}(\.\d)?$/.test(s)) return null;
  const [whole, tenth = "0"] = s.split(".");
  return Number(whole) * 10 + Number(tenth);
}

export function parseShillings(raw) {
  const s = text(raw).replace(/^ksh\s*/i, "").replace(/,(?=\d{3}\b)/g, "");
  if (!/^\d{1,6}$/.test(s)) return null;
  return Number(s);
}

export function checkBolt(body, shelfIds) {
  const values = {
    name: text(body.name).replace(/\s+/g, " "),
    shelf: text(body.shelf),
    colour: text(body.colour),
    pattern: text(body.pattern),
    price: text(body.price),
    metres: text(body.metres),
    notes: text(body.notes),
  };
  const errors = {};
  if (!values.name) errors.name = "Name the cloth.";
  else if (length(values.name) > LIMITS.bolt) errors.name = `Keep the name to ${LIMITS.bolt} characters.`;
  const shelfId = /^[1-9]\d{0,8}$/.test(values.shelf) ? Number(values.shelf) : null;
  if (!shelfId || !shelfIds.includes(shelfId)) errors.shelf = "Pick a shelf.";
  if (!dye(values.colour)) errors.colour = "Pick a colour.";
  if (!pattern(values.pattern)) errors.pattern = "Pick a pattern.";
  const price = parseShillings(values.price);
  if (price === null) errors.price = "Write the price as whole shillings, like 450.";
  else if (price < 1 || price > LIMITS.price) errors.price = `The price is from 1 to ${LIMITS.price.toLocaleString("en-KE")} shillings.`;
  const tenths = parseMetres(values.metres);
  if (tenths === null) errors.metres = "Write metres like 12 or 12.5.";
  else if (tenths > LIMITS.tenths) errors.metres = `A bolt holds at most ${LIMITS.tenths / 10} metres.`;
  if (length(values.notes) > LIMITS.notes) errors.notes = `Keep notes to ${LIMITS.notes} characters.`;
  const row = Object.keys(errors).length
    ? null
    : { name: values.name, shelfId, colour: values.colour, pattern: values.pattern, price, tenths, notes: values.notes };
  return { values, errors, row };
}

export const metres = (tenths) => (tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1));
export const ksh = (shillings) => `KSh ${shillings.toLocaleString("en-KE")}`;
// Shillings for the cloth left on a bolt, rounded to the shilling.
export const worth = (price, tenths) => Math.round((price * tenths) / 10);
// The tape is 50 m long, or longer in steps of 10 m when a bolt holds more.
export const tapeMetres = (bolts) => Math.max(TAPE_METRES, Math.ceil(Math.max(0, ...bolts.map((b) => b.tenths)) / 100) * 10);
// Share of the tape a bolt covers, 1% at least so an empty bolt still shows its edge.
export const tapeShare = (tenths, tape) => Math.max(1, Math.min(100, (tenths / (tape * 10)) * 100));
