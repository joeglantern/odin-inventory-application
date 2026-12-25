// Hosted PostgreSQL (Render, Railway, Neon) wants TLS: set DATABASE_SSL=true there.
// The certificate is checked unless DATABASE_SSL_VERIFY=false, for hosts that sign their own.
export const ssl = () => (process.env.DATABASE_SSL === "true"
  ? { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY !== "false" }
  : undefined);
