import { Router } from "express";
import { DYES, PATTERNS, checkBolt, checkShelf, text } from "../cloth.js";
import * as db from "../db/queries.js";

const blankBolt = { name: "", shelf: "", colour: "", pattern: "plain", price: "", metres: "", notes: "" };
const boltValues = (b) => ({
  name: b.name, shelf: String(b.shelfId), colour: b.colour, pattern: b.pattern,
  price: String(b.price), metres: String(b.tenths / 10), notes: b.notes,
});

const notFound = () => Object.assign(new Error("not found"), { status: 404 });

export function shopRouter({ isAdmin, tries }) {
  // A router does not inherit the app's settings, so /Shelves/1 and /shelves/1/ would both answer.
  const router = Router({ strict: true, caseSensitive: true });

  // Only plain positive whole numbers are ids; anything else is a page that does not exist.
  router.param("id", (req, res, next, raw) => {
    if (!/^[1-9]\d{0,8}$/.test(raw)) return next("route");
    req.id = Number(raw);
    next();
  });

  // After a save the next page says what happened. Only these words can be shown, never the query itself.
  const DONE = {
    "shelf-added": "Shelf put up.", "shelf-saved": "Shelf saved.", "shelf-removed": "Shelf removed.",
    moved: "Bolts moved here and the old shelf removed.",
    "bolt-added": "Bolt added.", "bolt-saved": "Bolt saved.", "bolt-removed": "Bolt removed.",
  };
  router.use((req, res, next) => {
    if (req.method === "GET") res.locals.done = DONE[req.query.done] ?? "";
    next();
  });

  // Wrong passwords are counted per visitor; after five in ten minutes the guarded forms wait.
  const passwordOk = (req) => {
    if (tries.blocked(req.ip)) return "wait";
    if (isAdmin(text(req.body.password))) { tries.clear(req.ip); return "ok"; }
    tries.fail(req.ip);
    return tries.blocked(req.ip) ? "wait" : "wrong";
  };
  const passwordError = (verdict) => (verdict === "wait"
    ? "Too many wrong passwords. Try again in ten minutes."
    : "That is not the admin password.");
  const passwordStatus = (verdict) => (verdict === "wait" ? 429 : 403);

  router.get("/", async (req, res) => {
    res.render("home", { title: "Bolt Shelf", shelves: await db.shelves() });
  });

  // Shelves
  const shelfForm = (res, view) => res.render("shelf-form", { title: view.editing ? `Edit ${view.shelf.name}` : "New shelf", errors: {}, ...view });

  router.get("/shelves/new", (req, res) => shelfForm(res, { values: { name: "", about: "" } }));

  router.post("/shelves/new", async (req, res) => {
    const { values, errors } = checkShelf(req.body);
    if (!Object.keys(errors).length) {
      try {
        const id = await db.addShelf(values);
        return res.redirect(303, `/shelves/${id}?done=shelf-added`);
      } catch (error) {
        if (!db.isTaken(error)) throw error;
        errors.name = "There is already a shelf with that name.";
      }
    }
    res.status(400);
    shelfForm(res, { values, errors });
  });

  router.get("/shelves/:id", async (req, res) => {
    const shelf = await db.shelf(req.id);
    if (!shelf) throw notFound();
    res.render("shelf", { title: shelf.name, shelf, bolts: await db.boltsOn(shelf.id) });
  });

  router.get("/shelves/:id/edit", async (req, res) => {
    const shelf = await db.shelf(req.id);
    if (!shelf) throw notFound();
    shelfForm(res, { editing: true, shelf, values: { name: shelf.name, about: shelf.about } });
  });

  router.post("/shelves/:id/edit", async (req, res) => {
    const shelf = await db.shelf(req.id);
    if (!shelf) throw notFound();
    const { values, errors } = checkShelf(req.body);
    const verdict = passwordOk(req);
    if (verdict !== "ok") errors.password = passwordError(verdict);
    if (!Object.keys(errors).length) {
      try {
        await db.updateShelf(shelf.id, values);
        return res.redirect(303, `/shelves/${shelf.id}?done=shelf-saved`);
      } catch (error) {
        if (!db.isTaken(error)) throw error;
        errors.name = "There is already a shelf with that name.";
      }
    }
    res.status(errors.password ? passwordStatus(verdict) : 400);
    shelfForm(res, { editing: true, shelf, values, errors });
  });

  const shelfRemoval = async (res, shelf, extra = {}) => {
    const bolts = await db.boltsOn(shelf.id);
    const others = (await db.shelves()).filter((s) => s.id !== shelf.id);
    res.render("shelf-remove", { title: `Remove ${shelf.name}`, shelf, bolts, others, errors: {}, moveTo: "", ...extra });
  };

  router.get("/shelves/:id/remove", async (req, res) => {
    const shelf = await db.shelf(req.id);
    if (!shelf) throw notFound();
    await shelfRemoval(res, shelf);
  });

  router.post("/shelves/:id/remove", async (req, res) => {
    const shelf = await db.shelf(req.id);
    if (!shelf) throw notFound();
    const errors = {};
    const verdict = passwordOk(req);
    if (verdict !== "ok") errors.password = passwordError(verdict);
    const moveTo = text(req.body.moveTo);
    const bolts = await db.boltsOn(shelf.id);
    let target = null;
    if (bolts.length) {
      target = /^[1-9]\d{0,8}$/.test(moveTo) ? Number(moveTo) : null;
      if (!target || target === shelf.id || !(await db.shelf(target))) errors.moveTo = "Pick the shelf the bolts go to.";
    }
    if (!Object.keys(errors).length) {
      if (target) await db.moveBoltsAndRemove(shelf.id, target);
      else if (!(await db.removeEmptyShelf(shelf.id))) {
        errors.moveTo = "A bolt was just added to this shelf. Pick where it goes.";
      }
      if (!Object.keys(errors).length) return res.redirect(303, target ? `/shelves/${target}?done=moved` : "/?done=shelf-removed");
    }
    res.status(errors.password ? passwordStatus(verdict) : 400);
    await shelfRemoval(res, shelf, { errors, moveTo });
  });

  // Bolts
  const boltForm = async (res, view) => {
    const shelves = await db.shelves();
    res.render("bolt-form", {
      title: view.editing ? `Edit ${view.bolt.name}` : "New bolt", errors: {}, shelves, dyes: DYES, patterns: PATTERNS, ...view,
    });
  };

  router.get("/bolts/new", async (req, res) => {
    const shelf = /^[1-9]\d{0,8}$/.test(text(req.query.shelf)) ? text(req.query.shelf) : "";
    await boltForm(res, { values: { ...blankBolt, shelf } });
  });

  router.post("/bolts/new", async (req, res) => {
    const { values, errors, row } = checkBolt(req.body, await db.shelfIds());
    if (row) {
      try {
        const id = await db.addBolt(row);
        return res.redirect(303, `/bolts/${id}?done=bolt-added`);
      } catch (error) {
        if (!db.isTaken(error)) throw error;
        errors.name = "That shelf already has a bolt with this name.";
      }
    }
    res.status(400);
    await boltForm(res, { values, errors });
  });

  router.get("/bolts/:id", async (req, res) => {
    const bolt = await db.bolt(req.id);
    if (!bolt) throw notFound();
    res.render("bolt", { title: bolt.name, bolt });
  });

  router.get("/bolts/:id/edit", async (req, res) => {
    const bolt = await db.bolt(req.id);
    if (!bolt) throw notFound();
    await boltForm(res, { editing: true, bolt, values: boltValues(bolt) });
  });

  router.post("/bolts/:id/edit", async (req, res) => {
    const bolt = await db.bolt(req.id);
    if (!bolt) throw notFound();
    const { values, errors, row } = checkBolt(req.body, await db.shelfIds());
    const verdict = passwordOk(req);
    if (verdict !== "ok") errors.password = passwordError(verdict);
    if (row && !errors.password) {
      try {
        await db.updateBolt(bolt.id, row);
        return res.redirect(303, `/bolts/${bolt.id}?done=bolt-saved`);
      } catch (error) {
        if (!db.isTaken(error)) throw error;
        errors.name = "That shelf already has a bolt with this name.";
      }
    }
    res.status(errors.password ? passwordStatus(verdict) : 400);
    await boltForm(res, { editing: true, bolt, values, errors });
  });

  router.get("/bolts/:id/remove", async (req, res) => {
    const bolt = await db.bolt(req.id);
    if (!bolt) throw notFound();
    res.render("bolt-remove", { title: `Remove ${bolt.name}`, bolt, errors: {} });
  });

  router.post("/bolts/:id/remove", async (req, res) => {
    const bolt = await db.bolt(req.id);
    if (!bolt) throw notFound();
    const verdict = passwordOk(req);
    if (verdict === "ok") {
      await db.removeBolt(bolt.id);
      return res.redirect(303, `/shelves/${bolt.shelfId}?done=bolt-removed`);
    }
    res.status(passwordStatus(verdict));
    res.render("bolt-remove", { title: `Remove ${bolt.name}`, bolt, errors: { password: passwordError(verdict) } });
  });

  return router;
}
