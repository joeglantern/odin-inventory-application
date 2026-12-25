import { DYES, LIMITS, PATTERNS } from "../cloth.js";

const list = (items) => items.map((i) => `'${i.id}'`).join(", ");

// Shared by the populate script and the tests. Every statement is safe to run twice.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS shelves (
  id INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  name VARCHAR(${LIMITS.shelf}) NOT NULL CHECK (length(btrim(name)) > 0),
  about VARCHAR(${LIMITS.about}) NOT NULL DEFAULT '',
  created TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS shelves_name_once ON shelves (lower(name));

CREATE TABLE IF NOT EXISTS bolts (
  id INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  shelf_id INTEGER NOT NULL REFERENCES shelves (id) ON DELETE RESTRICT,
  name VARCHAR(${LIMITS.bolt}) NOT NULL CHECK (length(btrim(name)) > 0),
  colour TEXT NOT NULL CHECK (colour IN (${list(DYES)})),
  pattern TEXT NOT NULL CHECK (pattern IN (${list(PATTERNS)})),
  price_ksh INTEGER NOT NULL CHECK (price_ksh BETWEEN 1 AND ${LIMITS.price}),
  tenths INTEGER NOT NULL CHECK (tenths BETWEEN 0 AND ${LIMITS.tenths}),
  notes VARCHAR(${LIMITS.notes}) NOT NULL DEFAULT '',
  updated TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS bolts_name_once_per_shelf ON bolts (shelf_id, lower(name));
CREATE INDEX IF NOT EXISTS bolts_by_shelf ON bolts (shelf_id);
`;

// Sample stock, added only to an empty shop, so a second run changes nothing.
export const SHELVES = [
  ["Kitenge", "Wax-printed cotton, sold by the metre or in six-yard pieces."],
  ["Kikoi", "Woven cotton with striped borders."],
  ["Plain cotton", "Lining, shirting and calico."],
  ["Linen", ""],
];
export const BOLTS = [
  ["Kitenge", "Yellow wax print", "turmeric", "waves", 450, 375, "Pattern repeats every 30 cm."],
  ["Kitenge", "Red and black wax print", "madder", "dots", 480, 120, ""],
  ["Kitenge", "Green leaf print", "leaf", "waves", 450, 30, "Last few metres. More ordered."],
  ["Kitenge", "Indigo circles", "indigo", "dots", 520, 220, ""],
  ["Kikoi", "Sea stripe", "sky", "stripes", 600, 160, "Fringed edge on one side."],
  ["Kikoi", "Sunset stripe", "rose", "stripes", 600, 85, ""],
  ["Plain cotton", "White calico", "white", "plain", 180, 480, "For linings and test fits."],
  ["Plain cotton", "Black drill", "black", "plain", 260, 140, ""],
  ["Plain cotton", "Blue shirting check", "sky", "checks", 320, 0, "Sold out. Supplier restocks in January."],
];

export const SEED = `
WITH added AS (
  INSERT INTO shelves (name, about)
  SELECT name, about FROM (VALUES ${SHELVES.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(", ")}) AS s(name, about)
  WHERE NOT EXISTS (SELECT 1 FROM shelves)
  RETURNING id, name
)
INSERT INTO bolts (shelf_id, name, colour, pattern, price_ksh, tenths, notes)
SELECT added.id, b.name, b.colour, b.pattern, b.price::int, b.tenths::int, b.notes
FROM (VALUES ${BOLTS.map((_, i) => `(${[1, 2, 3, 4, 5, 6, 7].map((k) => `$${SHELVES.length * 2 + i * 7 + k}`).join(", ")})`).join(", ")})
  AS b(shelf, name, colour, pattern, price, tenths, notes)
JOIN added ON added.name = b.shelf;
`;
export const SEED_VALUES = [...SHELVES.flat(), ...BOLTS.flat().map(String)];
