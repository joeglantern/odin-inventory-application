import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { adminCheck } from "./admin.js";
import * as cloth from "./cloth.js";
import { shopRouter } from "./routes/shop.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// Wrong admin passwords per visitor address, forgotten after ten minutes.
export function passwordTries({ limit = 5, windowMs = 10 * 60 * 1000, now = Date.now } = {}) {
  const seen = new Map();
  const fresh = (ip) => (seen.get(ip) ?? []).filter((t) => now() - t < windowMs);
  return {
    fail(ip) { seen.set(ip, [...fresh(ip), now()]); },
    blocked(ip) { return fresh(ip).length >= limit; },
    clear(ip) { seen.delete(ip); },
  };
}

export function makeApp({ adminPassword = process.env.ADMIN_PASSWORD, tries = passwordTries() } = {}) {
  const isAdmin = adminCheck(adminPassword);
  const app = express();
  app.disable("x-powered-by");
  app.set("views", path.join(here, "views"));
  app.set("view engine", "ejs");
  app.set("strict routing", true);
  app.set("case sensitive routing", true);

  app.locals.cloth = cloth;
  app.locals.year = new Date().getFullYear();

  app.use((req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; img-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    });
    res.locals.path = req.path;
    next();
  });

  app.use(express.static(path.join(here, "public"), { index: false, redirect: false }));
  // The longest form is a bolt with 300 characters of notes; 16 kB leaves room for every field.
  app.use(express.urlencoded({ extended: false, limit: "16kb", parameterLimit: 20 }));

  app.use("/", shopRouter({ isAdmin, tries }));

  const readable = (raw) => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  };
  const lost = (req, res) => res.status(404).render("missing", { title: "Not on any shelf", missingPath: readable(req.path) });
  app.use(lost);

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err?.status === 404) return lost(req, res);
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    const message = status === 413 ? "That form was too long to read."
      : status === 500 ? "Something broke on our side. Try again in a minute."
      : "That request could not be read.";
    res.status(status).render("problem", { title: "Something went wrong", message });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = makeApp();
  const PORT = Number(process.env.PORT ?? 3000);
  // Only this computer can reach it by default. A host such as Render needs HOST=0.0.0.0.
  const HOST = process.env.HOST ?? "127.0.0.1";
  if (HOST !== "127.0.0.1") app.set("trust proxy", 1);
  app.listen(PORT, HOST, (error) => {
    if (error) throw error;
    console.log(`http://localhost:${PORT}`);
  });
}
