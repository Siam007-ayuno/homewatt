// GET /api/leads — admin list of quote leads (newest first, max 100).
// Auth: request header x-admin-password must equal env ADMIN_PASSWORD.
// Returns { db: false } when DATABASE_URL is not set yet — in that mode new
// leads arrive by email instead of the database.
const crypto = require("crypto");

function timingSafeEqual(a, b) {
  const ba = Buffer.from(a || "");
  const bb = Buffer.from(b || "");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) {
    return res.status(503).json({ ok: false, error: "Admin not configured yet (ADMIN_PASSWORD missing)." });
  }
  if (!timingSafeEqual(req.headers["x-admin-password"], pass)) {
    return res.status(401).json({ ok: false, error: "Wrong password." });
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    return res.status(200).json({
      ok: true,
      db: false,
      leads: [],
      note: "Database not connected yet — new leads are arriving by email instead.",
    });
  }
  // eslint-disable-next-line global-require
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    const r = await pool.query(
      "SELECT id, created_at, name, email, phone, postcode, town, system_size, battery, monthly_bill, est_cost, est_saving, message, source_url, status FROM leads ORDER BY created_at DESC LIMIT 100"
    );
    return res.status(200).json({ ok: true, db: true, leads: r.rows });
  } catch (e) {
    return res.status(500).json({ ok: false, error: "Database error: " + ((e && e.message) || e) });
  } finally {
    await pool.end().catch(() => {});
  }
};
