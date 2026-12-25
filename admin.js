import { createHash, timingSafeEqual } from "node:crypto";

// The admin password guards every edit and removal. It is read once, compared as a digest so its
// length leaks nothing, and never printed, logged or put back into a page.
const digest = (value) => createHash("sha256").update(value, "utf8").digest();

export function adminCheck(secret) {
  if (typeof secret !== "string" || secret.length < 12) {
    throw new Error("ADMIN_PASSWORD is missing or shorter than 12 characters. Set it in .env.");
  }
  const want = digest(secret);
  return (typed) => typeof typed === "string" && typed.length > 0 && typed.length <= 200 && timingSafeEqual(digest(typed), want);
}
