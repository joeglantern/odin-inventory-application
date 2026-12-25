import pg from "pg";
import { ssl } from "./config.js";

// The address comes from the environment: .env on this computer, the host's settings in production.
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");

export default new pg.Pool({ connectionString, ssl: ssl(), max: 5 });
