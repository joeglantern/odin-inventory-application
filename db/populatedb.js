#! /usr/bin/env node
// Makes the tables and adds sample stock if the shop is empty. Safe to run again.
// node db/populatedb.js <connection-url>   (falls back to DATABASE_URL from .env)
import { pathToFileURL } from "node:url";
import pg from "pg";
import { ssl } from "./config.js";
import { SCHEMA, SEED, SEED_VALUES } from "./schema.js";

export async function populate(connectionString) {
  const client = new pg.Client({ connectionString, ssl: ssl() });
  await client.connect();
  try {
    await client.query("BEGIN");
    // Two runs at once would both see an empty shop, or deadlock on the tables. This lock makes
    // the second wait until the first has committed, then find the stock already there.
    await client.query("SELECT pg_advisory_xact_lock(1717)");
    await client.query(SCHEMA);
    await client.query(SEED, SEED_VALUES);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const url = process.argv[2] ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("Give the database address: node db/populatedb.js postgresql://user:password@host:5432/db");
    process.exit(2);
  }
  console.log("seeding...");
  populate(url).then(
    () => { console.log("done"); process.exit(0); },
    (error) => { console.error(error.message); process.exit(1); },
  );
}
