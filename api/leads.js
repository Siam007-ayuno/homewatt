// GET /api/leads — admin list of quote leads (newest first, max 100).
// Auth: request header x-admin-password must equal env ADMIN_PASSWORD.
// Sources, in order: Neon Postgres when DATABASE_URL is set, else the Vercel
// Blob lead store (private, token BLOB_READ_WRITE_TOKEN). When neither is
// connected, leads arrive by email instead.
const crypto = require("crypto");

function timingSafeEqual(a, b) {
  const ba = Buffer.from(a || "");
  const bb = Buffer.from(b || "");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

module.exports = async (req, res) => {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) {
    return res.status(503).json({ ok: false, error: "Admin not configured yet (ADMIN_PASSWORD missing)." });
  }
  if (!timingSafeEqual(req.headers["x-admin-password"], pass)) {
    return res.status(401).json({ ok: false, error: "Wrong password." });
  }
  if (req.method === "DELETE") {
    // Delete one lead: ?id=<blob pathname> (Blob store) or ?id=<numeric id> (Postgres).
    const id = String((req.query && req.query.id) || "");
    if (!id) return res.status(400).json({ ok: false, error: "Missing id." });
    if (/^\d+$/.test(id) && process.env.DATABASE_URL) {
      // eslint-disable-next-line global-require
      const { Pool } = require("pg");
      const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
      try {
        await pool.query("DELETE FROM leads WHERE id = $1", [parseInt(id, 10)]);
        return res.status(200).json({ ok: true, deleted: id });
      } finally { await pool.end().catch(() => {}); }
    }
    if (id.startsWith("leads/") && process.env.BLOB_READ_WRITE_TOKEN) {
      // eslint-disable-next-line global-require
      const { del } = require("@vercel/blob");
      await del(id);
      return res.status(200).json({ ok: true, deleted: id });
    }
    return res.status(400).json({ ok: false, error: "Unknown lead id." });
  }
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const url = process.env.DATABASE_URL;
  if (url) {
    // eslint-disable-next-line global-require
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
    try {
      const r = await pool.query(
        "SELECT id, created_at, name, email, phone, postcode, town, system_size, battery, monthly_bill, est_cost, est_saving, message, source_url, status, type FROM leads ORDER BY created_at DESC LIMIT 100"
      );
      return res.status(200).json({ ok: true, db: true, source: "postgres", leads: r.rows });
    } catch (e) {
      return res.status(500).json({ ok: false, error: "Database error: " + ((e && e.message) || e) });
    } finally {
      await pool.end().catch(() => {});
    }
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    // eslint-disable-next-line global-require
    const { list, get } = require("@vercel/blob");
    try {
      const { blobs } = await list({ prefix: "leads/", limit: 100 });
      const leads = [];
      for (const b of blobs.slice(0, 50)) {
        try {
          const got = await get(b.url, { access: "private" });
          if (!got || got.statusCode !== 200) continue;
          const text = await new Response(got.stream).text();
          const lead = JSON.parse(text);
          leads.push({
            id: b.pathname, created_at: lead.created_at || b.uploadedAt,
            type: lead.type || "quote",
            name: lead.name, email: lead.email, phone: lead.phone,
            postcode: lead.postcode, town: lead.town, system_size: lead.system_size,
            battery: lead.battery, monthly_bill: lead.monthly_bill,
            est_cost: lead.est_cost, est_saving: lead.est_saving,
            message: lead.message, source_url: lead.source_url, status: "new",
          });
        } catch (e) { /* skip unreadable blob */ }
      }
      leads.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return res.status(200).json({ ok: true, db: false, source: "blob", leads });
    } catch (e) {
      return res.status(500).json({ ok: false, error: "Lead store error: " + ((e && e.message) || e) });
    }
  }
  return res.status(200).json({
    ok: true,
    db: false,
    source: "none",
    leads: [],
    note: "No lead store connected yet — new leads are arriving by email instead.",
  });
};
