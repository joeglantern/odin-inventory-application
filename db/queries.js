import pool from "./pool.js";

const BOLT = `b.id, b.shelf_id AS "shelfId", b.name, b.colour, b.pattern, b.price_ksh AS price, b.tenths, b.notes, b.updated`;

// A name already taken shows up as Postgres error 23505 on one of our two unique indexes.
export const isTaken = (error) => error?.code === "23505";

export async function shelves() {
  const { rows } = await pool.query(`
    SELECT s.id, s.name, s.about,
           count(b.id)::int AS bolts,
           coalesce(sum(b.tenths), 0)::int AS tenths,
           coalesce(json_agg(json_build_object('colour', b.colour, 'pattern', b.pattern) ORDER BY b.id)
             FILTER (WHERE b.id IS NOT NULL), '[]') AS ends
    FROM shelves s LEFT JOIN bolts b ON b.shelf_id = s.id
    GROUP BY s.id ORDER BY lower(s.name), s.id`);
  return rows;
}

export async function shelfIds() {
  const { rows } = await pool.query("SELECT id FROM shelves");
  return rows.map((r) => r.id);
}

export async function shelf(id) {
  const { rows } = await pool.query("SELECT id, name, about FROM shelves WHERE id = $1", [id]);
  return rows[0] ?? null;
}

export async function boltsOn(shelfId) {
  const { rows } = await pool.query(`SELECT ${BOLT} FROM bolts b WHERE b.shelf_id = $1 ORDER BY lower(b.name), b.id`, [shelfId]);
  return rows;
}

export async function bolt(id) {
  const { rows } = await pool.query(
    `SELECT ${BOLT}, s.name AS "shelfName" FROM bolts b JOIN shelves s ON s.id = b.shelf_id WHERE b.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function addShelf({ name, about }) {
  const { rows } = await pool.query("INSERT INTO shelves (name, about) VALUES ($1, $2) RETURNING id", [name, about]);
  return rows[0].id;
}

export async function updateShelf(id, { name, about }) {
  const { rowCount } = await pool.query("UPDATE shelves SET name = $2, about = $3 WHERE id = $1", [id, name, about]);
  return rowCount === 1;
}

// Refuses (returns false) while bolts are on it; the foreign key refuses too if a bolt slips in meanwhile.
export async function removeEmptyShelf(id) {
  const { rowCount } = await pool.query(
    "DELETE FROM shelves WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM bolts WHERE shelf_id = $1)",
    [id],
  );
  return rowCount === 1;
}

// Moves every bolt to another shelf, then removes the empty one, all or nothing.
export async function moveBoltsAndRemove(id, to) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const moved = await client.query("UPDATE bolts SET shelf_id = $2, updated = now() WHERE shelf_id = $1", [id, to]);
    const gone = await client.query("DELETE FROM shelves WHERE id = $1", [id]);
    if (gone.rowCount !== 1) throw Object.assign(new Error("shelf vanished"), { status: 404 });
    await client.query("COMMIT");
    return moved.rowCount;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function addBolt(row) {
  const { rows } = await pool.query(
    `INSERT INTO bolts (shelf_id, name, colour, pattern, price_ksh, tenths, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [row.shelfId, row.name, row.colour, row.pattern, row.price, row.tenths, row.notes],
  );
  return rows[0].id;
}

export async function updateBolt(id, row) {
  const { rowCount } = await pool.query(
    `UPDATE bolts SET shelf_id = $2, name = $3, colour = $4, pattern = $5, price_ksh = $6, tenths = $7, notes = $8, updated = now()
     WHERE id = $1`,
    [id, row.shelfId, row.name, row.colour, row.pattern, row.price, row.tenths, row.notes],
  );
  return rowCount === 1;
}

export async function removeBolt(id) {
  const { rowCount } = await pool.query("DELETE FROM bolts WHERE id = $1", [id]);
  return rowCount === 1;
}
